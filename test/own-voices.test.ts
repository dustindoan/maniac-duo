// Our own voices (src/voices/), without a browser: what's pinned, the text they're given, the
// resampling that pitches them, and how the game's lines go to them or to the browser's voices.
// Every line here is made up for the test; none is the game's.
import { describe, expect, spyOn, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import { problem } from '../tools/check-voices';
import { ANYONE, CAST, CAST_VOICES, partFor } from '../src/voices/cast';
import { DOWNLOAD_BYTES, MODEL_FILES, RUNTIME_BYTES, RUNTIME_DIR, RUNTIME_VERSION, VOICE_FILES } from '../src/voices/files';
import { sayable } from '../src/voices/sayable';
import { Resampler } from '../src/voices/speaker';
import { type OwnVoices, type SpokenLine, Voices } from '../src/web/voices';

describe('pinned files', () => {
  test('every voice the cast uses is pinned, and only those', () => {
    expect([...CAST_VOICES].sort()).toEqual(Object.keys(VOICE_FILES).sort());
    expect(CAST_VOICES).toHaveLength(16);
    expect(partFor(5)).toBe(CAST[5]);
    expect(partFor(200)).toBe(ANYONE);
  });

  test('each file is on Hugging Face at a fixed commit, with its size and checksum', () => {
    for (const f of [...Object.values(MODEL_FILES), ...Object.values(VOICE_FILES)]) {
      expect(f.url).toMatch(/^https:\/\/huggingface\.co\/gradium\/phonon-[\w-]+\/resolve\/[0-9a-f]{40}\/[\w./-]+$/);
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(f.bytes).toBeGreaterThan(0);
    }
    expect(new Set(Object.values(VOICE_FILES).map((f) => f.url)).size).toBe(16);
  });

  test('the program is the version installed, and its size is what a browser loads of it', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.devDependencies['phonon-tts']).toBe(RUNTIME_VERSION);
    expect(readFileSync('bun.lock', 'utf8')).toContain(`"phonon-tts": ["phonon-tts@${RUNTIME_VERSION}"`);
    expect(RUNTIME_DIR).toBe(`voices/phonon-tts-${RUNTIME_VERSION}/`);
    const dir = 'node_modules/phonon-tts/';
    const { files } = JSON.parse(readFileSync(`${dir}package.json`, 'utf8')) as { files: string[] };
    const js = files.filter((f) => f.endsWith('.js') && !f.startsWith('wasm-threads'));
    const size = (f: string) => statSync(`${dir}${f}`).size;
    expect(js.reduce((n, f) => n + size(f), size('wasm/phonon_tts_bg.wasm'))).toBe(RUNTIME_BYTES);
    expect(Math.round(DOWNLOAD_BYTES / 1e6)).toBe(75);
  });

  test('a file differing from its pin is caught', async () => {
    const file = { url: 'https://example.invalid/f', bytes: 3, sha256: new Bun.CryptoHasher('sha256').update('abc').digest('hex') };
    const serving = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    expect(await problem(file, serving('abc'))).toBeNull();
    expect(await problem(file, serving('abd'))).toStartWith('sha256 ');
    expect(await problem(file, serving('abcd'))).toBe('4 bytes, pinned 3');
    expect(await problem(file, serving('', 404))).toBe('HTTP 404');
  });
});

describe('sayable', () => {
  test('words the model misreads, spelled the way it says them right', () => {
    expect(sayable("OK, I'll meet you by the gate^")).toBe("Okay, I'll meet you by the gate...");
    expect(sayable("c'mon, the bus is leaving")).toBe('Come on, the bus is leaving');
    expect(sayable('Dial 0451 for the lab')).toBe('Dial 0 4 5 1 for the lab');
  });

  test('shouting in capitals becomes ordinary words; initials and I stay', () => {
    expect(sayable("WHO TOOK MY\nSANDWICH?!")).toBe('Who took my sandwich?');
    expect(sayable("I'M SO HUNGRY")).toBe("I'm so hungry");
    expect(sayable('Is the game on TV yet?')).toBe('Is the game on TV yet?');
  });

  test('noises sound like noises', () => {
    expect(sayable('Aaarrgh!!!')).toBe('Argh!');
    expect(sayable('Zzzz...')).toBe('Zuh, zuh...');
  });
});

describe('resampler', () => {
  const tone = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 7));
  const pieces = (x: Float32Array, n: number) => Array.from({ length: Math.ceil(x.length / n) }, (_, i) => x.subarray(i * n, (i + 1) * n));
  const run = (step: number, chunks: Float32Array[]) => {
    const r = new Resampler(step);
    return chunks.flatMap((c) => [...r.push(c)]);
  };

  test('at step 1 the sound is unchanged', () => {
    const out = run(1, [tone]);
    expect(out.length).toBeGreaterThan(tone.length - 3);
    out.forEach((v, i) => expect(v).toBeCloseTo(tone[i], 6));
  });

  test('chunk by chunk is the same as all at once: no clicks at the joins', () => {
    for (const step of [0.5, 24000 / 44100, 1.08 * (24000 / 48000)]) {
      const whole = run(step, [tone]);
      const chunked = run(step, pieces(tone, 1920));
      expect(chunked.length).toBe(whole.length);
      chunked.forEach((v, i) => expect(v).toBeCloseTo(whole[i], 5));
      expect(whole.length / tone.length).toBeCloseTo(1 / step, 2);
    }
  });
});

describe('the game speaking in our own voices', () => {
  // The browser's speech, as in test/voices.test.ts.
  class Utterance {
    voice = null;
    lang = '';
    pitch = 1;
    rate = 1;
    volume = 1;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }
  (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = Utterance;
  const browser = () => {
    const said: Utterance[] = [];
    const synth = {
      speaking: false,
      pending: false,
      getVoices: () => [{ name: 'Fred', lang: 'en-US' }],
      speak(u: Utterance) {
        said.push(u);
        this.speaking = true;
      },
      cancel() {},
    };
    return { said, synth: synth as unknown as SpeechSynthesis, end: () => ((synth.speaking = false), said.at(-1)!.onend!()) };
  };

  /** Our voices, saying a line until told it's over. */
  class Ours implements OwnVoices {
    said: string[] = [];
    whose: string[] = [];
    stops = 0;
    private over: { ok: () => void; broke: (e: Error) => void }[] = [];
    say(text: string, part: { who: string }) {
      this.said.push(text);
      this.whose.push(part.who);
      return new Promise<void>((ok, broke) => this.over.push({ ok, broke }));
    }
    stop() {
      this.stops++;
    }
    async end() {
      this.over.shift()!.ok();
      await Bun.sleep(0);
    }
    async breakDown() {
      this.over.shift()!.broke(new Error('the worker died'));
      await Bun.sleep(0);
    }
  }
  const line = (actor: number, text: string): SpokenLine => ({ actor, name: '', text });

  test('the browser speaks until ours are ready; then ours, as each character, with the same rule', async () => {
    const b = browser();
    const ours = new Ours();
    const v = new Voices(() => false, b.synth);
    v.hear([line(3, 'Wait for me.')]);
    v.use(ours);
    v.hear([line(5, "OK, I'm coming!")]); // waits for the browser's line
    expect(b.said.map((u) => u.text)).toEqual(['Wait for me.']);
    expect(ours.said).toEqual([]);
    b.end();
    expect(ours.said).toEqual(["Okay, I'm coming!"]);
    expect(ours.whose).toEqual(['Bernard']);
    v.hear([line(23, 'First.')]); // waits
    v.hear([line(42, 'Second.')]); // replaces the waiting line
    await ours.end();
    expect(ours.said).toEqual(["Okay, I'm coming!", 'Second.']);
    expect(ours.whose.at(-1)).toBe(ANYONE.who);
    expect(b.said).toHaveLength(1);
  });

  test('if ours break, the browser speaks from then on', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const b = browser();
    const ours = new Ours();
    const v = new Voices(() => false, b.synth);
    v.use(ours);
    v.hear([line(4, 'One.')]);
    v.hear([line(4, 'Two.')]);
    await ours.breakDown();
    expect(b.said.map((u) => u.text)).toEqual(['Two.']);
    b.end();
    v.hear([line(4, 'Three.')]);
    expect(b.said.map((u) => u.text)).toEqual(['Two.', 'Three.']);
    expect(ours.said).toEqual(['One.']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('silenced or muted, ours stop and say nothing more', async () => {
    let muted = false;
    const ours = new Ours();
    const v = new Voices(() => muted, undefined);
    v.use(ours);
    v.hear([line(6, 'Hello.')]);
    v.hear([line(6, 'Anyone?')]);
    v.silence();
    expect(ours.stops).toBe(1);
    await ours.end();
    expect(ours.said).toEqual(['Hello.']);
    muted = true;
    v.hear([line(6, 'Quiet now.')]);
    expect(ours.said).toEqual(['Hello.']);
  });
});
