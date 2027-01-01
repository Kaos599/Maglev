#!/bin/bash
set -eu
for code in maglev head; do
    python3 analyse.py "fresh-$code" 5 baseline,maglev,old8,default fresh/bench1/"$code"-[012].jsonl
    python3 analyse.py "fresh-$code-memory" 4 baseline,maglev,old8,default fresh/memory1/"$code"-memory.jsonl
done
python3 analyse.py native-main 5 baseline,maglev,default linux/native/suite/{matrix,field}-[0123].jsonl
for x in regressions unseen; do
    python3 analyse.py "native-$x" 4 baseline,maglev,old8,default linux/native/"$x"/speed-*.jsonl
    python3 analyse.py "native-$x-memory" 4 baseline,maglev,old8,default linux/native/"$x"/memory.jsonl
done
python3 analyse.py native-turnover 4 baseline,maglev linux/native/turnover/speed-*.jsonl
python3 analyse.py translated-main 5 baseline,maglev,aria,mister,fluxdown linux/emulated/suite/{matrix,field}-[0123].jsonl
python3 analyse.py quiet 4 baseline,maglev fresh/quiet/quiet.jsonl
for code in maglev head; do
   python3 analyse.py "isolated-$code-memory" 4 baseline,maglev,old8,default fresh/memory2/"$code"-memory.jsonl
done
python3 traffic.py > tables/traffic-summary.txt
python3 profile.py > tables/profile-summary.txt
python3 summarize_local.py > tables/lead-summary.txt
python3 safety.py > checks/adversarial-status.log
