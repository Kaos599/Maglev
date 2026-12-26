---- MODULE ConfigDispatch ----
EXTENDS Naturals
CONSTANT Design
VARIABLES source, phase, global, caps, tickCaps
vars == <<source, phase, global, caps, tickCaps>>

UserCaps == <<512, 256>>
Cap(user, window) == IF window = 0 \/ user <= window THEN user ELSE window
Effective == <<Cap(UserCaps[1], caps[1]), Cap(UserCaps[2], caps[2])>>

Init ==
    /\ source \in {"expo", "warm-init"}
    /\ caps \in {<<0, 0>>, <<128, 0>>, <<0, 64>>, <<128, 64>>}
    /\ phase = "request"
    /\ global = <<0, 0>> /\ tickCaps = <<0, 0>>

Dispatch ==
    /\ phase = "request" /\ phase' = "ticked"
    /\ IF Design = "raw" /\ source = "expo"
       THEN /\ tickCaps' = UserCaps /\ UNCHANGED global
       ELSE /\ global' = UserCaps /\ tickCaps' = Effective
    /\ UNCHANGED <<source, caps>>

Spec == Init /\ [][Dispatch]_vars
EffectiveBeforeTick == phase = "ticked" => tickCaps = Effective
UserCapsRemembered == phase = "ticked" => global = UserCaps
====
