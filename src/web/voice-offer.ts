// Our own voices for this browser. Asks before the download and remembers the answer. Once the
// player has said yes, loads them, once per page: the browser keeps the files, so later pages
// read them from its cache. Then checks this device makes speech fast enough to keep up, and
// warms every voice up. Until they're ready, and without them, the browser's own voices speak.

import { CAST_VOICES } from '../voices/cast';
import { DOWNLOAD_BYTES } from '../voices/files';
import { type LoadProgress, Speaker, forget } from '../voices/speaker';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const KEY = 'maniac-duo.own-voices';
/** Speech made less than this many times faster than it plays can't keep up with the game. */
const FAST_ENOUGH = 2;
const mb = (bytes: number) => Math.round(bytes / 1e6);

/** 'yes': get them; 'no': not now; 'slow': this device made them too slowly to keep up. */
type Answer = 'yes' | 'no' | 'slow';

type Status = { kind: 'loading'; progress: LoadProgress } | { kind: 'ready' | 'slow' | 'failed' };

function answer(): Answer | null {
  try {
    const a = localStorage.getItem(KEY);
    return a === 'yes' || a === 'no' || a === 'slow' ? a : null;
  } catch {
    return null;
  }
}

function remember(a: Answer | null) {
  try {
    if (a) localStorage.setItem(KEY, a);
    else localStorage.removeItem(KEY);
  } catch {}
}

/** Whether this browser can run them, and keep them once fetched (its cache needs https). */
const canRun = () => isSecureContext && typeof WebAssembly === 'object' && typeof Worker === 'function' && 'caches' in globalThis && typeof AudioContext === 'function';

let agreed = false;
let loading: Promise<Speaker | null> | null = null;
let status: Status | null = null;
const watchers = new Set<(s: Status) => void>();

function report(s: Status) {
  status = s;
  for (const w of watchers) w(s);
}

/**
 * This page's own voices, loading: null if the player hasn't said yes. Resolves to null if they
 * failed to load, or are too slow on this device.
 */
export function ownVoices(): Promise<Speaker | null> | null {
  if (!canRun() || !(agreed || answer() === 'yes')) return null;
  loading ??= load();
  return loading;
}

async function load(): Promise<Speaker | null> {
  let speaker: Speaker | null = null;
  try {
    report({ kind: 'loading', progress: { loaded: 0, downloading: false } });
    speaker = await Speaker.load((progress) => report({ kind: 'loading', progress }));
    const speed = await speaker.speed(CAST_VOICES[0]);
    if (speed < FAST_ENOUGH) {
      console.warn(`voices: this device makes speech ${speed.toFixed(1)} times faster than it plays, too slow to keep up`);
      speaker.dispose();
      remember('slow');
      report({ kind: 'slow' });
      return null;
    }
    report({ kind: 'ready' });
    // Between lines, so the game's lines never wait for more than one of these.
    speaker.warm(CAST_VOICES.slice(1)).catch(() => {});
    return speaker;
  } catch (e) {
    console.warn("voices: couldn't load ours, so the browser's speak:", e);
    speaker?.dispose();
    report({ kind: 'failed' });
    return null;
  }
}

/**
 * Offer our voices at `where`, before `before`, if this browser hasn't answered yet; and show
 * how a download is going while one is.
 */
export function offerVoices(where: HTMLElement, before: HTMLElement | null = null) {
  if (!canRun()) return;
  const box = $('voice-offer');
  const ask = $('voices-ask');
  const say = (text: string) => ($('voices-status').textContent = text);
  where.insertBefore(box, before);
  $('voices-size').textContent = String(mb(DOWNLOAD_BYTES));
  const show = (s: Status) => {
    if (s.kind === 'loading') {
      // Read from the browser's cache: nothing to tell.
      if (!s.progress.downloading) return;
      box.hidden = false;
      ask.hidden = true;
      say(`Getting the voices: ${mb(s.progress.loaded)} of ${mb(DOWNLOAD_BYTES)} MB. You can play meanwhile; they join in when they're ready.`);
    } else if (box.hidden) return;
    else if (s.kind === 'ready') say('The voices are ready.');
    else if (s.kind === 'slow') say("This device makes the voices too slowly to keep up, so the browser's own voices will speak.");
    else say("Couldn't get the voices just now, so the browser's own voices will speak. They'll be tried again next time.");
  };
  watchers.add(show);
  if (status) show(status);
  if (answer() !== null) return;
  box.hidden = false;
  $('voices-get').onclick = () => {
    agreed = true;
    remember('yes');
    ask.hidden = true;
    say('Getting the voices…');
    ownVoices();
  };
  $('voices-not-now').onclick = () => {
    remember('no');
    box.hidden = true;
  };
}

/** The front page's link: forget the voices, or get them after all. */
export function voicesLink(button: HTMLElement) {
  const a = answer();
  if (!canRun() || a === null) return;
  button.hidden = false;
  if (a === 'yes') {
    button.textContent = 'Forget the voices';
    button.onclick = async () => {
      remember('no');
      await forget().catch(() => {});
      location.reload();
    };
  } else {
    button.textContent = 'Get character voices';
    button.onclick = () => {
      remember(null);
      location.reload();
    };
  }
}
