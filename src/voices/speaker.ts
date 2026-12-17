// Says a line as a character, with our own voices. The Phonon speech model runs in a worker in
// this page (phonon-tts), its sound is resampled to the character's pitch, goes through their
// effect, and plays as it arrives. The only file that knows phonon-tts. Presentation only: it
// never touches the game.

import type { ModelSpec, PhononTTS, SpeechStream } from 'phonon-tts';
import type { Effect, Part } from './cast';
import { MODEL_FILES, RUNTIME_BYTES, RUNTIME_DIR, VOICE_FILES } from './files';

type Runtime = typeof import('phonon-tts');

/** The program, from this site: it isn't in the game's bundle, so only players who want our voices fetch it. */
const runtime = (): Promise<Runtime> => import(new URL(`${RUNTIME_DIR}index.js`, document.baseURI).href);

/** Where the model and voices are: Hugging Face, pinned (src/voices/files.ts). */
const model = (): ModelSpec => ({
  weights: { q8: MODEL_FILES.weights.url },
  tokenizer: MODEL_FILES.tokenizer.url,
  config: MODEL_FILES.config.url,
  voices: Object.fromEntries(Object.entries(VOICE_FILES).map(([name, f]) => [name, f.url])),
});

/** How far ahead of the speakers a line's sound is queued, in seconds. */
const LEAD = 0.03;
/** Long enough to time how fast speech is made, and none of it the game's. */
const SPEED_TEST = 'Everybody stay together, and nobody touch anything in the kitchen.';

export interface LoadProgress {
  /** Bytes so far, from the network or the browser's cache: the program's, then the model's and voices'. */
  loaded: number;
  /** Whether any of it is coming from the network: a first download, not just a read of the cache. */
  downloading: boolean;
}

interface Line {
  stream: SpeechStream;
  sources: AudioBufferSourceNode[];
}

export class Speaker {
  private now: Line | null = null;
  /** Each output's chains, by effect and gain: made once, then kept. */
  private chains = new WeakMap<AudioNode, Map<string, AudioNode>>();
  /** Resolves when nothing is being said. */
  private quiet = Promise.resolve();

  private constructor(private tts: PhononTTS) {}

  /**
   * Fetch the program, the model and every voice (or read them from the browser's cache, where
   * they're kept once fetched), and start the model in its worker. One thread: more need
   * headers this site doesn't send.
   */
  static async load(onProgress?: (p: LoadProgress) => void): Promise<Speaker> {
    const { PhononTTS } = await runtime();
    const loaded = new Map<string, number>();
    let downloading = false;
    const tts = await PhononTTS.load({
      lang: 'en',
      model: model(),
      voices: Object.keys(VOICE_FILES),
      threads: 1,
      onProgress: (p) => {
        loaded.set(p.file, p.loaded);
        downloading ||= !p.cached;
        onProgress?.({ loaded: [...loaded.values()].reduce((a, b) => a + b, RUNTIME_BYTES), downloading });
      },
    });
    return new Speaker(tts);
  }

  /**
   * How many times faster than it plays this device makes speech, in `voice`. The first line of
   * all waits for the browser to finish compiling, so a short one goes first, unmeasured.
   */
  async speed(voice: string): Promise<number> {
    await this.tts.synth('Ready.', { voice });
    const t0 = performance.now();
    const pcm = await this.tts.synth(SPEED_TEST, { voice });
    return pcm.length / this.tts.sampleRate / ((performance.now() - t0) / 1000);
  }

  /** Say something to nobody in each voice, between lines: a voice's first line takes longest. */
  async warm(voices: string[]) {
    for (const voice of voices) {
      await this.quiet;
      await this.tts.synth('Hm.', { voice });
    }
  }

  /**
   * Say `text` as `part`, into `out`, as it is made; whatever was being said stops. Resolves
   * once the line has been heard or stopped, at once if there's no sound yet (browsers allow it
   * only after the page is used); rejects if the voices broke.
   */
  async say(text: string, part: Part, out: AudioNode | null): Promise<void> {
    this.stop();
    const ctx = out?.context;
    if (!out || !ctx || ctx.state !== 'running') return;
    const rate = ctx.sampleRate;
    const into = this.chain(out, part);
    const shape = new Resampler((part.rate * this.tts.sampleRate) / rate);
    const line: Line = { stream: this.tts.stream(text, { voice: part.voice }), sources: [] };
    this.now = line;
    let ended = () => {};
    this.quiet = new Promise((done) => (ended = done));
    try {
      /** When the next piece starts, in samples on the audio clock. */
      let at = 0;
      for await (const pcm of line.stream) {
        if (this.now !== line) return;
        const x = shape.push(pcm);
        if (!x.length) continue;
        const buf = ctx.createBuffer(1, x.length, rate);
        buf.copyToChannel(x, 0);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(into);
        // A moment ahead at first, and again if sound ever arrives late.
        if (at < ctx.currentTime * rate) at = Math.ceil((ctx.currentTime + LEAD) * rate);
        src.start(at / rate);
        at += x.length;
        line.sources.push(src);
      }
      const last = line.sources.at(-1);
      if (last && this.now === line) {
        await new Promise<void>((done) => {
          last.onended = () => done();
          setTimeout(done, (at / rate - ctx.currentTime) * 1000 + 500);
        });
      }
    } catch (e) {
      if (this.now === line) throw e;
    } finally {
      if (this.now === line) this.now = null;
      ended();
    }
  }

  /** Stop the line being said, now. */
  stop() {
    const line = this.now;
    this.now = null;
    if (!line) return;
    line.stream.cancel();
    for (const s of line.sources) s.stop();
  }

  dispose() {
    this.stop();
    this.tts.dispose();
  }

  private chain(out: AudioNode, part: Part): AudioNode {
    let mine = this.chains.get(out);
    if (!mine) this.chains.set(out, (mine = new Map()));
    const key = `${part.effect ?? ''} ${part.gain ?? 0}`;
    let input = mine.get(key);
    if (!input) {
      const level = out.context.createGain();
      level.gain.value = 10 ** ((part.gain ?? 0) / 20);
      level.connect(out);
      input = effect(out.context, part.effect, level);
      mine.set(key, input);
    }
    return input;
  }
}

/** Delete our voices' files from this browser. */
export async function forget(): Promise<void> {
  await (await runtime()).clearCache();
}

/**
 * Changes pitch and speed together, and the sample rate: reads the input `step` samples on for
 * each sample out, by cubic interpolation, chunk by chunk without clicks at the joins.
 */
export class Resampler {
  private pos = 1;
  private tail = new Float32Array(1);

  constructor(private step: number) {}

  push(chunk: Float32Array): Float32Array<ArrayBuffer> {
    const x = new Float32Array(this.tail.length + chunk.length);
    x.set(this.tail);
    x.set(chunk, this.tail.length);
    const out = new Float32Array(Math.max(0, Math.ceil((x.length - 2 - this.pos) / this.step)));
    let p = this.pos;
    for (let i = 0; i < out.length; i++, p += this.step) {
      const k = Math.floor(p);
      const f = p - k;
      const [a, b, c, d] = [x[k - 1], x[k], x[k + 1], x[k + 2]];
      out[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
    // Keep what the next chunk's first samples need.
    const keep = Math.max(0, Math.floor(p) - 1);
    this.tail = x.slice(keep);
    this.pos = p - keep;
    return out;
  }
}

/** Sways `param` by `depth` at `hz`. */
function lfo(ctx: BaseAudioContext, hz: number, depth: number, param: AudioParam) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = hz;
  g.gain.value = depth;
  o.connect(g).connect(param);
  o.start();
}

const EFFECTS: Record<Effect, (ctx: BaseAudioContext, input: AudioNode, out: AudioNode) => void> = {
  /** Something with no bones: the pitch sways (a delay that keeps changing). */
  wobble(ctx, input, out) {
    const d = ctx.createDelay(0.1);
    d.delayTime.value = 0.012;
    lfo(ctx, 5.5, 0.0016, d.delayTime);
    lfo(ctx, 1.3, 0.004, d.delayTime);
    input.connect(d).connect(out);
  },
  /** Something hungry: buzzed at 32 Hz under the clean voice, with the top taken off. */
  growl(ctx, input, out) {
    const ring = ctx.createGain();
    const more = ctx.createGain();
    const clean = ctx.createGain();
    const low = ctx.createBiquadFilter();
    ring.gain.value = 0;
    lfo(ctx, 32, 1, ring.gain);
    more.gain.value = 0.9;
    clean.gain.value = 0.7;
    low.type = 'lowpass';
    low.frequency.value = 3200;
    input.connect(ring).connect(more).connect(low);
    input.connect(clean).connect(low);
    low.connect(out);
  },
  /** Inside a box: dull, with a short stone echo. */
  tomb(ctx, input, out) {
    const low = ctx.createBiquadFilter();
    const d = ctx.createDelay(0.5);
    const back = ctx.createGain();
    const wet = ctx.createGain();
    low.type = 'lowpass';
    low.frequency.value = 2400;
    d.delayTime.value = 0.085;
    back.gain.value = 0.45;
    wet.gain.value = 0.5;
    input.connect(low).connect(out);
    low.connect(d).connect(back).connect(d);
    d.connect(wet).connect(out);
  },
};

/** Where a voice goes in to come out at `out` with `kind`'s effect, or as it is. */
function effect(ctx: BaseAudioContext, kind: Effect | undefined, out: AudioNode): AudioNode {
  const input = ctx.createGain();
  if (kind) EFFECTS[kind](ctx, input, out);
  else input.connect(out);
  return input;
}
