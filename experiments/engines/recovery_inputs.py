"""Bind each paired report to the archived shard set and run settings."""
import hashlib


def check_inputs(paths, suite):
    folder = paths[0].resolve().parent
    if any(p.resolve().parent != folder for p in paths):
        raise ValueError('mixed run directories')
    names = ['matrix.jsonl', 'field.jsonl'] if suite == 'expanded' else [f'speed-{i}.jsonl' for i in range(4)]
    if sorted(p.name for p in paths) != sorted(names):
        raise ValueError('expected one complete run')
    required = set(names + ['binaries.sha256', 'seed.txt' if suite == 'turnover' else 'settings.txt'])
    hashes = {}
    for line in (folder / 'inputs.sha256').read_text().splitlines():
        digest, name = line.split(maxsplit=1)
        if name in hashes or name not in required:
            raise ValueError(f'unexpected input {name}')
        hashes[name] = digest
    if hashes.keys() != required:
        raise ValueError('incomplete run manifest')
    for name, digest in hashes.items():
        with (folder / name).open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != digest:
                raise ValueError(f'changed input {name}')
    if suite != 'turnover':
        settings = (folder / 'settings.txt').read_text().splitlines()
        expected = {'expanded': (39117, 5), 'regressions': (193751, 4), 'pilot': (91573, 4)}
        seed, rounds = expected[suite]
        if f'seed={seed}' not in settings or f'rounds={rounds}' not in settings:
            raise ValueError('unexpected seed or rotation count')
    # Campaigns grouped under one output root must use the same Maglev executables.
    def binaries(path):
        pairs = [line.split(maxsplit=1) for line in path.read_text().splitlines()]
        return {name: digest for digest, name in pairs if name in ('baseline', 'maglev', 'measure')}

    local = binaries(folder / 'binaries.sha256')
    reference = binaries(folder.parent / 'binaries.sha256')
    if len(local) != 3 or local != reference:
        raise ValueError('different binaries from campaign')
