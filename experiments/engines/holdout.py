"""Unscored post-audit transfer profiles. Sizes and rates use MiB, delays seconds."""
PROFILES = {
    'metro': dict(size=13.375, shared=9, delay=.052),
    'flat-hop': dict(size=5.625, flat=True, redirect=True, redirect_delay=.084, rate=9, delay=.121),
    'permit': dict(size=9.375, rate=6, delay=.032, caps=[(0, 1)]),
    'variable': dict(size=27.75, rate=3.5, delay=.054, caps=[(0, 3), (1.1, 6), (1.9, 2)]),
    'weak-peer': dict(size=19.875, rate=5.5, delay=.042, slow=.73),
    'radio': dict(size=12.375, shared=5.6, delay=.173, drop=True),
    'short-quota': dict(size=6.875, rate=4.3, delay=.051),
    'wide': dict(size=43.25, rate=5.75, delay=.023),
    'no-tag': dict(size=8.375, rate=7, anonymous=True, delay=.095),
    'distant-hop': dict(size=14.125, rate=4.1, redirect=True, redirect_delay=.107, delay=.097),
    'fast-disk': dict(size=86.375, shared=67, delay=.017),
    'reopening': dict(size=18.625, rate=3.6, delay=.06, caps=[(0, 2), (1.41, 5)]),
}
