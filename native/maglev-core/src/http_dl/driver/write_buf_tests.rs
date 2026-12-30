use super::*;

type Calls = Vec<(u64, usize)>;

fn sink<'a>(calls: &'a mut Calls, disk: &'a mut Vec<u8>) -> impl FnMut(&[u8], u64) -> io::Result<()> + 'a {
    move |b, off| {
        calls.push((off, b.len()));
        let end = off as usize + b.len();
        if disk.len() < end {
            disk.resize(end, 0);
        }
        disk[off as usize..end].copy_from_slice(b);
        Ok(())
    }
}

#[test]
fn a_full_buffer_is_written_in_one_call_at_its_start() {
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let mut w = sink(&mut calls, &mut disk);
    let mut b = WriteBuf::new(0);
    let now = Instant::now();
    let chunk = vec![7u8; 16 * 1024];
    for _ in 0..(WRITE_BUF_BYTES / chunk.len() - 1) {
        b.push(&chunk, now, &mut w).unwrap();
    }
    assert_eq!(b.written(), 0, "nothing written before the buffer is full");
    b.push(&chunk, now, &mut w).unwrap();
    assert_eq!(b.written(), WRITE_BUF_BYTES as u64);
    assert_eq!(b.pending(), 0);
    drop(w);
    assert_eq!(calls, vec![(0, WRITE_BUF_BYTES)]);
}

#[test]
fn full_blocks_after_a_buffered_prefix_are_written_from_the_input_slice() {
    let data: Vec<u8> = (0..WRITE_BUF_BYTES * 3 + 17).map(|i| (i % 251) as u8).collect();
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let mut w = sink(&mut calls, &mut disk);
    let (mut pointers, mut b) = (Vec::new(), WriteBuf::new(1000));
    let now = Instant::now();
    b.push(&data[..13], now, &mut w).unwrap();
    b.push(&data[13..], now, &mut |block, off| {
        pointers.push(block.as_ptr());
        w(block, off)
    }).unwrap();
    assert_eq!(pointers.len(), 3);
    assert_eq!(pointers[1], data[WRITE_BUF_BYTES..].as_ptr());
    assert_eq!(pointers[2], data[2 * WRITE_BUF_BYTES..].as_ptr());
    let written = 1000 + (3 * WRITE_BUF_BYTES) as u64;
    assert_eq!((b.written(), b.received()), (written, written + 17));
    b.flush(&mut w).unwrap();
    drop(w);
    assert_eq!(calls, vec![
        (1000, WRITE_BUF_BYTES),
        (1000 + WRITE_BUF_BYTES as u64, WRITE_BUF_BYTES),
        (1000 + 2 * WRITE_BUF_BYTES as u64, WRITE_BUF_BYTES),
        (written, 17),
    ]);
    assert_eq!(&disk[1000..], data.as_slice());
}

#[test]
fn a_failed_direct_write_is_held_for_a_retry_at_the_same_offset() {
    let data = vec![7; WRITE_BUF_BYTES];
    let mut b = WriteBuf::new(1000);
    let now = Instant::now();
    let mut fail = |block: &[u8], off| {
        assert_eq!(off, 1000);
        assert_eq!(block, data);
        Err(io::ErrorKind::Other.into())
    };
    assert!(b.push(&data, now, &mut fail).is_err());
    assert_eq!((b.written(), b.received()), (1000, 1000 + WRITE_BUF_BYTES as u64));
    assert!(b.due(now + WRITE_BUF_MAX_AGE));
    assert!(b.flush(&mut fail).is_err());
    assert_eq!(b.written(), 1000);
    b.flush(&mut |block, off| {
        assert_eq!(off, 1000);
        assert_eq!(block, data);
        Ok(())
    }).unwrap();
    assert_eq!((b.written(), b.pending()), (1000 + WRITE_BUF_BYTES as u64, 0));
    assert!(!b.due(now + WRITE_BUF_MAX_AGE));
}

#[test]
fn a_short_range_reserves_only_enough_for_its_remaining_bytes() {
    let mut b = WriteBuf::with_capacity(1000, 17);
    assert_eq!(b.buf.capacity(), 17);
    let now = Instant::now();
    b.push(&[1; 17], now, &mut |_, _| panic!("short range fills below the write threshold")).unwrap();
    assert_eq!((b.written(), b.received()), (1000, 1017));
}

#[test]
fn an_explicit_flush_writes_the_partial_buffer_and_an_empty_flush_writes_nothing() {
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let mut w = sink(&mut calls, &mut disk);
    let mut b = WriteBuf::new(0);
    b.flush(&mut w).unwrap();
    b.push(&[1, 2, 3], Instant::now(), &mut w).unwrap();
    assert_eq!((b.written(), b.received()), (0, 3));
    b.flush(&mut w).unwrap();
    assert_eq!((b.written(), b.received()), (3, 3));
    b.flush(&mut w).unwrap();
    drop(w);
    assert_eq!(calls, vec![(0, 3)]);
    assert_eq!(disk, vec![1, 2, 3]);
}

#[test]
fn offsets_stay_right_across_partial_fills_and_a_resume_offset() {
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let mut w = sink(&mut calls, &mut disk);
    let mut b = WriteBuf::new(1000);
    let now = Instant::now();
    let data: Vec<u8> = (0..(WRITE_BUF_BYTES * 2 + 123)).map(|i| (i % 251) as u8).collect();
    // Odd-sized pieces that straddle the buffer edge.
    for piece in data.chunks(70_001) {
        b.push(piece, now, &mut w).unwrap();
    }
    b.flush(&mut w).unwrap();
    assert_eq!(b.written(), 1000 + data.len() as u64);
    drop(w);
    assert_eq!(calls, vec![(1000, WRITE_BUF_BYTES), (1000 + WRITE_BUF_BYTES as u64, WRITE_BUF_BYTES), (1000 + 2 * WRITE_BUF_BYTES as u64, 123)]);
    assert_eq!(&disk[1000..], &data[..]);
}

#[test]
fn written_never_exceeds_what_reached_the_disk() {
    use std::cell::Cell;
    let disk_len = Cell::new(0u64);
    let fail = Cell::new(false);
    let mut w = |b: &[u8], off: u64| -> io::Result<()> {
        if fail.get() {
            return Err(io::Error::new(io::ErrorKind::Other, "disk"));
        }
        disk_len.set(disk_len.get().max(off + b.len() as u64));
        Ok(())
    };
    let mut b = WriteBuf::new(0);
    let now = Instant::now();
    b.push(&vec![0u8; 200_000], now, &mut w).unwrap();
    assert!(b.written() <= disk_len.get() && b.written() == 0);
    b.push(&vec![0u8; 200_000], now, &mut w).unwrap();
    assert_eq!(b.written(), 0, "400_000 bytes is still below the buffer size, so still buffered");
    // Fill past the edge while the disk fails: the persisted position must not move.
    fail.set(true);
    let before = b.written();
    assert!(b.push(&vec![0u8; WRITE_BUF_BYTES], now, &mut w).is_err());
    assert_eq!(b.written(), before);
    assert!(b.flush(&mut w).is_err());
    assert_eq!(b.written(), before);
    fail.set(false);
    b.flush(&mut w).unwrap();
    assert_eq!(b.written(), b.received());
    assert!(b.written() <= disk_len.get());
}

#[test]
fn a_waiting_buffer_becomes_due_after_the_max_age() {
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let mut w = sink(&mut calls, &mut disk);
    let mut b = WriteBuf::new(0);
    let t0 = Instant::now();
    assert!(!b.due(t0 + Duration::from_secs(10)), "empty is never due");
    b.push(&[9], t0, &mut w).unwrap();
    assert!(!b.due(t0 + WRITE_BUF_MAX_AGE - Duration::from_millis(1)));
    assert!(b.due(t0 + WRITE_BUF_MAX_AGE));
    b.flush(&mut w).unwrap();
    assert!(!b.due(t0 + Duration::from_secs(10)));
}

#[test]
fn smaller_blocks_batch_and_preserve_short_tail_after_failure() {
    let block = 256 * 1024;
    let data: Vec<u8> = (0..block * 2 + 37).map(|i| (i % 251) as u8).collect();
    let mut b = WriteBuf::with_block(1000, data.len() as u64, block);
    let (mut calls, mut disk) = (Vec::new(), Vec::new());
    let now = Instant::now();
    {
        let mut w = sink(&mut calls, &mut disk);
        for chunk in data.chunks(70_001) {
            b.push(chunk, now, &mut w).unwrap();
        }
    }
    assert_eq!(calls, vec![(1000, block), (1000 + block as u64, block)]);
    let tail_offset = 1000 + (2 * block) as u64;
    assert_eq!((b.written(), b.pending()), (tail_offset, 37));
    assert!(b.flush(&mut |_, _| Err(io::ErrorKind::Other.into())).is_err());
    assert_eq!((b.written(), b.pending()), (tail_offset, 37));
    b.flush(&mut sink(&mut calls, &mut disk)).unwrap();
    assert_eq!(calls.last(), Some(&(tail_offset, 37)));
    assert_eq!(&disk[1000..], data.as_slice());
    assert_eq!(b.written(), 1000 + data.len() as u64);
}
