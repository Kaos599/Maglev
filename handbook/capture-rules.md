# Replay a browser file scan

Use Node 22.18 or newer. Run `npm run capture:rules` to see six examples, or pass a JSON array of synthetic link targets on standard input.

```sh
printf '%s\n' '["/video.m3u8","./video.m3u8","/preview?label=paper.pdf","/paper.pdf"]' |
  npm run --silent capture:rules -- --stdin
```

In this example, the playlist takes slot 1. The second row resolves to the same link and gets no slot. The third only names a PDF in the query. The fourth is a PDF and takes slot 2. A link to `/paper%2epdf` also matches because the last path segment is decoded once for recognition.

The command runs the main-frame JavaScript from `PageScan.kt` against a local document of plain anchors. It never visits a site. Use made-up examples without private links or personal data. The input limit is 4,096 strings and 256 KiB. Invalid input exits with code 2.

## Read the result

`reports` counts unique links sent by the page scan. Each row gives its position, the registry type when known, an installer warning flag, a slot number if admitted and a reason. Positions and slots start at 1. Output omits filenames, addresses and query values.

| Reason | Meaning |
| --- | --- |
| `reported` | This link reached the page scan bridge. |
| `duplicate` | The same resolved link was reported earlier. Distinct query values can identify different resources. |
| `query-or-fragment-only` | Only the query or fragment looks like a file. |
| `excluded` | The type is known but a plain anchor alone is insufficient, as for images or transport segments. |
| `unrecognized` | No registered extension matches the path. |
| `invalid`, `non-web`, `too-long` | The address failed to parse, uses a scheme other than HTTP or HTTPS, or exceeds the scanner’s length limit. |
| `scan-limit` | The scanner did not visit this anchor. It examines up to 3,000 per full scan. |
| `report-limit` | The document already used its 500 slots. |
| `not-reported` | The registry allows this type but the scanner did not report it. Check the generated rules and the fixture. |

These decisions cover the initial hyperlink pass only. A real page can spend slots on media or images first. Response types, embedded players, redirects, native classification and playlist readability require separate tests. Use `node scripts/test-capture-rules.js` to replay the boundary cases, including 500 misleading query strings followed by a valid PDF.
