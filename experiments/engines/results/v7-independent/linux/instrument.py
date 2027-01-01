"""Request server decision tracing and compare each publication even on nonzero exits."""
from pathlib import Path

def replace(name, find, new):
    path = Path('instrumented', name)
    source = path.read_text()
    assert source.count(find) == 1
    path.write_text(source.replace(find, new))

replace('origin.py', 'cfg = CASES[case] if config is None else config',
        'cfg = dict(CASES[case] if config is None else config, decisions=True)')
replace('origin.py','t=round(elapsed, 6), offset=a, active_before=len(active), cap=cap,',
        't=round(elapsed, 6), offset=a, end=b, active_before=len(active), cap=cap,')
replace('run.py',"""        ok = not result['timeout'] and result['exit'] == 0 and dest.is_file() and dest.read_bytes() == data""",
        """        result['publication'] = ('missing' if not dest.is_file() else 'exact' if dest.read_bytes() == data else 'mismatch')
        ok = not result['timeout'] and result['exit'] == 0 and result['publication'] == 'exact'""")
replace('memory_suite.py',"""        ok = not timed_out and all(p.returncode == 0 for p in children) and all(p.is_file() and p.read_bytes() == data for p in outputs)""",
        """        publications = ['missing' if not p.is_file() else 'exact' if p.read_bytes() == data else 'mismatch' for p in outputs]
        ok = not timed_out and all(p.returncode == 0 for p in children) and all(x == 'exact' for x in publications)""")
replace('memory_suite.py',"'ok': ok, 'exit':", "'ok': ok, 'publications': publications, 'exit':")
