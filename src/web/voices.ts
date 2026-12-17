// Voices: characters' lines read aloud as they appear in the rooms this screen shows, in our own
// voices once this browser has them (src/voices/), and by the browser's speech synthesis until
// then or without them. Only lines a character says (the ones with mouth animation), not
// narration. Presentation only: it reads the world and never changes it.

import type { Session } from '../engine/session';
import { type Part, partFor } from '../voices/cast';
import { sayable } from '../voices/sayable';

/** A line someone says. */
export interface SpokenLine {
  actor: number;
  name: string;
  text: string;
}

/** Characters' lines that have just appeared on screen. */
export class NewLines {
  private shown = new Set<string>();

  update(s: Session, viewers: number[]): SpokenLine[] {
    const now = new Map<string, SpokenLine>();
    for (const p of viewers) for (const l of s.dialogueFor(p)) if (l.actor < 0x80) now.set(`${l.actor}:${l.text}`, { actor: l.actor, name: s.engine.nameOf(l.actor), text: l.text });
    const fresh = [...now].filter(([k]) => !this.shown.has(k)).map(([, l]) => l);
    this.shown = new Set(now.keys());
    return fresh;
  }
}

/** Our own voices (src/voices/speaker.ts), as the lines need them. */
export interface OwnVoices {
  /** Say `text` as `part`. Resolves once it has been said or stopped; rejects if the voices broke. */
  say(text: string, part: Part): Promise<void>;
  stop(): void;
}

/** What a line sounds like read aloud: NES line breaks and the '^' ellipsis glyph made speakable. */
export function speakable(text: string): string {
  return text.replace(/\^/g, '...').replace(/\s+/g, ' ').trim();
}

interface Profile {
  female?: boolean;
  pitch: number;
  rate?: number;
}

/** How each character sounds (actor numbers from the game); anyone else gets the default. */
const PROFILES: Record<number, Profile> = {
  1: { pitch: 1.05 }, // Syd
  2: { female: true, pitch: 1.2 }, // Razor
  3: { pitch: 1 }, // Dave
  4: { pitch: 0.95 }, // Michael
  5: { pitch: 1.25 }, // Bernard
  6: { female: true, pitch: 1.3 }, // Wendy
  7: { pitch: 1 }, // Jeff
  9: { pitch: 0.8, rate: 0.95 }, // Dr Fred
  10: { female: true, pitch: 1.05 }, // Nurse Edna
  11: { pitch: 0.9 }, // Weird Ed
  12: { pitch: 0.5, rate: 0.85 }, // Dead Cousin Ted
  13: { pitch: 0.6, rate: 0.9 }, // Purple Tentacle
  14: { pitch: 0.7, rate: 0.9 }, // Green Tentacle
  19: { pitch: 0.4, rate: 0.85 }, // Plant
  23: { female: true, pitch: 1.35 }, // Sandy
};
/** Natural speed. */
const RATE = 1;
const FEMALE = /female|samantha|victoria|karen|moira|tessa|fiona|zira|susan|serena|allison|ava|kate|kathy|ellen|flo|shelley|grandma|sandy|google us english/i;
const MALE = /\bmale|alex|daniel|fred|tom|aaron|arthur|oliver|rishi|david|mark|george|eddy|reed|rocko|grandpa|ralph|junior/i;
/** macOS's novelty voices (singing, bells, robots): fun, but not for the cast. */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox/i;
const VOICES_KEY = 'maniac-duo.voices';

/**
 * Speaks characters' lines, one at a time. A line is let finish, but speech is never more than one
 * line behind the text: a line still waiting its turn when another arrives is dropped. The waiting
 * line is kept here, not queued in the browser: Chrome can lose an utterance's voice after
 * speechSynthesis.cancel(), so cancel is only for silencing.
 */
export class Voices {
  enabled = true;
  private lines = new NewLines();
  /**
   * The line being spoken: the browser's utterance (kept referenced, or Chrome may drop its end
   * event), or a turn of our own voices. And the next line.
   */
  private speaking: object | null = null;
  private next: SpokenLine | null = null;
  /** Our own voices, once ready. Until then, or if they break, the browser's. */
  private ours: OwnVoices | null = null;

  constructor(
    private muted: () => boolean,
    private synth = globalThis.speechSynthesis as SpeechSynthesis | undefined,
  ) {
    try {
      this.enabled = localStorage.getItem(VOICES_KEY) !== '0';
    } catch {}
  }

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) this.silence();
    try {
      localStorage.setItem(VOICES_KEY, this.enabled ? '1' : '0');
    } catch {}
  }

  silence() {
    this.next = null;
    this.speaking = null;
    this.synth?.cancel();
    this.ours?.stop();
  }

  /** Speak in our own voices from the next line on. */
  use(ours: OwnVoices) {
    this.ours = ours;
  }

  /** Call once per engine tick: says whatever characters have just started saying. */
  update(s: Session, viewers: number[]) {
    this.hear(this.lines.update(s, viewers));
  }

  /** Lines that just appeared: say the latest now, or once the current line ends. */
  hear(fresh: SpokenLine[]) {
    // An end event the browser never sent: nothing is really speaking any more.
    if (this.speaking && this.byBrowser && this.synth && !this.synth.speaking && !this.synth.pending) this.speaking = null;
    if (!fresh.length || !(this.synth || this.ours) || !this.enabled || this.muted()) return;
    const latest = fresh[fresh.length - 1];
    if (this.speaking) this.next = latest;
    else this.say(latest);
  }

  /** Whether the line being spoken is the browser's. */
  private get byBrowser() {
    return typeof SpeechSynthesisUtterance === 'function' && this.speaking instanceof SpeechSynthesisUtterance;
  }

  private say(l: SpokenLine) {
    if (this.ours) return this.sayOurs(this.ours, l);
    if (!this.synth) return;
    const u = new SpeechSynthesisUtterance(speakable(l.text));
    const p = PROFILES[l.actor] ?? { pitch: 1 };
    u.voice = this.voiceFor(l, p);
    // Chrome honours a chosen voice more reliably when the language matches it.
    if (u.voice) u.lang = u.voice.lang;
    u.pitch = p.pitch;
    u.rate = RATE * (p.rate ?? 1);
    u.volume = 1;
    u.onend = u.onerror = () => this.done(u);
    this.speaking = u;
    this.synth.speak(u);
  }

  private sayOurs(ours: OwnVoices, l: SpokenLine) {
    const turn = {};
    this.speaking = turn;
    ours.say(sayable(l.text), partFor(l.actor)).then(
      () => this.done(turn),
      (e) => {
        // Broken (the worker died, say): the browser's voices from now on.
        console.warn('voices: ours stopped working, so the browser speaks:', e);
        if (this.ours === ours) this.ours = null;
        this.done(turn);
      },
    );
  }

  /** A line has been said: say the one waiting, if any. */
  private done(turn: object) {
    if (this.speaking !== turn) return;
    this.speaking = null;
    const n = this.next;
    this.next = null;
    if (n && this.enabled && !this.muted()) this.say(n);
  }

  /**
   * An English voice: one named like the character if there is one (Dr Fred, Sandy), else one of
   * the right kind, a different one per character where there are several.
   */
  private voiceFor(l: SpokenLine, p: Profile): SpeechSynthesisVoice | null {
    const english = this.synth!.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en') && !NOVELTY.test(v.name));
    const own = l.name.split(' ').pop()!.toLowerCase();
    const named = english.find((v) => v.name.toLowerCase().split(' ')[0] === own);
    if (named) return named;
    const kind = english.filter((v) => (p.female ? FEMALE : MALE).test(v.name));
    const pool = kind.length ? kind : english;
    return pool.length ? pool[l.actor % pool.length] : null;
  }
}
