import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkNoBundledCompiler } from '../smoke.mjs';

test('Windows smoke rejects renamed-case and nested D3DCompiler copies without excluding DXC', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sec-hub-graphics-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, 'resources'));
  await writeFile(path.join(dir, 'dxcompiler.dll'), '');
  await checkNoBundledCompiler(dir);
  for (const relative of ['d3dcompiler_47.dll', 'resources/D3DCompiler_43.DLL']) {
    const file = path.join(dir, relative);
    await writeFile(file, '');
    await assert.rejects(checkNoBundledCompiler(dir), /App-local D3DCompiler/);
    await rm(file);
  }
});
