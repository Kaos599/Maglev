/// True only when the response explicitly names an HTML media type. This says nothing about its privacy.
pub(crate) fn positive_html_response(status: u16, content_type: Option<&str>, check: bool) -> bool {
    if check || !matches!(status, 200 | 206) {
        return false;
    }
    content_type.is_some_and(|value| {
        let mime = value.split(';').next().unwrap_or("").trim();
        mime.eq_ignore_ascii_case("text/html") || mime.eq_ignore_ascii_case("application/xhtml+xml")
    })
}

#[cfg(test)]
mod tests {
    use super::positive_html_response;

    #[test]
    fn only_successful_unchallenged_exact_html_types_are_positive() {
        for (status, ty, check, expected) in [
            (200, Some("text/html"), false, true),
            (206, Some(" Text/HTML; charset=UTF-8 "), false, true),
            (200, Some("application/xhtml+xml"), false, true),
            (200, Some("text/html-extra"), false, false),
            (200, Some("application/xhtml"), false, false),
            (200, Some("application/xhtml+xml-malformed"), false, false),
            (200, Some("application/json"), false, false),
            (200, Some("application/vnd.apple.mpegurl"), false, false),
            (200, None, false, false),
            (200, Some("text/html"), true, false),
            (401, Some("text/html"), false, false),
            (403, Some("text/html"), false, false),
            (429, Some("text/html"), false, false),
            (503, Some("text/html"), false, false),
            (204, Some("text/html"), false, false),
        ] {
            assert_eq!(positive_html_response(status, ty, check), expected, "{status} {ty:?} {check}");
        }
    }
}
