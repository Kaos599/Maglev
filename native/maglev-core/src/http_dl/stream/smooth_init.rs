//! Local initialization for clear, single-track Smooth Streaming fragments.
//! Each standalone output file has exactly one track. Use the same ID for its header and every fragment.

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Init {
    pub timescale: u32,
    pub duration: u64,
    pub codec: Codec,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Codec {
    H264 { width: u16, height: u16, sps: Vec<u8>, pps: Vec<u8> },
    Aac { sample_rate: u16, channels: u16, config: Vec<u8> },
}

/// PIFF uses a single track per fragment. Absolute sample offsets would become
/// invalid when the header is inserted, so only relative addressing is allowed.
fn track_field(input: &[u8]) -> Option<usize> {
    fn take<'a>(bytes: &mut &'a [u8]) -> Option<(&'a [u8], &'a [u8])> {
        let size = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
        let tag = bytes.get(4..8)?;
        let payload = bytes.get(8..size)?;
        *bytes = bytes.get(size..)?;
        Some((tag, payload))
    }
    let mut root = input;
    let (mut tag, mut moof) = take(&mut root)?;
    if tag == b"styp" { (tag, moof) = take(&mut root)?; }
    if tag != b"moof" { return None; }
    let (tag, samples) = take(&mut root)?;
    if tag != b"mdat" || samples.is_empty() || !root.is_empty() { return None; }
    let data_offset = moof.len() + 16;
    let mut track = None;
    while !moof.is_empty() {
        let (name, child) = take(&mut moof)?;
        match name {
            b"traf" if track.is_none() => track = Some(child),
            b"mfhd" | b"free" => {}
            _ => return None,
        }
    }
    let mut traf = track?;
    let mut id = None;
    let mut default_duration = 0usize;
    let mut default_size = 0usize;
    let mut sample_bytes = 0usize;
    while !traf.is_empty() {
        let (name, child) = take(&mut traf)?;
        match name {
            b"tfhd" if id.is_none() => {
                let flags = word(child, 0)?;
                if flags & !0x02003a != 0 || child.len() != 8 + fields(flags & 0x3a) { return None; }
                let original = word(child, 4)? as u32;
                if original == 0 || original == u32::MAX { return None; }
                // child is a subslice of input. Only this validated field can be rewritten.
                id = Some(child.as_ptr().addr().checked_sub(input.as_ptr().addr())?.checked_add(4)?);
                if flags & 2 != 0 && word(child, 8)? != 1 { return None; }
                if flags & 8 != 0 { default_duration = word(child, 8 + fields(flags & 2))?; }
                if flags & 16 != 0 { default_size = word(child, 8 + fields(flags & 10))?; }
            }
            b"trun" if id.is_some() => {
                let flags = word(child, 0)?;
                let count = word(child, 4)?;
                let start = 8 + fields(flags & 5);
                let stride = fields(flags & 0xf00);
                if flags & !0x01000f05 != 0 || count == 0 ||
                    start.checked_add(stride.checked_mul(count)?)? != child.len() {
                    return None;
                }
                // Only a subsequent run may continue after the preceding sample data.
                if sample_bytes == 0 && flags & 1 == 0 { return None; }
                if flags & 1 != 0 && word(child, 8)? != data_offset.checked_add(sample_bytes)? { return None; }
                // Our trex provides no duration. Explicit run durations override tfhd.
                if flags & 0x100 != 0 {
                    for item in child[start..].chunks_exact(stride) {
                        if word(item, 0)? == 0 { return None; }
                    }
                } else if default_duration == 0 {
                    return None;
                }
                if flags & 0x200 != 0 {
                    let pos = fields(flags & 0x100);
                    for item in child[start..].chunks_exact(stride) {
                        sample_bytes = sample_bytes.checked_add(word(item, pos)?)?;
                    }
                } else {
                    sample_bytes = sample_bytes.checked_add(count.checked_mul(default_size)?)?;
                }
            }
            // The two timing UUIDs (tfxd, tfrf) are the only accepted PIFF extensions.
            b"uuid" if child.starts_with(&0x6d1d9b0542d544e680e2141daff757b2u128.to_be_bytes())
                || child.starts_with(&0xd4807ef2ca3946958e5426cb9e46a79fu128.to_be_bytes()) => {}
            b"tfdt" | b"free" | b"sdtp" => {}
            _ => return None,
        }
    }
    id.filter(|_| sample_bytes == samples.len())
}

const TRACK_ID: u32 = 1;

/// Replays and resumed fragments take the same path, even when the origin changes track IDs.
pub(crate) fn normalize(body: &mut [u8]) -> Option<()> {
    let field = track_field(body)?;
    body.get_mut(field..field.checked_add(4)?)?.copy_from_slice(&TRACK_ID.to_be_bytes());
    Some(())
}

fn word(data: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?) as usize)
}

fn fields(flags: usize) -> usize {
    4 * flags.count_ones() as usize
}

// The two codec setup records are bounded before writing, keeping all box
// sizes below 2^32 and all MPEG-4 descriptor lengths below 128.
fn atom(tag: &[u8; 4], fields: &[&[u8]]) -> Vec<u8> {
    let size = 8 + fields.iter().map(|f| f.len()).sum::<usize>();
    let mut out = Vec::with_capacity(size);
    out.extend_from_slice(&(size as u32).to_be_bytes());
    out.extend_from_slice(tag);
    for field in fields { out.extend_from_slice(field); }
    out
}

fn sample_entry(codec: &Codec) -> Option<Vec<u8>> {
    let entry = 1u64.to_be_bytes(); // reserved + data reference index
    match codec {
        Codec::H264 { width, height, sps, pps } => {
            if *width == 0 || *height == 0 || sps.len() < 4 || sps[0] & 0x9f != 7 || pps.first()? & 0x9f != 8 {
                return None;
            }
            let sn = u16::try_from(sps.len()).ok()?.to_be_bytes();
            let pn = u16::try_from(pps.len()).ok()?.to_be_bytes();
            let avcc = atom(b"avcC", &[&[1], &sps[1..4], &[0xff, 0xe1], &sn, sps, &[1], &pn, pps]);
            let dpi = (72u32 << 16).to_be_bytes();
            Some(atom(b"avc1", &[&entry, &[0; 16], &width.to_be_bytes(), &height.to_be_bytes(),
                &dpi, &dpi, &[0; 4], &[0, 1], &[0; 32], &[0, 24, 255, 255], &avcc]))
        }
        Codec::Aac { sample_rate, channels, config } => {
            let rates = [96000u32, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
            let header = u16::from_be_bytes(config.get(..2)?.try_into().ok()?);
            let index = (header >> 7) & 15;
            if config.len() > 64 || header >> 11 != 2 || rates.get(index as usize)? != &u32::from(*sample_rate)
                || !(1..=6).contains(channels) || (header >> 3) & 15 != *channels {
                return None;
            }
            let n = config.len() as u8;
            let esds = atom(b"esds", &[&[0; 4], &[3, n + 23, 0, 1, 0, 4, n + 15, 0x40, 0x15],
                &[0; 11], &[5, n], config, &[6, 1, 2]]);
            Some(atom(b"mp4a", &[&entry, &[0; 8], &channels.to_be_bytes(), &[0, 16], &[0; 4],
                &sample_rate.to_be_bytes(), &[0; 2], &esds]))
        }
    }
}

/// Build a one-track fragmented MP4 header directly before the first moof.
/// Version 1 clocks hold the 64-bit durations used by ten-million-tick manifests.
pub(crate) fn prepend(init: &Init, mut first: Vec<u8>) -> Option<Vec<u8>> {
    if init.timescale == 0 || init.duration == 0 { return None; }
    normalize(&mut first)?;
    let id = TRACK_ID.to_be_bytes();
    let scale = init.timescale.to_be_bytes();
    let duration = init.duration.to_be_bytes();
    let zero = [0u8; 4];
    let one = 1u32.to_be_bytes();
    let matrix = [65536u32, 0, 0, 0, 65536, 0, 0, 0, 1 << 30].map(u32::to_be_bytes).concat();
    let entry = sample_entry(&init.codec)?;
    let (handler, volume, width, height, media) = match init.codec {
        Codec::H264 { width, height, .. } => (b"vide", [0, 0], width, height,
            atom(b"vmhd", &[&one, &[0; 8]])),
        Codec::Aac { .. } => (b"soun", [1, 0], 0, 0, atom(b"smhd", &[&zero, &zero])),
    };
    let v1 = [1, 0, 0, 0];
    let mvhd = atom(b"mvhd", &[&v1, &[0; 16], &scale, &duration, &[0, 1, 0, 0, 1, 0],
        &[0; 10], &matrix, &[0; 24], &(TRACK_ID + 1).to_be_bytes()]);
    let tkhd = atom(b"tkhd", &[&[1, 0, 0, 7], &[0; 16], &id, &zero, &duration, &[0; 12],
        &volume, &[0; 2], &matrix, &width.to_be_bytes(), &[0; 2], &height.to_be_bytes(), &[0; 2]]);
    let mdhd = atom(b"mdhd", &[&v1, &[0; 16], &scale, &duration, &[0x55, 0xc4, 0, 0]]);
    let hdlr = atom(b"hdlr", &[&zero, &zero, handler, &[0; 13]]);
    let dref = atom(b"dref", &[&zero, &one, &atom(b"url ", &[&one])]);
    let stbl = atom(b"stbl", &[
        &atom(b"stsd", &[&zero, &one, &entry]), &atom(b"stts", &[&zero, &zero]),
        &atom(b"stsc", &[&zero, &zero]), &atom(b"stsz", &[&zero, &zero, &zero]),
        &atom(b"stco", &[&zero, &zero]),
    ]);
    let minf = atom(b"minf", &[&media, &atom(b"dinf", &[&dref]), &stbl]);
    let trak = atom(b"trak", &[&tkhd, &atom(b"mdia", &[&mdhd, &hdlr, &minf])]);
    let trex = atom(b"trex", &[&zero, &id, &one, &[0; 12]]);
    let moov = atom(b"moov", &[&mvhd, &trak, &atom(b"mvex", &[&trex])]);
    let ftyp = atom(b"ftyp", &[b"iso6", &zero, b"iso6isommp41"]);
    let prefix = ftyp.len() + moov.len();
    let size = first.len();
    first.try_reserve_exact(prefix).ok()?;
    first.resize(size + prefix, 0);
    first.copy_within(..size, prefix);
    first[..ftyp.len()].copy_from_slice(&ftyp);
    first[ftyp.len()..prefix].copy_from_slice(&moov);
    Some(first)
}


#[cfg(test)]
mod tests {
    use super::*;

    fn atom(tag: &[u8; 4], data: &[u8]) -> Vec<u8> {
        [&((data.len() + 8) as u32).to_be_bytes()[..], tag, data].concat()
    }

    fn sample(id: u32, extra: &[u8]) -> Vec<u8> {
        let tfhd = atom(b"tfhd", &[8u32.to_be_bytes(), id.to_be_bytes(), 1024u32.to_be_bytes()].concat());
        let offset = 68 + extra.len() as u32;
        let trun = atom(b"trun", &[513u32.to_be_bytes(), 1u32.to_be_bytes(), offset.to_be_bytes(), 1u32.to_be_bytes()].concat());
        let traf = atom(b"traf", &[tfhd, trun, extra.to_vec()].concat());
        [atom(b"moof", &traf), atom(b"mdat", &[1])].concat()
    }

    fn audio() -> Init {
        Init { timescale: 10_000_000, duration: 50_000_000_000,
            codec: Codec::Aac { sample_rate: 48000, channels: 2, config: vec![0x11, 0x90] } }
    }

    #[test]
    fn preserves_media_and_normalizes_the_fragment_track_id() {
        let fragment = sample(37, &[]);
        let bytes = prepend(&audio(), fragment.clone()).unwrap();
        assert!(bytes.ends_with(&sample(1, &[])));
        assert_eq!(&bytes[4..8], b"ftyp");
        let trex = bytes.windows(4).position(|tag| tag == b"trex").unwrap();
        assert_eq!(&bytes[trex + 8..trex + 12], &1u32.to_be_bytes());
        assert!(bytes.windows(4).any(|tag| tag == b"mp4a"));
    }

    #[test]
    fn later_and_resumed_fragments_use_the_same_track_even_with_a_leading_styp() {
        let styp = atom(b"styp", b"msix");
        let mut later = [styp.clone(), sample(52, &[])].concat();
        normalize(&mut later).unwrap();
        assert_eq!(later, [styp, sample(1, &[])].concat());
        let saved = later.clone();
        normalize(&mut later).unwrap();
        assert_eq!(later, saved);
    }

    #[test]
    fn requires_a_positive_duration_for_each_sample() {
        let fragment = |default: &[u32], durations: &[u32]| {
            let tfhd = atom(b"tfhd", &[if default.is_empty() { 0u32 } else { 8 }, 1]
                .iter().chain(default).flat_map(|n| n.to_be_bytes()).collect::<Vec<_>>());
            let offset = 64 + 4 * (default.len() + durations.len()) as u32;
            let trun = atom(b"trun", &[if durations.is_empty() { 513u32 } else { 769 }, 1, offset]
                .iter().chain(durations).chain(&[1]).flat_map(|n| n.to_be_bytes()).collect::<Vec<_>>());
            let traf = atom(b"traf", &[tfhd, trun].concat());
            [atom(b"moof", &traf), atom(b"mdat", &[1])].concat()
        };
        assert!(normalize(&mut fragment(&[], &[])).is_none());
        assert!(normalize(&mut fragment(&[0], &[])).is_none());
        assert!(normalize(&mut fragment(&[1], &[0])).is_none());
        assert!(normalize(&mut fragment(&[], &[1])).is_some());
        assert!(normalize(&mut fragment(&[1], &[])).is_some());
    }

    #[test]
    fn refuses_a_run_that_starts_at_the_moof() {
        let tfhd = atom(b"tfhd", &[8u32.to_be_bytes(), 1u32.to_be_bytes(), 1024u32.to_be_bytes()].concat());
        let trun = atom(b"trun", &[512u32.to_be_bytes(), 1u32.to_be_bytes(), 1u32.to_be_bytes()].concat());
        let traf = atom(b"traf", &[tfhd, trun].concat());
        let fragment = [atom(b"moof", &traf), atom(b"mdat", &[1])].concat();
        assert!(prepend(&audio(), fragment).is_none());
    }

    #[test]
    fn builds_avc_setup_and_requires_valid_sample_sizes() {
        let fragment = sample(9, &[]);
        let codec = Codec::H264 {
            width: 320, height: 180, sps: vec![0x67, 100, 0, 13, 0xac], pps: vec![0x68, 0xeb, 0xec],
        };
        let video = Init { codec, ..audio() };
        let bytes = prepend(&video, fragment.clone()).unwrap();
        assert!(bytes.windows(10).any(|v| v == b"avcC\x01\x64\x00\x0d\xff\xe1"));
        let mut bad = fragment;
        let trun = bad.windows(4).position(|v| v == b"trun").unwrap();
        bad[trun + 19] = 2;
        assert!(prepend(&video, bad).is_none());
    }

    #[test]
    fn refuses_invalid_or_protected_fragments() {
        let good = sample(1, &[]);
        for n in 0..good.len() { assert!(prepend(&audio(), good[..n].to_vec()).is_none()); }
        for bad in [sample(0, &[]), sample(u32::MAX, &[]), sample(1, &atom(b"senc", &[0; 8])),
                    sample(1, &atom(b"uuid", &[0; 16])), sample(1, &atom(b"tfhd", &[0; 8]))] {
            assert!(prepend(&audio(), bad).is_none());
        }
        assert!(prepend(&Init { timescale: 0, ..audio() }, good.clone()).is_none());
        let mismatched = Codec::Aac { sample_rate: 44100, channels: 1, config: vec![0x11, 0x90] };
        assert!(prepend(&Init { codec: mismatched, ..audio() }, good).is_none());
    }
}
