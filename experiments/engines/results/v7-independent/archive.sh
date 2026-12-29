#!/bin/bash
set -eu
a=source/experiments/engines/results/v7
python3 analyse.py archive-main 5 baseline,maglev,aria,mister,fluxdown "$a/suite/matrix.jsonl" "$a/suite/field.jsonl"
for x in unseen regressions; do
    python3 analyse.py "archive-$x" 4 baseline,maglev,old8,default "$a/$x"/speed-*.jsonl
    python3 analyse.py "archive-$x-memory" 4 baseline,maglev,old8,default "$a/$x/memory.jsonl"
done
python3 analyse.py archive-turnover 4 baseline,maglev "$a/turnover"/speed-*.jsonl
