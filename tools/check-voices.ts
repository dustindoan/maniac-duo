// Check our voices' pinned files: download each from where players' browsers get it and compare
// its size and checksum with src/voices/files.ts. Run it whenever a pin changes; it prints each
// file, and exits 1 if any is missing or differs. About 69 MB.
//
//   bun tools/check-voices.ts
import { MODEL_FILES, type Pinned, VOICE_FILES } from '../src/voices/files';

/** What is wrong with `file` as downloaded, or null if it's as pinned. */
export async function problem(file: Pinned, get: typeof fetch = fetch): Promise<string | null> {
  const res = await get(file.url);
  if (!res.ok) return `HTTP ${res.status}`;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== file.bytes) return `${bytes.length} bytes, pinned ${file.bytes}`;
  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  if (sha256 !== file.sha256) return `sha256 ${sha256}, pinned ${file.sha256}`;
  return null;
}

if (import.meta.main) {
  let bad = 0;
  const files = [...Object.entries(MODEL_FILES), ...Object.entries(VOICE_FILES).map(([name, f]) => [`voice ${name}`, f] as const)];
  for (const [name, file] of files) {
    const p = await problem(file).catch((e: Error) => e.message);
    if (p) bad++;
    console.log(`${p ? 'WRONG' : 'ok   '} ${name}${p ? `: ${p}` : ''}`);
  }
  console.log(bad ? `${bad} of ${files.length} files differ from their pins` : `all ${files.length} files as pinned`);
  process.exit(bad ? 1 : 0);
}
