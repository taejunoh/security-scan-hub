import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../codec-probe.py', import.meta.url));
const python = (...args) => spawnSync(process.platform === 'win32' ? 'python' : 'python3', args, { encoding: 'utf8' });

test('decoder probe fails closed without a trusted library', () => {
  for (const args of [[], [script], [script + '.dll']]) {
    const run = python(script, ...args);
    assert.equal(run.status, 1, run.stderr);
    assert.equal(JSON.parse(run.stdout).passed, false);
  }
});

test('decoder probe requires PCM and rejects either H.264 or AAC', () => {
  const run = python('-c', `
import runpy, sys
from unittest.mock import patch
from pathlib import Path
probe = runpy.run_path(sys.argv[1])['probe']
from tempfile import TemporaryDirectory
with TemporaryDirectory() as folder, patch('ctypes.CDLL') as load:
    library = Path(folder) / 'lib.dylib'
    library.touch()
    lookup = load.return_value.avcodec_find_decoder
    for flags in range(8):
        lookup.side_effect = lambda n: flags & {27: 1, 86018: 2, 65536: 4}[n]
        assert probe(library)['passed'] == (flags == 4)
`, script);
  assert.equal(run.status, 0, run.stderr);
});
