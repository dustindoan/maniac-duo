import { describe, expect, test } from 'bun:test';
import { coords, inBox } from '../src/engine/boxes';
import { KIDS, LINEUP, Session } from '../src/engine/session';
import { RULES } from '../src/story';
import { haveRom, rom } from './rom-fixture';

const YARD = 44;
/** Razor's CD player, which the intro gives her if she's in the yard. */
const RAZOR_CD = 47;

describe.skipIf(!haveRom)('kids nobody plays', () => {
  /** Play the title, selection and intro; collect what each actor said. */
  const play = (extra?: (keyof typeof KIDS)[]) => {
    const s = new Session(rom(), { kids: ['bernard', 'michael'], extra, seed: 7, rules: RULES });
    const said = new Map<number, string>();
    for (let f = 0; f < 3000 && !s.ready; f++) {
      s.step();
      for (const c of s.engine.ctxs) if (c.msg.text && c.msg.actor) said.set(c.msg.actor, `${said.get(c.msg.actor) ?? ''} ${c.msg.text}`);
    }
    expect(s.ready).toBe(true);
    return { s, e: s.engine, said };
  };

  test('the kid next to Dave is boxed with the picks, says their line, and waits in the yard', () => {
    const { s, e, said } = play(['razor']);
    expect(LINEUP[0]).toBe('razor');
    expect(e.getState(KIDS.razor.select) & 8).toBe(8);
    expect(e.actors[KIDS.razor.actor].room).toBe(YARD);
    expect(e.owner[RAZOR_CD]).toBe(KIDS.razor.actor);
    expect(said.get(KIDS.razor.actor)).toContain('kinda cute');
    // Still two players, both free to act, and nobody controls Razor.
    expect(e.players.map((p) => p.kid)).toEqual([KIDS.bernard.actor, KIDS.michael.actor]);
    expect([e.canAct(1), e.canAct(2)]).toEqual([true, true]);
    for (let f = 0; f < 150; f++) s.step();
    expect(e.actors[KIDS.razor.actor].room).toBe(YARD);
  });

  test('without them, only the players and Dave are in the yard', () => {
    const { e, said } = play();
    expect(e.getState(KIDS.razor.select) & 8).toBe(0);
    expect(e.actors[KIDS.razor.actor].room).toBe(0);
    expect(e.owner[RAZOR_CD]).not.toBe(KIDS.razor.actor);
    expect(said.has(KIDS.razor.actor)).toBe(false);
  });

  test('every kid fits: four nobody plays stand in the yard, each on the floor', () => {
    const extra = ['razor', 'syd', 'wendy', 'jeff'] as const;
    const { e } = play([...extra]);
    const boxes = e.loadedRoom(YARD)!.room.boxes.map(coords);
    for (const k of extra) {
      const a = e.actors[KIDS[k].actor];
      expect(a.room).toBe(YARD);
      expect(e.getState(KIDS[k].select) & 8).toBe(8);
      expect(boxes.some((b) => inBox(b, a.x, a.y))).toBe(true);
    }
  });

  test('a kid is in the group only once', () => {
    expect(() => new Session(rom(), { kids: ['bernard', 'michael'], extra: ['michael'] })).toThrow();
  });
});
