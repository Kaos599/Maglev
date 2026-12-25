# Check that Maglev sees, saves and fills in sign-ins on a page

`password-page-server.js` serves small sign-in pages over https. They ask for a made-up sign-in: name `reader`, password
`paper-lantern-7`. The server's log says only "right" or "wrong".

Use a disposable Android emulator with a Google APIs image (it allows `adb root`), the Maglev PR build and a screen lock.
Write down the build revision, the Android version and the WebView version.

```sh
adb -s "$serial" root
adb -s "$serial" shell locksettings set-pin 1234
for port in 18893 18894 18895; do adb -s "$serial" reverse tcp:$port tcp:$port; done
node scripts/device/password-page-server.js     # prints the command that lets WebView accept its certificate
```

Run the printed command, force-stop Maglev PR and open it. In **Settings > Browser > Passwords** put Maglev in charge. Type
`https://localhost:18893/` in the browser. Delete the saved sign-in and the never entries between rows where it matters.

## Saving

| Do this | Expect |
|---|---|
| **/one**: type the name and the password, tap Sign in | "Signed in", then the question to save, for `localhost` and `reader` |
| **/one** with a wrong password | "Wrong name or password" and no question, also after 10 seconds |
| **/one** with a wrong password, then the right one | One question, after the right one. Show the password in it: it is the right one |
| **/one** with the name `nobody` | "No entry" (403) and no question |
| **/one**: paste the password instead of typing it | One question |
| **/two**: the name, Next, the password, Sign in | One question, with the name from the first page |
| **/script**, wrong and then right | None after the wrong one (401), one after the right one |
| **/component**, wrong and then right | The same |
| **/signup**: any e-mail and password | The question comes with "Check your e-mail", for the new password |
| **/change**: old, new, new again, Change | The question comes though the form is still there. It holds the new password, not the old one |
| **/code**: type in every box and send | No question |
| **/one** in a private tab | No question |
| `http://localhost:18895/one` | No question and no names above the keyboard |
| **/one**, Sign in, and at once type another address | No question |
| Put the phone's app in charge, reload **/one**, sign in | Nothing from Maglev |

## Filling in

Save `reader` on **/one** first. Every page says what its boxes hold: "Boxes: password filled".

| Do this | Expect |
|---|---|
| **/one**: tap a box, tap `reader`, unlock with the PIN | "password filled". The form isn't sent. Tap Sign in: the log says `right` |
| **/two**: the same on both pages | The name on the first page, the password on the second |
| **/react**: the same | "password filled" and "Copy: password" |
| **/script**, **/component** | The same as **/one** |
| **/one**: tap `reader`, cancel the unlock, tap it again and unlock | "password filled" |
| **/away**: tap Reload in 5 seconds, tap a box and `reader`, wait for the reload behind the unlock, then unlock | Maglev says the page changed. "Boxes: empty" |
| **/code**: tap every box | No names |
| **/frame**: tap the boxes of each frame | No names, and nothing in any frame |
| **/one**: tap a box, open another tab | The names go away |
| **/one** in a private tab: tap a box, tap `reader`, unlock | "password filled" |

Then with the five minutes running, so right after a fill on **/one**. Save a sign-in on port 18894 too: All stands only where the site itself has something saved.

| Do this | Expect |
|---|---|
| **/one** at `https://localhost:18894/`: tap a box, All, `reader` of port 18893, **Fill in** | The prompt comes although the last one was a moment ago, and says "fill in this password on another address". Cancel: "Boxes: empty" |
| The same, and unlock. Then All, `reader`, **Fill in** once more | "password filled", and the prompt again the second time |

## What asks, and what goes

Every prompt says what it is for: "Maglev needs this to …". Use an import file with a few made-up sign-ins.

| Do this | Expect |
|---|---|
| Force-stop Maglev PR and open it, so that no fill is remembered. Sign in on **/one** by hand. In the question: Details, the eye | The password, with no prompt |
| Sign in on **/one**, press Home, open Maglev again: Details, the eye | A prompt, "show the password you typed". Cancel: dots, and the question is still open. The next tap on the eye asks again |
| Delete what is saved. Add password: `https://localhost:18893`, name `other`, password `paper-lantern-7`. On **/one** tap a box, tap `other`, unlock. Change the name to `reader`, tap Sign in. In the question: Details, the eye | A prompt, "show this password", though the unlock was a moment ago. Cancel: dots. The next tap asks again |
| On **/change** fill in `other` as the old password, type a new one twice, Change. Details, the eye | A prompt. The new one was typed, but the page has a saved one too |
| In a new tab, **/signup** by hand. Details, the eye | A prompt: it is the same site |
| Save `reader` on **/one**. Edit the entry to another password. Sign in on **/one** with the right one, tap Update, unlock, and open the entry | "Use the previous password" is there though this one worked, with "The one saved now is kept too." Tap it and unlock: Show gives the other password |
| An entry: Show, unlock, press Home, come back | Dots |
| An entry: Show, unlock and press Home at once | Dots on return |
| An entry: Edit, unlock, press Home, come back | Dots, and "Leave empty to keep the saved one." |
| An entry: Edit, unlock, type one letter, press Home, come back (once more with TalkBack on) | The box is empty with no dots, and a line says that it was cleared. TalkBack says that line without a tap |
| Then Save | "Nothing changed. The password is still the old one." With another username typed before Save: "Username saved. The password is still the old one." |
| Import a file, open **Settings > Browser > Passwords**, tap **Undo the last import** | A question with how many passwords go and how many go back. Cancel changes nothing |
| The same, Undo import | The prompt says "undo the last import". After the unlock the entries are gone |
| Import, **Undo import** on the last page of the import | The same question |
| Import, set the phone's clock two days ahead, open the Passwords page | No "Undo the last import" |

## The line that says which app is in charge

It is shown once in the life of an install, so clear Maglev PR's data before each row and set up what the row needs.

| Do this | Expect |
|---|---|
| Maglev in charge, nothing saved: tap a box of **/one** | "Maglev saves and fills your passwords." right above the keyboard, with Change. It goes when the keyboard closes and doesn't come back |
| The phone's app in charge: tap the password box of **/one** | The same line with that app's name |
| No screen lock, Maglev in charge: tap a box | No line, since Maglev can't save there |
| Tap Change | Settings > Browser > Passwords opens |

## A page that gets in the way

**/hostile** names its elements after the DOM's own functions, replaces those functions, and looks for Maglev's.

| Do this | Expect |
|---|---|
| Open it | "Names found: none" and "Page saw: nothing" |
| Sign in by hand | The question to save, as on **/one** |
| Fill in `reader` | "password filled". "Page saw" names no function of Maglev's: only `Page saw: nothing` |
| Tap **Move the focus 5000 times** | The browser stays usable. The names show or not, and nothing is filled in |
| Tap **Plant a password and send it 5000 times** | No question: nobody typed it |
| Tap **Cover the password box in 5 seconds**, tap the password box and `reader`, wait for the cover, then unlock | Maglev says the page changed. "Boxes: empty" |
| Reload, tap **Swap the password box while the name is filled in**, then fill in | The name at most. Never the password |

## Cost and leaks

```sh
adb -s "$serial" logcat -d | grep -c 'paper-lantern\|planted-'     # 0
adb -s "$serial" logcat -d -s PasswordPage                          # nothing
```

`scripts/test-password-page.js` counts what a page costs on which nobody touches a sign-in box: one short message each way,
two listeners, no search of the page and no timer.

Undo everything: `adb -s "$serial" shell "rm /data/local/tmp/webview-command-line; locksettings clear --old 1234"` and
`adb -s "$serial" reverse --remove-all`.

## Known limits

- "It worked" is a guess: the form went away and didn't come back. A site that shows an error on a page without a form looks
  like a yes, unless it answers with an error status.
- A form in a component that hides its inside (a closed shadow root) isn't seen, nor is a sign-in inside a frame.
- A password the person pasted or a keyboard put in counts as typed. One that a page's script put in doesn't.
- While the phone's app is in charge there is no script in the page. The line about who is in charge then comes with a
  password box, not with a name box.
