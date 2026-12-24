------------------------ MODULE PublicationRestart ------------------------
EXTENDS Naturals
CONSTANT Design

\* One finished file on the phone is published into the user's folder. The process can die at any step. A provider call
\* is taken to have settled by the time the next process looks. "made" is the document this torrent created.
VARIABLES phase,     \* idle, copying, intent, called, judged, saved
          intent,    \* the saved receipt: none, open (with the made document's identity), proven, or borrowed (no proof)
          made,      \* absent, temp, final, swept, edited (the user changed it, so it is theirs now)
          sameId,    \* the saved identity still matches the made document
          other,     \* a document of the user's under the wanted name: absent, same (equal bytes), different
          extra,     \* whole copies of this torrent's file beyond the first
          phone,     \* the staged file is still on the phone
          crashes, badDelete, claimedOther, readable
vars == <<phase, intent, made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

Init == /\ phase = "idle" /\ intent = "none" /\ made = "absent" /\ sameId = TRUE /\ extra = 0
        /\ other \in {"absent", "same", "different"}
        /\ phone = TRUE /\ crashes = 0 /\ badDelete = FALSE /\ claimedOther = FALSE /\ readable = TRUE

\* A temporary document takes the bytes. A final document from an earlier life stays and counts as an extra copy.
Copy == /\ phase = "idle" /\ intent = "none" /\ readable
        /\ phase' = "copying" /\ made' = "temp" /\ sameId' = TRUE
        /\ extra' = IF made = "final" THEN extra + 1 ELSE extra
        /\ UNCHANGED <<intent, other, phone, crashes, badDelete, claimedOther, readable>>

\* The name and the temporary document's identity are on disk before the provider is asked.
SaveIntent == /\ phase = "copying" /\ phase' = "intent" /\ intent' = "open"
              /\ UNCHANGED <<made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

Call == /\ phase = "intent" /\ phase' = "called"
        /\ UNCHANGED <<intent, made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

Rename == /\ phase = "called" /\ made = "temp" /\ made' = "final"
          /\ UNCHANGED <<phase, intent, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

Judge == /\ phase = "called" /\ made = "final"
         /\ phase' = "judged" /\ intent' = "proven"
         /\ UNCHANGED <<made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

\* Recording the finished copy is what lets the phone's copy go.
Save == /\ phase = "judged" /\ phase' = "saved" /\ phone' = FALSE
        /\ UNCHANGED <<intent, made, sameId, other, extra, crashes, badDelete, claimedOther, readable>>

Die == /\ phase \notin {"idle", "saved"} /\ crashes < 2
       /\ crashes' = crashes + 1 /\ phase' = "idle"
       /\ UNCHANGED <<intent, made, sameId, other, extra, phone, badDelete, claimedOther, readable>>

\* The start-up sweep removes a temporary document, before or after recovery looks.
Sweep == /\ phase = "idle" /\ made = "temp" /\ made' = "swept"
         /\ UNCHANGED <<phase, intent, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

LoseAccess == /\ readable /\ phase = "idle" /\ readable' = FALSE
              /\ UNCHANGED <<phase, intent, made, sameId, other, extra, phone, crashes, badDelete, claimedOther>>
RegainAccess == /\ ~readable /\ readable' = TRUE
                /\ UNCHANGED <<phase, intent, made, sameId, other, extra, phone, crashes, badDelete, claimedOther>>

\* A copy finds the receipt a dead process left. An unreadable folder decides nothing.
Recover ==
    /\ phase = "idle" /\ intent = "open" /\ Design # "stuck"
    /\ (readable \/ Design = "guessUnread")
    /\ (Design = "strictIdentity" => (made # "final" \/ sameId))
    /\ IF Design = "eraseName"
          THEN /\ phase' = "idle" /\ intent' = "none"
               /\ made' = IF made = "final" THEN "absent" ELSE made
               /\ badDelete' = (badDelete \/ other # "absent")
               /\ other' = "absent" /\ UNCHANGED claimedOther
          ELSE IF made = "final" /\ Design # "forget" /\ readable
          THEN /\ phase' = "judged" /\ intent' = IF sameId THEN "proven" ELSE "borrowed"
               /\ UNCHANGED <<made, other, badDelete, claimedOther>>
          ELSE IF Design = "claimByBytes" /\ other = "same"
          THEN /\ phase' = "judged" /\ intent' = "proven" /\ claimedOther' = TRUE
               /\ UNCHANGED <<made, other, badDelete>>
          ELSE /\ phase' = "idle" /\ intent' = "none" /\ UNCHANGED <<made, other, badDelete, claimedOther>>
    /\ UNCHANGED <<sameId, extra, phone, crashes, readable>>

\* A memory card gives out new inode numbers when it is mounted again, and a phone restart can renumber the drive. The
\* file is untouched, but the saved identity no longer matches it.
IdentityChanged == /\ phase = "idle" /\ made = "final" /\ sameId /\ sameId' = FALSE
                   /\ UNCHANGED <<phase, intent, made, other, extra, phone, crashes, badDelete, claimedOther, readable>>

\* The user changes the saved file before the torrent is finished with it.
Edited == /\ phase = "idle" /\ made = "final" /\ made' = "edited" /\ sameId' = FALSE
          /\ UNCHANGED <<phase, intent, other, extra, phone, crashes, badDelete, claimedOther, readable>>

\* The process died after the judged receipt was saved. The proof finds the same document. When it no longer matches, the
\* bytes still show the file is whole, so it is used without the right to delete it.
Resume == /\ phase = "idle" /\ intent \in {"proven", "borrowed"} /\ made = "final" /\ readable
          /\ (Design = "strictIdentity" => sameId)
          /\ phase' = "judged" /\ intent' = IF sameId THEN intent ELSE "borrowed"
          /\ UNCHANGED <<made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

\* Its file holds other bytes now. It stays, and the torrent's file gets a free name.
AnotherName == /\ phase = "idle" /\ intent \in {"proven", "borrowed"} /\ made = "edited" /\ readable
               /\ Design # "strictIdentity" /\ intent' = "none"
               /\ UNCHANGED <<phase, made, sameId, other, extra, phone, crashes, badDelete, claimedOther, readable>>

Next == Copy \/ SaveIntent \/ Call \/ Rename \/ Judge \/ Save \/ Die \/ Sweep \/ LoseAccess \/ RegainAccess
        \/ Recover \/ IdentityChanged \/ Edited \/ Resume \/ AnotherName
Spec == Init /\ [][Next]_vars /\ WF_vars(Copy) /\ WF_vars(SaveIntent) /\ WF_vars(Call) /\ WF_vars(Rename)
        /\ WF_vars(Judge) /\ WF_vars(Save) /\ WF_vars(RegainAccess) /\ SF_vars(Recover) /\ SF_vars(Resume)
        /\ SF_vars(AnotherName)
        /\ SF_vars(Copy)

NeverLost == phone \/ made = "final"
OnlyOwnDeletes == ~badDelete
OnlyOwnClaims == ~claimedOther
\* A receipt that says Maglev may delete the file is only relied on while the identity matches.
ProofMatches == (phase = "judged" /\ intent = "proven") => sameId
OneCopy == extra = 0
Finishes == <>[](phase = "saved")
=============================================================================
