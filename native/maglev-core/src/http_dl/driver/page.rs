//! A response can claim to be media or a binary file while carrying a sign-in page.
pub(super) const LIMIT: usize = 8192;

/// Allow one extra window of padding. Slice only the inspection view so the writer
/// and resume comparison still receive every original byte, including a UTF-8 BOM.
pub(super) fn window(bytes: &[u8]) -> &[u8] {
    // Leave a BOM straddling the bound intact for candidate and classify.
    let padding = &bytes[..bytes.len().min(LIMIT)];
    let trimmed = padding.trim_ascii_start();
    let content = trimmed.strip_prefix(b"\xef\xbb\xbf").unwrap_or(trimmed).trim_ascii_start();
    &bytes[padding.len() - content.len()..]
}

/// Binary bodies take the fast path. A BOM can be split across reads.
pub(super) fn candidate(bytes: &[u8]) -> bool {
    let start = bytes[..bytes.len().min(LIMIT)].trim_ascii_start();
    let bom = b"\xef\xbb\xbf";
    bom.starts_with(start) || start.strip_prefix(bom).unwrap_or(start).trim_ascii_start().first().is_none_or(|&b| b == b'<')
}

/// Match tag names, not prefixes such as metadata, header, format or scriptable.
fn tag(start: &[u8], name: &[u8]) -> bool {
    start.get(..name.len()).is_some_and(|s| s.eq_ignore_ascii_case(name))
        && start.get(name.len()).is_some_and(|b| b.is_ascii_whitespace() || matches!(b, b'>' | b'/'))
}

/// Only recognize a script whose first statement navigates to a quoted address.
fn redirect_script(body: &[u8]) -> bool {
    let code = body.trim_ascii_start();
    let code = code.strip_prefix(b"window.").or_else(|| code.strip_prefix(b"document.")).unwrap_or(code);
    let Some(tail) = code.strip_prefix(b"location") else { return false };
    let target = if let Some(call) = tail.strip_prefix(b".replace").or_else(|| tail.strip_prefix(b".assign")) {
        call.trim_ascii_start().strip_prefix(b"(")
    } else {
        tail.strip_prefix(b".href").unwrap_or(tail).trim_ascii_start().strip_prefix(b"=")
    };
    target.is_some_and(|value| matches!(value.trim_ascii_start().first(), Some(b'\'' | b'"')))
}

/// Consume one tag, including quoted values. A refresh needs both attributes on this
/// tag and a numeric delay. A mention in another attribute or a partial tag is inert.
fn fragment_tag(start: &[u8]) -> Option<(&[u8], bool)> {
    let meta = tag(start, b"<meta");
    let tag_len = start.iter().position(|b| b.is_ascii_whitespace() || *b == b'>')?;
    let mut rest = &start[tag_len..];
    let mut refresh = false;
    let mut delay = false;
    loop {
        rest = rest.trim_ascii_start();
        if let Some(after) = rest.strip_prefix(b">") {
            return Some((after, meta && refresh && delay));
        }
        let end = rest.iter().position(|b| b.is_ascii_whitespace() || matches!(b, b'=' | b'>'))?;
        let name = &rest[..end];
        rest = rest[end..].trim_ascii_start();
        let Some(after) = rest.strip_prefix(b"=") else { continue };
        rest = after.trim_ascii_start();
        let value = match *rest.first()? {
            quote @ (b'"' | b'\'') => {
                let quoted = &rest[1..];
                let (value, tail) = quoted.split_at(quoted.iter().position(|&b| b == quote)?);
                rest = &tail[1..];
                value
            }
            _ => {
                let end = rest.iter().position(|b| b.is_ascii_whitespace() || *b == b'>')?;
                let (value, tail) = rest.split_at(end);
                rest = tail;
                value
            }
        };
        if name.eq_ignore_ascii_case(b"http-equiv") {
            refresh = value.eq_ignore_ascii_case(b"refresh");
        } else if name.eq_ignore_ascii_case(b"content") {
            let seconds = value.trim_ascii_start().split(|b| matches!(b, b';' | b',') || b.is_ascii_whitespace()).next()?;
            delay = seconds.first().is_some_and(u8::is_ascii_digit)
                && seconds.splitn(2, |&b| b == b'.').all(|part| part.iter().all(u8::is_ascii_digit));
        }
    }
}

/// Media cannot start with standalone HTML tags. Direct files can contain legitimate text fragments.
pub(super) fn starts_with_html(bytes: &[u8]) -> bool {
    classify(window(bytes), true, super::FreshFile::Binary)
}

/// Inspect only the beginning of one response. Skip comments rather than treating their examples as live tags.
/// A fragment needs a redirect, a form with a control or an explicit login action.
pub(super) fn page_body(bytes: &[u8], media: bool) -> bool {
    classify(bytes, media, super::FreshFile::Ordinary)
}

/// A full lookahead can end before an HTML fragment reveals what it does.
/// Keep ordinary short fragments and XML roots distinct from unfinished HTML.
pub(super) fn classify(bytes: &[u8], media: bool, fresh: super::FreshFile) -> bool {
    let unresolved = matches!(fresh, super::FreshFile::Binary) && bytes.len() >= LIMIT;
    let data = bytes[..bytes.len().min(LIMIT)].trim_ascii_start();
    let mut start = data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(data).trim_ascii_start();
    while let Some(comment) = start.strip_prefix(b"<!--") {
        let Some(end) = comment.windows(3).position(|w| w == b"-->") else { return unresolved };
        start = comment[end + 3..].trim_ascii_start();
    }
    if unresolved && !data.is_empty() && b"<!--".starts_with(start) {
        // The last comment consumed the window, or another comment is starting.
        return true;
    }
    // At the bound even a complete name can lack its delimiter. Once a byte
    // distinguishes a longer name (e.g. <header), ordinary tag rules apply.
    if start.is_empty() {
        return false;
    }
    let partial = |bytes: &[u8], name: &[u8]| {
        unresolved && name.get(..bytes.len()).is_some_and(|prefix| prefix.eq_ignore_ascii_case(bytes))
    };
    let opening = |name: &str| tag(start, name.as_bytes()) || partial(start, name.as_bytes());
    // Require a separator, but allow the window to end anywhere in its whitespace or the root name.
    let keyword = b"<!doctype";
    let doctype = partial(start, keyword)
        || start.split_at_checked(keyword.len()).is_some_and(|(word, rest)| {
            let root = rest.trim_ascii_start();
            word.eq_ignore_ascii_case(keyword)
                && root.len() < rest.len()
                && (tag(root, b"html") || partial(root, b"html"))
        });
    let document = doctype || ["<html", "<head", "<body"].into_iter().any(opening);
    if document && !matches!(fresh, super::FreshFile::ExplicitHtml) {
        return true;
    }
    if media && ["<form", "<script", "<title", "<meta"].iter().any(|name| tag(start, name.as_bytes())) {
        return true;
    }
    if !document && !["<form", "<p", "<div", "<main", "<section", "<center", "<h1", "<h2", "<script", "<title", "<meta", "<style", "<link"]
        .into_iter().any(opening)
    {
        return false;
    }
    if unresolved {
        return true;
    }
    let mut form = false;
    while let Some(pos) = start.iter().position(|&b| b == b'<') {
        start = &start[pos..];
        if let Some(comment) = start.strip_prefix(b"<!--") {
            let Some(end) = comment.windows(3).position(|w| w == b"-->") else { return false };
            start = &comment[end + 3..];
            continue;
        }
        if tag(start, b"<form") {
            form = true;
            let attrs = &start[..start.iter().position(|&b| b == b'>').unwrap_or(start.len())];
            if attrs.windows(5).any(|w| w.eq_ignore_ascii_case(b"login")) {
                return true;
            }
        } else if tag(start, b"</form") {
            form = false;
        } else if form && (tag(start, b"<input") || tag(start, b"<button")) {
            return true;
        }
        // A comparison in text such as "1 < 2" must not swallow the next tag.
        if !start.get(1).is_some_and(|b| b.is_ascii_alphabetic() || *b == b'/') {
            start = &start[1..];
            continue;
        }
        let Some((after, refresh)) = fragment_tag(start) else { return false };
        if refresh || (tag(start, b"<script") && redirect_script(after)) {
            return true;
        }
        // Literal tags in script, style and title text aren't live markup.
        let raw = ["script", "style", "title", "textarea"].iter().find(|name| tag(&start[1..], name.as_bytes()));
        start = if let Some(name) = raw {
            let Some(end) = after.windows(name.len() + 3).position(|w| w.starts_with(b"</") && tag(&w[2..], name.as_bytes())) else {
                return false;
            };
            &after[end..]
        } else {
            after
        };
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Leave exactly the requested number of bytes after a complete leading comment.
    fn at_comment_boundary(tail: &[u8], visible: usize) -> Vec<u8> {
        let mut body = b"<!--".to_vec();
        body.resize(LIMIT - visible - 3, b'x');
        body.extend_from_slice(b"-->");
        body.extend_from_slice(tail);
        body
    }

    #[test]
    fn portal_doctype_whitespace() {
        use super::super::FreshFile;
        for gap in ["  ", "\n", "\t", "\r", "\x0c", " \r\n\t "] {
            let page = format!("<!DoCtYpE{gap}HtMl><form action='/login'>");
            assert!(classify(page.as_bytes(), false, FreshFile::Binary), "{gap:?}");
            assert!(starts_with_html(page.as_bytes()), "{gap:?}");
            assert!(classify(page.as_bytes(), false, FreshFile::ExplicitHtml));
        }
    }

    #[test]
    fn portal_doctype_whitespace_at_limit() {
        let name = b"<!DOCTYPE \n  html";
        for visible in 1..=name.len() {
            let body = at_comment_boundary(name, visible);
            for media in [false, true] {
                assert!(classify(&body, media, super::super::FreshFile::Binary), "{visible} {media}");
            }
        }
    }

    #[test]
    fn portal_doctype_keeps_distinct_roots_and_explicit_reports() {
        use super::super::FreshFile;
        for root in ["<!DOCTYPE  svg>", "<!DOCTYPE\nhtml5>", "<!DOCTYPEhtml>", "<!DOCTYPE  htm"] {
            assert!(!classify(root.as_bytes(), false, FreshFile::Binary), "{root}");
            assert!(!starts_with_html(root.as_bytes()), "{root}");
        }
        assert!(!classify(b"<!DOCTYPE  html><p>Report", false, FreshFile::ExplicitHtml));
    }

    #[test]
    fn portal_comment_split_html_direct() {
        for visible in 1..=5 {
            let body = at_comment_boundary(b"<HtMl><form action='/login'>", visible);
            assert!(classify(&body[..LIMIT], false, super::super::FreshFile::Binary), "offset {}", LIMIT - visible);
        }
    }

    #[test]
    fn portal_comment_split_html_media() {
        for visible in 1..=5 {
            let body = at_comment_boundary(b"<html><form action='/login'>", visible);
            assert!(starts_with_html(&body), "offset {}", LIMIT - visible);
        }
    }

    #[test]
    fn portal_comment_split_fragment_and_declaration() {
        for name in ["<form", "<script", "<p", "<!DOCTYPE html", "<!--"] {
            for visible in 1..=name.len() {
                let body = at_comment_boundary(name.as_bytes(), visible);
                for media in [false, true] {
                    assert!(classify(&body, media, super::super::FreshFile::Binary), "{name} {visible} {media}");
                }
            }
        }
    }

    #[test]
    fn portal_comment_boundary_preserves_distinguishable_files() {
        for root in ["<?xml", "<svg", "<header", "<metadata", "<format", "<scriptable", "plain"] {
            let body = at_comment_boundary(root.as_bytes(), root.len());
            assert!(!classify(&body, false, super::super::FreshFile::Binary), "{root}");
            assert!(!starts_with_html(&body), "{root}");
        }
        let body = at_comment_boundary(b"<html", 5);
        assert!(!classify(&body, false, super::super::FreshFile::ExplicitHtml));
        assert!(!page_body(&body, false));
        assert!(!starts_with_html(&body[..LIMIT - 1]));
    }

    #[test]
    fn portal_padding_boundary_never_splits_a_bom() {
        for padding in LIMIT - 3..=LIMIT {
            let mut body = vec![b' '; padding];
            body.extend_from_slice(b"\xef\xbb\xbf<html>guest</html>");
            assert!(classify(window(&body), false, super::super::FreshFile::Binary), "{padding}");
        }
    }

    #[test]
    fn portal_refresh_matches_whole_attributes_in_one_tag() {
        for data in [
            &b"<meta http-equiv=refresh content='0;url=/login'>"[..],
            b"\xef\xbb\xbf<!-- guest --><META content='3; URL=/wifi' HTTP-EQUIV \n= \"ReFrEsH\" />",
            b"<meta charset=utf-8><title>Guest</title><meta data-x='>' http-equiv='refresh' content=0>",
            b"<div><meta content=\"0; /login\" http-equiv=REFRESH></div>",
            b"<style>p { color: red }</style><meta http-equiv=refresh content='0.5;url=/'>",
            b"<p>1 < 2<form><input></form>",
        ] {
            assert!(page_body(data, false), "{data:?}");
        }
    }

    #[test]
    fn portal_refresh_leaves_metadata_and_examples_alone() {
        for data in [
            &b"<metadata http-equiv='refresh' content='0'/>"[..],
            b"<meta name='refresh' content='0'>",
            b"<meta data-http-equiv=refresh content=0>",
            b"<meta http-equiv=refreshing content=0>",
            b"<meta http-equiv=refresh><meta content=0>",
            b"<meta http-equiv=refresh content='notes'>",
            b"<meta http-equiv=refresh content='1st edition'>",
            b"<style>p:before { content: '<meta http-equiv=refresh content=0>' }</style>",
            b"<meta title=' http-equiv=refresh ' content=0>",
            b"<meta http-equiv=refresh content='0;url=unfinished",
            b"<p><!-- <meta http-equiv=refresh content=0> -->",
            b"<div title='<meta http-equiv=refresh content=0>'>example</div>",
            b"<script>const example = '<meta http-equiv=refresh content=0>';</script>",
            b"<?xml version='1.0'?><meta http-equiv='refresh' content='0'/>",
        ] {
            assert!(!page_body(data, false), "{data:?}");
        }
    }

    #[test]
    fn portal_redirect_is_distinct_from_script_examples_and_xml() {
        for data in [
            &b"<script>window.location='/login'</script>"[..],
            b"<!-- guest --><SCRIPT type='text/javascript'> location.replace('/start'); </SCRIPT>",
            b"<script>window.location.href = '/wifi';</script>",
            b"<meta charset=utf-8><script>window.location='/login'</script>",
            b"<title>Guest</title><!-- note --><SCRIPT data-test='>'>document.location.assign('/wifi')</SCRIPT>",
            b"<script>console.log('hello')</script><script>location.replace('/login')</script>",
        ] {
            assert!(page_body(data, false), "{data:?}");
        }
        for data in [
            &b"<script>console.log('window.location=example')</script>"[..],
            b"<script>window.location === here</script>",
            b"<scripture>location.replace('/example')</scripture>",
            b"<?xml version='1.0'?><script>window.location='/login'</script>",
            b"Example: <script>window.location='/login'</script>",
            b"<meta charset=utf-8><!-- <script>location='/login'</script> -->",
            b"<div title=\"<script>location='/login'</script>\">example</div>",
            b"<title><script>location='/login'</script></title>",
            b"<div><textarea><script>location='/login'</script></textarea></div>",
            b"<meta charset=utf-8><script>const sample = \"<script>location='/login'</script>\";</script>",
        ] {
            assert!(!page_body(data, false), "{data:?}");
        }
    }

    #[test]
    fn portal_direct_checks_markup_not_substrings() {
        for data in [
            &b"\xef\xbb\xbf <!-- network --><HTML>"[..],
            b"<p>Login</p><form><input type=password></form>",
            b"<!-- notice --><p>Guest access</p><form action='/login'>",
        ] {
            assert!((0..=data.len()).all(|n| candidate(&data[..n])));
            assert!(page_body(data, false));
        }
        for data in [
            &b"<metadata><title>Track</title></metadata>"[..],
            b"<p>Instructions</p><!-- <form><input> -->",
            b"Example: <html><form action='/login'>",
            b"<format>html</format>",
            b"<title>Chapter one</title>",
            b"\x89PNG\r\n<html>",
        ] {
            assert!(!page_body(data, false));
        }
    }
}
