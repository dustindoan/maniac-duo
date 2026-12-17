// Bundle the browser client into dist/web, with the program our own voices run on beside it.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { RUNTIME_DIR, RUNTIME_VERSION } from '../src/voices/files';

mkdirSync('dist/web', { recursive: true });
const res = await Bun.build({ entrypoints: ['src/web/main.ts'], outdir: 'dist/web', target: 'browser', minify: true, sourcemap: 'linked' });
if (!res.success) {
  for (const l of res.logs) console.error(l);
  process.exit(1);
}
cpSync('src/web/index.html', 'dist/web/index.html');

// phonon-tts, as installed (bun.lock pins its checksum), for the players who want our voices: the
// files its page side and worker load, and its licences. Not its threaded build, which needs
// headers this site doesn't send, so it's never tried, nor its type declarations.
const pkg = 'node_modules/phonon-tts';
const { version, files } = JSON.parse(readFileSync(`${pkg}/package.json`, 'utf8')) as { version: string; files: string[] };
if (version !== RUNTIME_VERSION) throw new Error(`phonon-tts ${version} is installed, but src/voices/files.ts expects ${RUNTIME_VERSION}`);
rmSync('dist/web/voices', { recursive: true, force: true });
const runtime = `dist/web/${RUNTIME_DIR}`;
for (const f of files) if (!f.startsWith('wasm-threads') && !f.endsWith('.d.ts')) cpSync(`${pkg}/${f}`, `${runtime}${f}`, { recursive: true });

console.log('built dist/web:', res.outputs.map((o) => o.path.split('/').pop()).join(', '), `and ${RUNTIME_DIR}`);
