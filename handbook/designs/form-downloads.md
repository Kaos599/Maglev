# Downloads that come from sending a form

Status: not built. Part of issue #596. This page says why, so nobody starts it from the wrong end.

## What works today

- A form sent with GET. The file has an ordinary address, so Maglev downloads it with the page's session.
- A form sent with POST whose answer is a redirect to the file. WebView follows the redirect and Maglev gets the file's own address.
- A page that fetches the file itself after the form and hands it over as a `blob:` or `data:` link. Maglev copies it out of the page (`KT/browser/PageFileJobs.kt`).

## What does not work

A form sent with POST that the server answers with the file itself. Maglev gets the form's address and asks for it with GET, so the server sends a web page or an error instead of the file, and the download says so.

## Why it can't be repeated safely

- WebView hands over a download as an address, a type, a name and a size ([DownloadListener](https://developer.android.com/reference/android/webkit/DownloadListener)). It gives no method, no form data and no way to go on reading the answer. By then the form has been sent.
- Maglev never sees the form's data either: [WebResourceRequest](https://developer.android.com/reference/android/webkit/WebResourceRequest) has the method and the headers, but no body.
- So the only way to the file is to send the form a second time. A form can place an order, use up a download count, spend a one-time token or post a message, and nothing in the form or the answer says that it doesn't. Maglev never sends a form twice.

## Why it can't be caught before it is sent

Sending the form with `fetch` instead would keep the answer in the page, and a file could then be copied out like a `blob:`. But a form doesn't say whether its answer is a file or a page. Maglev would have to do this for every form, sign-in and payment forms too, and then show the answer page itself. That breaks redirects to other sites, cookies those sites set, the page's address and Back, and `fetch` can't read another site's answer at all.

## What could be built

Only with a person's yes each time: "This file comes from a form. Send the form again to save it?", like the question a browser asks before it sends a form again on Reload. That still sends the form twice, so it needs the maintainer's decision first, and then a model with these rules:

1. A form is never sent again without a yes for that one file.
2. One yes sends it at most once, also when Android closes Maglev right after.
3. The form goes only to the site it was made for, from the page that has it, with that page's session.
