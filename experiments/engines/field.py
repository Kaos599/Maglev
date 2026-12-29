"""HTTP workloads for the optional field comparison."""

from memory_suite import NEW_CASES

FIELD_CASES = {
    **NEW_CASES,
    'delayed-limit': dict(size=24, rate=3, delay=.18, caps=[(0, 2)]),
    'edge-redirect': dict(size=16, rate=3, delay=.08, redirect=True, redirect_delay=.08),
}
