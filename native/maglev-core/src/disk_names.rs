//! The names a torrent's files get on a removable card.
//!
//! Cards are FAT32 or exFAT, which refuse some characters, and no file system takes more than 255 bytes. Android's folder
//! picker cleans such a name when it makes a file (`FileUtils.buildValidFatFilename` and `buildUniqueFile`, used by
//! `FileSystemProvider.createDocument` and `renameDocument`). Maglev writes to the card itself, so it cleans the names the
//! same way, and a torrent gets the names it would have had from a copy through the picker.
//!
//! The answer is worked out once, when a torrent comes to a folder, and saved with it (`librqbit::maglev_names`).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub use librqbit::maglev_names::Names;

/// The longest name, in bytes.
const MAX: usize = 255;
const NO_NAME: &str = "(invalid)";

/// One part of a path as a card can hold it.
pub fn clean(name: &str) -> String {
    if matches!(name, "" | "." | "..") {
        return NO_NAME.to_string();
    }
    let bad = |c: char| c <= '\u{1f}' || matches!(c, '"' | '*' | '/' | ':' | '<' | '>' | '?' | '\\' | '|' | '\u{7f}');
    let valid: String = name.chars().map(|c| if bad(c) { '_' } else { c }).collect();
    // Android leaves these to the card, which drops the dots and refuses a space.
    let cut = shorten(&valid, MAX);
    match cut.trim_end_matches(['.', ' ']) {
        "" => NO_NAME.to_string(),
        kept => kept.to_string(),
    }
}

/// Takes characters out of the middle until the name has room for "...", counted in UTF-16 as Android does it.
fn shorten(name: &str, max: usize) -> String {
    if name.len() <= max {
        return name.to_string();
    }
    let units: Vec<u16> = name.encode_utf16().collect();
    // Half of a character that was cut in two counts as one byte.
    let bytes = |u: &[u16]| char::decode_utf16(u.iter().copied()).map(|c| c.map_or(1, char::len_utf8)).sum::<usize>();
    let max = max.saturating_sub(3);
    let (mut head, mut tail) = (units.len() / 2, units.len() - units.len() / 2);
    let mut left = units.clone();
    // Every unit takes at least one byte, so a very long name is counted only once it is near its end length.
    while head + tail > max || bytes(&left) > max {
        if (head + tail) / 2 >= head {
            tail -= 1;
        } else {
            head -= 1;
        }
        if head + tail <= max {
            left = [&units[..head], &units[units.len() - tail..]].concat();
        }
    }
    let middle = left.len() / 2;
    left.splice(middle..middle, "...".encode_utf16());
    char::decode_utf16(left).map(|c| c.unwrap_or('_')).collect()
}

/// `name` with a number while another file or folder has it, as Android numbers it: "a (1).mkv", or "Show (1)" for a folder.
fn free_name(name: String, folder: bool, taken: impl Fn(&str) -> bool) -> String {
    if !taken(&name) {
        return name;
    }
    let (stem, ending) = match name.rfind('.') {
        Some(dot) if !folder => name.split_at(dot),
        _ => (name.as_str(), ""),
    };
    (1u32..)
        .map(|n| {
            let end = format!(" ({n}){ending}");
            // An ending that alone fills the name leaves no room for the number behind it.
            if end.len() + 8 > MAX {
                return format!("{} ({n})", shorten(&name, MAX - 16));
            }
            format!("{}{end}", shorten(stem, MAX - end.len()))
        })
        .find(|candidate| !taken(candidate))
        .unwrap_or(name.clone())
}

fn key(name: &str) -> String {
    name.to_lowercase()
}

/// The names for a torrent whose folder is `folder`: none on the phone's own storage, where every name a torrent had works
/// as before. `files`: index and path in the torrent, all but the padding, in the torrent's order, so the first of two names
/// that become one keeps it.
pub fn plan<'a>(files: impl IntoIterator<Item = (usize, &'a str)>, folder: &Path) -> Names {
    let mut names = Names::new();
    if crate::http_dl::rules::card_root(folder).is_none() {
        return names;
    }
    // Each folder of the torrent by its path on the card, and what is in it. A card takes "Show" and "show" for one name.
    let mut taken: HashSet<(PathBuf, String)> = HashSet::new();
    let mut folders: HashMap<(PathBuf, String), PathBuf> = HashMap::new();
    for (i, path) in files {
        let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
        let Some((last, above)) = parts.split_last() else { continue };
        let mut at = PathBuf::new();
        for part in above {
            let known = folders.get(&(at.clone(), key(part))).cloned();
            at = known.unwrap_or_else(|| {
                let name = free_name(clean(part), true, |n| taken.contains(&(at.clone(), key(n))));
                taken.insert((at.clone(), key(&name)));
                let made = at.join(&name);
                folders.insert((at.clone(), key(part)), made.clone());
                // A folder with exactly this name in the torrent is the same one.
                folders.entry((at.clone(), key(&name))).or_insert_with(|| made.clone());
                made
            });
        }
        let name = free_name(clean(last), false, |n| taken.contains(&(at.clone(), key(n))));
        taken.insert((at.clone(), key(&name)));
        let on_card = at.join(name);
        if on_card != Path::new(path) {
            names.insert(i, on_card);
        }
    }
    names
}

/// `plan` for a `.torrent`. Without a readable one there is nothing to name.
pub fn plan_for(torrent: &[u8], folder: &Path) -> Names {
    let layout = crate::takeover::Layout::from_torrent(torrent);
    layout.map(|l| plan(l.real_names(), folder)).unwrap_or_default()
}

/// The names saved with a torrent for `folder`. An error when the record can't be read.
pub fn saved(session_dir: &Path, id: &str, folder: &Path) -> std::io::Result<Names> {
    librqbit::maglev_names::read(&librqbit::maglev_not_ours::dir_in(session_dir, id), folder)
}

/// For a folder the person points the torrent to: the names it had there before, else those it gets now.
pub fn saved_or_planned(session_dir: &Path, id: &str, folder: &Path, torrent: &[u8]) -> Names {
    let before = saved(session_dir, id, folder).unwrap_or_default();
    if before.is_empty() { plan_for(torrent, folder) } else { before }
}

/// The files whose name changes between two folders: the path in the first one, and the path in the second.
pub fn renamed(torrent: &[u8], from: &Names, to: &Names) -> HashMap<PathBuf, PathBuf> {
    let Some(old) = crate::takeover::Layout::from_torrent(torrent) else { return HashMap::new() };
    let new = old.clone().named(to);
    let pairs = old.named(from).files.into_iter().zip(new.files).filter(|(a, b)| !a.padding && a.rel != b.rel);
    pairs.map(|(a, b)| (a.rel.into(), b.rel.into())).collect()
}

/// The path in the second folder of a file that has `rel` in the first.
pub fn new_name(renamed: &HashMap<PathBuf, PathBuf>, rel: &Path) -> PathBuf {
    renamed.get(rel).cloned().unwrap_or_else(|| rel.to_path_buf())
}

/// The name of the torrent's own folder inside `parent`.
pub fn folder_name(parent: &Path, name: String) -> String {
    if crate::http_dl::rules::card_root(parent).is_some() { clean(&name) } else { name }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_cleaned_the_way_android_does_it() {
        for (name, expected) in [
            ("Show: Part 1.mkv", "Show_ Part 1.mkv"),
            ("a\"*/:<>?\\|\u{7f}\n.x", "a___________.x"),
            ("Café [1080p]; ok.mkv", "Café [1080p]; ok.mkv"),
            ("Vol. 1...", "Vol. 1"),
            ("name. ", "name"),
            (" .hidden", " .hidden"),
            ("", "(invalid)"),
            ("..", "(invalid)"),
            ("...", "(invalid)"),
        ] {
            assert_eq!(clean(name), expected, "{name:?}");
        }
        assert_eq!(clean(&"x".repeat(255)), "x".repeat(255));
        // 252 bytes are kept, from both ends, around three dots.
        assert_eq!(clean(&format!("{}.mkv", "x".repeat(300))), format!("{}...{}.mkv", "x".repeat(126), "x".repeat(122)));
        for long in ["é".repeat(400), "😀".repeat(200), format!("a{}", "😀".repeat(200)), "x".repeat(200_000)] {
            let short = clean(&long);
            assert!(short.len() <= 255 && short.len() > 240, "{} bytes", short.len());
        }
    }

    #[test]
    fn only_a_card_gets_other_names() {
        let files = ["a?", "a*", "A_", "S: 1/x", "S? 1/x", "s: 1/y", "plain/z"];
        let of = |folder: &str| plan(files.iter().copied().enumerate(), Path::new(folder));
        let expected = ["a_", "a_ (1)", "A_ (2)", "S_ 1/x", "S_ 1 (1)/x", "S_ 1/y"];
        assert_eq!(of("/storage/1A2B-3C4D/Films"), expected.iter().map(PathBuf::from).enumerate().collect());
        assert_eq!(of("/storage/emulated/0/Download/Maglev"), Names::new());
        assert_eq!(folder_name(Path::new("/storage/1A2B-3C4D"), "S: 1".into()), "S_ 1");
        assert_eq!(folder_name(Path::new("/storage/emulated/0"), "S: 1".into()), "S: 1");
    }

    #[test]
    fn a_number_fits_into_a_long_name() {
        let long = format!("{}.mkv", "x".repeat(251));
        let upper = long.to_uppercase();
        let files = [long.as_str(), upper.as_str()];
        let names = plan(files.iter().copied().enumerate(), Path::new("/storage/1A2B-3C4D"));
        let second = names[&1].to_string_lossy().into_owned();
        assert!(second.len() <= 255 && second.ends_with(" (1).MKV"), "{second}");
    }
}
