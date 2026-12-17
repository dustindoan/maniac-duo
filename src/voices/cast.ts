// Who sounds like what, with our own voices. A first guess, made from the voices' descriptions
// and their measured pitch, not yet by ear: change it freely. Keys are the game's actor
// numbers, as in src/web/voices.ts. Data only.

/** What makes a person into a creature (src/voices/speaker.ts). */
export type Effect = 'wobble' | 'growl' | 'tomb';

/** How a character sounds. */
export interface Part {
  who: string;
  /** A voice in src/voices/files.ts. */
  voice: string;
  /** Above 1 is higher and faster, below 1 lower and slower: they change together. */
  rate: number;
  /** In dB: evens out the voices' loudness. */
  gain?: number;
  effect?: Effect;
}

export const CAST: Record<number, Part> = {
  1: { who: 'Syd', voice: 'Easton', rate: 1 },
  2: { who: 'Razor', voice: 'Lottie', rate: 1 },
  3: { who: 'Dave', voice: 'Miles', rate: 1, gain: 2 },
  4: { who: 'Michael', voice: 'Micah', rate: 1, gain: 1 },
  5: { who: 'Bernard', voice: 'Fennick the Young Elf', rate: 1.08 },
  6: { who: 'Wendy', voice: 'Juniper', rate: 1, gain: 1 },
  7: { who: 'Jeff', voice: 'Trevor', rate: 0.95, gain: 1 },
  9: { who: 'Dr Fred', voice: 'Master Aldric', rate: 1.1, gain: -2 },
  10: { who: 'Nurse Edna', voice: 'Morwenna of the Deep', rate: 1 },
  11: { who: 'Weird Ed', voice: 'Russell', rate: 1.06 },
  12: { who: 'Dead Cousin Ted', voice: 'Old Mortlake', rate: 0.88, effect: 'tomb', gain: -1 },
  13: { who: 'Purple Tentacle', voice: 'Azgorath', rate: 1, effect: 'wobble', gain: -3 },
  14: { who: 'Green Tentacle', voice: 'Grub the Ogre', rate: 1.04, effect: 'wobble' },
  19: { who: 'Plant', voice: 'The Thing Under the Stairs', rate: 0.82, effect: 'growl', gain: 3 },
  23: { who: 'Sandy', voice: 'Brooklyn', rate: 1.04, gain: 1 },
};

/** Anyone else who speaks. */
export const ANYONE: Part = { who: 'Anyone else', voice: 'Preston', rate: 1 };

export const partFor = (actor: number): Part => CAST[actor] ?? ANYONE;

/** Every voice the cast uses, once each: the kids first, who speak first. */
export const CAST_VOICES = [...new Set([...Object.values(CAST), ANYONE].map((p) => p.voice))];
