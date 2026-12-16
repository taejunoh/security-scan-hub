import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const execute = promisify(execFile);

export function checkImports(headers) {
  const imports = [...headers.matchAll(/DLL Name:\s*([^\s]+)/gi)].map(m => m[1].toLowerCase()).sort();
  if (!imports.includes('advapi32.dll') || !imports.includes('kernel32.dll') ||
      !imports.some(name => name.startsWith('api-ms-win-crt-') || name === 'ucrtbase.dll') ||
      imports.some(name => !/^(advapi32|kernel32|ucrtbase|api-ms-win-crt-[a-z0-9-]+)\.dll$/.test(name))) {
    throw Error('Unexpected helper imports: ' + imports.join(', '));
  }
  return imports;
}

export function checkLinkMap(link) {
  // LLD's COFF map lists archive members such as lib64_libmingw32_a-xthdloc.o.
  if (!/libmingw32_a-[^\s]+\.o:/i.test(link) || !/crt2u\.o:/i.test(link) ||
      /\b(?:libcmt|libvcruntime|libucrt)\.lib/i.test(link)) throw Error('Unexpected CRT link map');
}

export async function buildHelper(source, output, map) {
  const compiler = 'x86_64-w64-mingw32-clang.exe';
  const { stdout: version } = await execute(compiler, ['--version']);
  await execute(compiler, ['-std=c17', '-municode', '-D_UNICODE', '-O2', '-Wall', '-Wextra', '-Werror',
    '-Wl,--no-insert-timestamp', '-Xlinker', '-Map=' + map, source, '-ladvapi32', '-o', output]);
  const { stdout } = await execute('llvm-objdump.exe', ['-p', output]);
  const imports = checkImports(stdout);
  const link = await readFile(map, 'utf8');
  checkLinkMap(link);
  const evidence = { compiler: version.split(/\r?\n/)[0], imports };
  console.log(JSON.stringify(evidence));
  return evidence;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, output, map] = process.argv.slice(2);
  await buildHelper(resolve(source), resolve(output), resolve(map));
}
