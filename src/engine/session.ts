// A game session: boots the engine, makes the kid selection on the original selection screen,
// and applies player commands at frame boundaries. Deterministic given (seed, command log).

import type { Rom } from '../rom/rom';
import { Scorer } from '../score/scorer';
import { storyFor } from '../story';
import { putActor } from './actor';
import { Engine, NUM_ACTORS, V } from './engine';

/** Kid actor numbers and their selection-screen objects (room 45). */
export const KIDS = {
  syd: { actor: 1, select: 260 },
  razor: { actor: 2, select: 261 },
  michael: { actor: 4, select: 262 },
  bernard: { actor: 5, select: 263 },
  wendy: { actor: 6, select: 264 },
  jeff: { actor: 7, select: 265 },
} as const;
export type KidName = keyof typeof KIDS;

/** The selection screen's kids, left to right after Dave. */
export const LINEUP: readonly KidName[] = ['razor', 'bernard', 'syd', 'wendy', 'jeff', 'michael'];

const SELECT_ROOM = 45;
/**
 * The first room (the front yard), and where kids nobody plays wait in it. Script 1 puts Dave and
 * the two picks at (15,59), (20,50) and (22,55); these stay clear of where the intro walks Dave
 * (to (5,60), then (14,57)) and Bernard (to the bottom right corner and back).
 */
const YARD = 44;
const EXTRA_SPOTS = [
  [25, 56],
  [24, 49],
  [18, 61],
  [9, 61],
] as const;
/** CURRENT_LIGHTS bits (ScummVM's LIGHTMODE_room_lights_on and LIGHTMODE_flashlight_on). */
const LIGHTS_ON = 2;
const FLASHLIGHT_ON = 4;
/** The flashlight object. */
const FLASHLIGHT = 84;
const START_OBJECT = 403;

export type Command =
  | { type: 'walk'; player: number; x: number; y: number }
  | { type: 'stop'; player: number }
  | { type: 'sentence'; player: number; verb: number; a: number; b?: number }
  | { type: 'skip'; player: number }
  /** Leave a keypad without entering a code. */
  | { type: 'leave'; player: number };

/**
 * The "Meanwhile..." card before a scene everyone watches (after Day of the Tentacle): the split
 * screen fades to black, the card holds, and the scene fades in. The world waits meanwhile, so
 * nobody misses the start of the scene. Players whose kid is in the scene just see the fade; if
 * every kid is, there's no card to hold. In engine frames.
 */
export const MEANWHILE = { fade: 4, hold: 18 };

/** The card in progress: how long it holds, and which players' kids are in the scene. */
export interface Card {
  hold: number;
  present: boolean[];
}

export interface SessionOptions {
  kids: KidName[];
  /**
   * Kids who join the group but whom nobody plays: boxed on the selection screen after the
   * players' picks, and standing in the yard when the game starts. Nothing controls them.
   */
  extra?: KidName[];
  seed?: number;
  /** Skip the title sequence and intro cutscenes (useful for tests). */
  skipIntro?: boolean;
  /** Which of our additions to the story the game has (src/story); 0 or absent is the original. */
  rules?: number;
}

export class Session {
  engine: Engine;
  /** Times the game has started over ("Press 'B' button play again" after a game over). */
  restarts = 0;
  private selection: number[];
  private extra: KidName[];
  private selectStage = 0;
  private selectWait = 0;
  ready = false;
  /** Frames stepped so far; tick N applies its commands before frame N runs. */
  frame = 0;
  /** Every command applied, stamped with the tick it applied at (for lockstep logs). */
  recorded: [tick: number, cmd: Command][] = [];
  /** Frames left of the "Meanwhile..." card; the world is paused while it shows. */
  meanwhile = 0;
  card: Card = { hold: 0, present: [] };
  private wasShared = true;
  /** The high-score board's points for this run of the game (src/score). */
  scorer = new Scorer();
  /** Sound-chip writes from the frame the scene began, played once it appears. */
  private heldSound: number[][] = [];

  constructor(
    private rom: Rom,
    public opts: SessionOptions,
  ) {
    this.selection = opts.kids.map((k) => KIDS[k].select);
    this.extra = opts.extra ?? [];
    const party = [...opts.kids, ...this.extra];
    if (new Set(party).size < party.length) throw new Error(`a kid can only be in the group once: ${party.join(', ')}`);
    if (this.extra.length > EXTRA_SPOTS.length) throw new Error(`at most ${EXTRA_SPOTS.length} kids nobody plays`);
    this.engine = this.newEngine();
  }

  private newEngine() {
    // Each restart gets its own seed, so the codes change, the same way on every client.
    const seed = ((this.opts.seed ?? 1) + this.restarts * 0x9e3779b9) >>> 0 || 1;
    const e = new Engine(
      this.rom,
      this.opts.kids.map((k) => ({ kid: KIDS[k].actor })),
      seed,
      storyFor(this.opts.rules ?? 0),
    );
    e.boot();
    return e;
  }

  /** The game's restart: a new game from the title, with the same kids, at this tick. */
  private restart() {
    this.restarts++;
    this.engine = this.newEngine();
    this.scorer = new Scorer();
    this.selectStage = 0;
    this.selectWait = 0;
    this.ready = false;
    this.meanwhile = 0;
    this.card = { hold: 0, present: [] };
    this.wasShared = true;
    this.heldSound = [];
  }

  /** Advance one engine frame. */
  step() {
    const e = this.engine;
    try {
      if (this.meanwhile > 0) {
        this.meanwhile--;
        e.sound.begin();
        return;
      }
      this.drivePreGame();
      e.step();
      if (e.events.some((ev) => ev.type === 'restart')) {
        this.restart();
        return;
      }
      if (this.ready) this.scorer.update(e, this.frame);
      if (this.heldSound.length) e.sound.out.unshift(...this.heldSound.splice(0));
      // A scene everyone watches takes over the screen: hold the world for the card.
      const shared = this.ready && this.shared() !== null;
      if (shared && !this.wasShared) {
        const room = this.viewRoom(1);
        const present = e.players.map((_, i) => e.actors[e.egoOf(i + 1)].room === room);
        this.card = { hold: present.every(Boolean) ? 0 : MEANWHILE.hold, present };
        this.meanwhile = 2 * MEANWHILE.fade + this.card.hold;
        this.heldSound = e.sound.out;
        e.sound.begin();
      }
      this.wasShared = shared;
    } finally {
      this.frame++;
    }
  }

  private drivePreGame() {
    if (this.ready) return;
    const e = this.engine;
    const sys = e.ctxs[0];
    if (this.opts.skipIntro && sys.cutscene) e.abortCutscene(0);
    // The players' picks, then the kids nobody plays, then START.
    const picks = this.selection.length + this.extra.length;
    if (sys.room === SELECT_ROOM && this.selectStage <= picks) {
      if (this.selectWait > 0) {
        this.selectWait--;
        return;
      }
      // Each selection object runs script 114, which plays a sound before registering the pick.
      if (e.isScriptRunning(114)) return;
      const stage = this.selectStage++;
      this.selectWait = 2;
      if (stage < this.selection.length) e.execSentence(0, 13, this.selection[stage]);
      else if (stage < picks) this.join(stage - this.selection.length);
      else e.execSentence(0, 13, START_OBJECT);
      return;
    }
    if (this.selectStage > picks && !sys.cutscene && e.players.every((_, i) => e.canAct(i + 1))) {
      this.ready = true;
      // The original starts you as Dave, with his theme playing; here the players' kids take over.
      e.playKidTheme(1);
      if (e.story) e.runScript(e.story.start, false, false, 0);
    }
  }

  /**
   * The i-th kid nobody plays joins the group. Script 114 takes only two picks, so this does what
   * a third pick would: box the kid on the selection screen (the intro gives every boxed kid a
   * line, and every kid in the yard their CD player), and put them in the yard with the others.
   */
  private join(i: number) {
    const e = this.engine;
    const kid = KIDS[this.extra[i]];
    const [x, y] = EXTRA_SPOTS[i];
    e.drawObject(kid.select, 0xff, 0xff);
    putActor(e, e.actors[kid.actor], x, y, YARD);
  }

  apply(cmd: Command): boolean {
    const e = this.engine;
    this.recorded.push([this.frame + 1, cmd]);
    switch (cmd.type) {
      case 'walk':
        return e.walk(cmd.player, cmd.x, cmd.y);
      case 'stop':
        return e.stopWalk(cmd.player);
      case 'sentence':
        return e.sentence(cmd.player, cmd.verb, cmd.a, cmd.b ?? 0);
      case 'skip': {
        // Kid selection is driven here, not by the players, and its script keeps an override set
        // outside any cutscene: skipping there would jump past it and leave the game frozen. So
        // before the players take over, only a running cutscene (the title, the intro) skips.
        if (!this.ready && !e.ctxs[0].cutscene) return false;
        // Your own cutscene first, then the one everyone is watching. During the card, skipping
        // ends the card, and the scene too if it can be skipped.
        const away = e.cutAway();
        const watched = this.shared();
        const ctx = [cmd.player, 0, away].find((c) => e.abortCutscene(c));
        const card = this.meanwhile > 0 && (ctx === undefined || ctx === watched);
        if (card) this.meanwhile = 0;
        return ctx !== undefined || card;
      }
      case 'leave':
        return e.leaveKeypad(cmd.player);
    }
  }

  egoRoom(player: number) {
    const e = this.engine;
    return e.actors[e.egoOf(player)].room;
  }

  /** Dialogue a player sees: narration from what they're watching, plus anything said in that room. */
  dialogueFor(player: number): { actor: number; text: string; color: number }[] {
    const e = this.engine;
    const watching = this.viewCtx(player);
    const room = this.viewRoom(player);
    const out: { actor: number; text: string; color: number }[] = [];
    for (const c of e.ctxs) {
      const m = c.msg;
      if (!m.text) continue;
      if (m.room === room || (m.actor === 0xff && (c.id === 0 || c.id === watching))) out.push({ actor: m.actor, text: m.text, color: m.color });
    }
    return out;
  }

  /** The same, with each speaker's name (for logs and tests). */
  messagesFor(player: number): string[] {
    const e = this.engine;
    return this.dialogueFor(player).map((l) => (l.actor < 0x80 ? e.nameOf(l.actor) + ': ' : '') + l.text);
  }

  /**
   * The context everyone watches full-screen, or null while each player has their own view: the
   * director during the intro and world cutscenes, or a player whose cutscene cut away elsewhere.
   */
  shared(): number | null {
    const e = this.engine;
    const sys = e.ctxs[0];
    if (sys.room && (sys.cutscene || !this.ready)) return 0;
    return e.cutAway() || null;
  }

  /** The context whose room, camera and lights a player sees. */
  viewCtx(player: number): number {
    return this.shared() ?? player;
  }

  /** The room a player is looking at. */
  viewRoom(player: number) {
    return this.engine.ctxs[this.viewCtx(player)].room;
  }

  /** Centre of a player's view, in room pixels. */
  camera(player: number) {
    return this.engine.ctxs[this.viewCtx(player)].cam.cur;
  }

  lightsOn(player: number) {
    return (this.lights(player) & LIGHTS_ON) !== 0;
  }

  /**
   * Whose flashlight lights a player's dark room: the kid holding it, if it's on and they're in the
   * room this player sees (script 55 sets the lights this way). 0 when the room is lit or pitch dark.
   */
  flashlightHolder(player: number): number {
    if ((this.lights(player) & (LIGHTS_ON | FLASHLIGHT_ON)) !== FLASHLIGHT_ON) return 0;
    const e = this.engine;
    const holder = e.getOwner(FLASHLIGHT);
    return holder > 0 && holder < NUM_ACTORS && e.actors[holder].room === this.viewRoom(player) ? holder : 0;
  }

  private lights(player: number) {
    return this.engine.ctxVar(this.viewCtx(player), V.CURRENT_LIGHTS);
  }
}
