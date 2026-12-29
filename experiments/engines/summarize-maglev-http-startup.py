#!/usr/bin/env python3
"""Validate and summarize startup profiler JSONL."""
import csv
import itertools
import json
import statistics
import sys

cases = ('per-flow', 'distance', 'short', 'redirect')
engines = ('v1', 'manual16', 'aria')
with open(sys.argv[1]) as source:
    rows = [json.loads(line) for line in source]
rounds = sorted({r['round'] for r in rows})
assert len(rows) == len(rounds) * len(cases) * len(engines)
assert {(r['round'], r['case'], r['engine']) for r in rows} == set(itertools.product(rounds, cases, engines))
for row in rows:
    assert row['ok'] and row['exit'] == 0 and not row['timeout']
    assert len(row['requests_timing']) == row['requests']
    assert sum(r['body_bytes'] for r in row['requests_timing']) == row['sent']
    for r in row['requests_timing']:
        if r['body_bytes']:
            assert r['request_ms'] <= r['headers_ms'] <= r['first_body_ms'] <= r['last_body_ms'] <= r['end_ms']

out = csv.writer(sys.stdout, lineterminator='\n')
out.writerow(('case', 'engine', 'median_seconds', 'median_requests', 'median_peak_bodies',
              'first_request_ms', 'first_body_ms', 'last_body_first_byte_ms', 'last_body_last_byte_ms',
              'fifth_payload_request_ms', 'ninth_payload_request_ms', 'sixteenth_payload_request_ms'))
for case, engine in itertools.product(cases, engines):
    trials = [r for r in rows if r['case'] == case and r['engine'] == engine]
    requests = [r['requests_timing'] for r in trials]
    bodies = [[r for r in group if r['body_bytes'] >= 1024] for group in requests]
    def med(values):
        values = list(values)
        return round(statistics.median(values), 3) if values else ''
    out.writerow((case, engine, *(med(r[key] for r in trials) for key in ('seconds', 'requests', 'peak')),
                  med(group[0]['request_ms'] for group in requests),
                  med(min(b['first_body_ms'] for b in group) for group in bodies),
                  med(max(b['first_body_ms'] for b in group) for group in bodies),
                  med(max(b['last_body_ms'] for b in group) for group in bodies),
                  *(med(group[i-1]['request_ms'] for group in bodies if len(group) >= i) for i in (5, 9, 16))))
