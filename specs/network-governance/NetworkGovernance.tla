---- MODULE NetworkGovernance ----
EXTENDS Naturals
CONSTANT Design
VARIABLES link, holds, step, prefs
vars == <<link, holds, step, prefs>>

\* A monitored default can have any combination of these capabilities.
Links == {{"unknown"}, {"lost"}} \cup SUBSET {"vpn", "portal", "metered"}
Preferences == SUBSET {"wifiOnly", "vpnOnly", "noSeed"}
Has(n, cap) == cap \in n
Rules(n, p) ==
    (IF n = {"lost"} \/ (Design = "validation" /\ n = {}) THEN {"offline"} ELSE {})
    \cup (IF Has(n, "portal") THEN {"portal"} ELSE {})
    \cup (IF "wifiOnly" \in p /\ (n = {"lost"} \/ Has(n, "metered")) THEN {"wifi"} ELSE {})
    \cup (IF "vpnOnly" \in p /\ ~Has(n, "vpn") THEN {"vpn"} ELSE {})
    \cup (IF "noSeed" \in p /\ Has(n, "metered") THEN {"seed"} ELSE {})
Target == Rules(link, prefs)
Legacy == Design \in {"legacy", "vpnGap", "portalGap"}
Order == IF Legacy THEN <<"seed","wifi","portal","vpn","offline">>
         ELSE <<"vpn","portal","offline","wifi","seed">>
End == IF Legacy THEN 5 ELSE 10
Init == /\ prefs \in Preferences /\ link \in Links
        /\ (Design = "validation" => link = {"lost"})
        /\ (Design = "vpnGap" => link = {"vpn","metered"} /\ prefs = {"wifiOnly","vpnOnly","noSeed"})
        /\ (Design = "portalGap" => link = {"vpn","portal"} /\ prefs = {})
        /\ holds = Rules(link, prefs) /\ step = 0
Observe == /\ step = 0 /\ link' \in Links /\ step' = 1
           /\ (Design = "vpnGap" => link' = {})
           /\ (Design = "portalGap" => link' = {"lost"})
           /\ prefs' \in Preferences
           /\ (Design # "ordered" => prefs' = prefs)
           /\ UNCHANGED holds
\* Every changed hold may run a Rust tick before the next send. Repeated
\* sends and skipped unchanged tags leave the effective set unchanged.
Tick == /\ step > 0
        /\ LET tag == Order[((step-1) % 5)+1]
               block == tag \in Target
               send == Legacy \/ (block = (step <= 5))
           IN holds' = IF ~send THEN holds ELSE IF block THEN holds \cup {tag} ELSE holds \ {tag}
        /\ step' = IF step = End THEN 0 ELSE step+1
        /\ UNCHANGED <<link, prefs>>
Spec == Init /\ [][Observe \/ Tick]_vars /\ WF_vars(Tick)

AllBeforeRelease == [][holds \ holds' # {} => Target \subseteq holds]_vars
\* Neither seeding policy nor an empty hold set can pause an ordinary link.
NoLinkGap == [][(holds \ {"seed"} # {} /\ Target \ {"seed"} # {}) => holds' \ {"seed"} # {}]_vars
Settled == step = 0 => holds = Target
PublicWifiAllowed == step = 0 /\ link = {} /\ "vpnOnly" \notin prefs => holds = {}
OfflineOnlyOnLoss == step = 0 => (("offline" \in holds) = (link = {"lost"}))
PortalHeld == step = 0 /\ Has(link, "portal") => "portal" \in holds
PreferencesHeld == step = 0 =>
    /\ ("wifiOnly" \in prefs /\ Has(link, "metered") => "wifi" \in holds)
    /\ ("vpnOnly" \in prefs /\ ~Has(link, "vpn") => "vpn" \in holds)
    /\ ("noSeed" \in prefs /\ Has(link, "metered") => "seed" \in holds)
WifiRecovers == (link = {} /\ "vpnOnly" \notin prefs) ~> (link # {} \/ "vpnOnly" \in prefs \/ holds = {})
====
