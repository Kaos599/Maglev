"""Unranked HTTP checks frozen before tuning. MiB, MiB/s and seconds.

Use four rotations across both builds and both modes. Each mode runs once in
each position per case. The memory pass uses four independent origins and cold
processes at once, including a repeat of the earlier fast-disk reference.
"""

MODES = ('baseline', 'maglev', 'old8', 'default')
ROUNDS = 4
FIRST_SEED = 87361
DOWNLOADS = 4
INTERVAL = .025

# Hold size, latency and flow rate constant across the 2 x 2 recovery grid.
FLOW = dict(size=26.625, rate=4.25, delay=.037)
PROFILES = {
    'early-small': dict(**FLOW, caps=[(0, 1), (.73, 3)]),
    'early-wide': dict(**FLOW, caps=[(0, 1), (.73, 11)]),
    'late-small': dict(**FLOW, caps=[(0, 1), (2.34, 3)]),
    'late-wide': dict(**FLOW, caps=[(0, 1), (2.34, 11)]),
    'fixed-one': dict(**FLOW, caps=[(0, 1)]),
    'fixed-three': dict(**FLOW, caps=[(0, 3)]),
    'flat-rate': dict(size=22.875, shared=6.75, delay=.019, caps=[(0, 1), (.84, 12)]),
    'no-hint': dict(**FLOW, caps=[(0, 1), (.73, 11)], retry_after=None),
    # HTTP dates have one-second granularity. Emit floor(now) + 2 seconds.
    'date-hint': dict(**FLOW, caps=[(0, 1), (.73, 11)], retry_after='date'),
    'cycling': dict(size=34.875, rate=3.25, delay=.049,
                    caps=[(0, 2), (.91, 9), (1.68, 1), (2.61, 7), (3.38, 3)]),
    'slow-survivor': dict(size=19.625, rate=4.75, slow=.58, delay=.063, caps=[(0, 1), (1.24, 7)]),
    # The original limit can serve the whole file by the time it rises.
    'empty-queue': dict(size=8.125, rate=5.5, delay=.027, caps=[(0, 3), (.96, 9)]),
    'broken-hop': dict(size=15.375, rate=5.25, delay=.087, redirect=True, redirect_delay=.059, drop=True),
}
MEMORY = {
    'early-wide': PROFILES['early-wide'],
    'flat-rate': PROFILES['flat-rate'],
    'fast-disk': dict(size=86.375, shared=67, delay=.017),
}
