------------------------ MODULE FreshBody ------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES input, stage, bytes, response
vars == <<input, stage, bytes, response>>
\* Bytes of <html visible after a complete leading comment, before its delimiter.
DirectCuts == {"direct1","direct2","direct3","direct4","direct5"}
MediaCuts == {"media1","media2","media3","media4","media5"}
DoctypePages == {"directDoubleSpace","mediaNewline","directDoctypeCut","mediaDoctypeCut"}
Init == /\ input \in DirectCuts \cup MediaCuts \cup DoctypePages \cup {"blank","paddedBinary","binary","xml","htmlFile","page","ambiguous","paddedPage","htmlMime","hlsPage","dashComment","distinctRoot","otherDoctype"}
        /\ stage = "inspect" /\ bytes = 0 /\ response \in {200,206}
Inspect == /\ stage = "inspect"
           /\ stage' = IF (input = "paddedPage" /\ Design # "blank") \/ input \in {"page","htmlMime"} \/
                          (input = "hlsPage" /\ Design # "segment") \/
                          (input = "dashComment" /\ Design # "track") \/
                          (input \in DoctypePages /\ Design # "literalSpace") \/
                          (input \in DirectCuts /\ Design # "directGap") \/
                          (input \in MediaCuts /\ Design # "mediaGap") \/
                          (input = "distinctRoot" /\ Design = "allRoots") \/
                          (input = "ambiguous" /\ Design # "trust")
                       THEN "refused" ELSE "write"
           /\ UNCHANGED <<input,bytes,response>>
Write == /\ stage = "write" /\ stage' = "done" /\ bytes' = 1
         /\ UNCHANGED <<input,response>>
Stop == /\ stage = "inspect" /\ stage' = "cancelled"
        /\ UNCHANGED <<input,bytes,response>>
Terminal == stage \in {"done","refused","cancelled"}
Next == Inspect \/ Write \/ Stop \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoPageBytes == input \in DirectCuts \cup MediaCuts \cup DoctypePages \cup {"page","ambiguous","paddedPage","htmlMime","hlsPage","dashComment"} => bytes = 0
FilesAllowed == input \in {"otherDoctype","distinctRoot","blank","paddedBinary","binary","xml","htmlFile"} => stage # "refused"
Settles == <>Terminal
==================================================================
