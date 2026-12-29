---------------------------- MODULE PartWindow ----------------------------
EXTENDS Naturals
VARIABLES parts, wifi, mobile, done
vars == <<parts, wifi, mobile, done>>
Init == /\ parts \in {32, 64, 128, 256, 288}
        /\ wifi = 0 /\ mobile = 0 /\ done = 0
Waiting == parts - done - wifi - mobile
(* Batch fill primary slots. Mobile takes from the other end only while
   unfinished ranges still wait. A network loss requeues mobile work. *)
Fill == /\ Waiting > 0 /\ wifi < 32
        /\ wifi' = IF wifi + Waiting > 32 THEN 32 ELSE wifi + Waiting
        /\ UNCHANGED <<parts, mobile, done>>
Boost == /\ wifi = 32 /\ mobile < 4 /\ Waiting > mobile
         /\ mobile' = mobile + 1 /\ UNCHANGED <<parts, wifi, done>>
Drop == /\ mobile > 0 /\ mobile' = 0 /\ UNCHANGED <<parts, wifi, done>>
Finish == /\ (wifi = 32 \/ Waiting = 0)
          /\ (\/ /\ wifi > 0 /\ wifi' = wifi - 1 /\ mobile' = mobile
              \/ /\ mobile > 0 /\ mobile' = mobile - 1 /\ wifi' = wifi)
          /\ done' = done + 1 /\ UNCHANGED parts
Next == Fill \/ Boost \/ Drop \/ Finish \/ (done = parts /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Bounded == /\ wifi \in 0..32 /\ mobile \in 0..4
           /\ done \in 0..parts /\ done + wifi + mobile <= parts
           /\ (done = parts => wifi + mobile = 0)
=============================================================================
