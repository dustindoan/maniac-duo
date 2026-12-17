// The game's text as our voices say it right. The model misreads a few words ("ok" comes out as
// "oak", "c'mon" as "Simon") and the shouting a game writes in capitals, so those are written
// here the way they come out right; found by having every line in the game said and heard back
// by a speech recogniser. Text in, text out.

type Rewrite = [RegExp, string | ((m: string) => string)];

/** Screams and noises, spelled so they sound like one. */
const NOISES: Rewrite[] = [
  [/\ba+(?:r+g+h*)\b/gi, 'argh'],
  [/\ba+g{3,}h*\b/gi, 'gah'],
  [/\ba+h*e{4,}k?\b/gi, 'aah'],
  [/\ba-a-(?:h-?)+/gi, 'aah'],
  [/\bg+r{2,}\b/gi, 'grah'],
  [/\byowl\b/gi, 'yowch'],
  [/\be{3,}k\b/gi, 'eek'],
  [/\bz{3,}\b/gi, 'zuh, zuh'],
  [/\bs+h{2,}\b/gi, 'shush'],
  [/\bn(o{3,})\b/gi, 'noooo'],
];

/** Words the model knows another way. */
const WORDS: Rewrite[] = [
  [/\bok(?!\w)/gi, 'okay'],
  [/\bc'mon\b/gi, 'come on'],
  [/(?<![\w'])'em\b/gi, 'them'],
  [/\baww+\b/gi, 'aw'],
  [/\ber(?=\.\.\.)/gi, 'um'],
  [/(\d)x\b/g, '$1 times'],
  // A code, not a number: said digit by digit.
  [/\b(\d{8,}|0\d+)\b/g, (n) => [...n].join(' ')],
];

export function sayable(text: string): string {
  // The NES's '^' is an ellipsis; its line breaks are only where the text box wraps.
  let t = text.replace(/\^/g, '...').replace(/\.{2,}/g, '...').replace(/\s+/g, ' ').trim();
  for (const [from, to] of [...NOISES, ...WORDS]) t = typeof to === 'string' ? t.replace(from, to) : t.replace(from, to);
  // Words in capitals become ordinary ones, with a capital again where a sentence starts. Short
  // ones without a vowel are initials, and stay.
  t = t.replace(/\b[A-Z][A-Z']+\b/g, (w) => (/^[^AEIOUY']{2,4}$/.test(w) ? w : w.toLowerCase())).replace(/\bi(?='|\b)/g, 'I');
  t = t.replace(/(^|[.!?]\s+)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
  return t.replace(/([!?])[!?]+/g, '$1');
}
