import { describe, expect, it } from "vitest";
import {
  above, carryHome, checkForm, hold, makeLevel, makeTenancy, meet, meetings, pair, pairs, place, placed, readIn, release, resolve, reword,
  STARTER_TYPES, takeOut, treesOf, WORKING_MEMORY, type Form, type Praxis,
} from "../src/index.js";
import { ENGINES, LIFE, replica, Wall } from "./helpers.js";

// E-33 (the user, 2026-11-29): one space may sit in two trees, each reading it in its own words; and PARALLAX, across the
// tree, is both a standing relation and the record of every meeting held on it.
const type = (name: string): Form => STARTER_TYPES.find((t) => t.name === name)!;
/** every event each has that the other has not, both ways */
const swap = (a: Praxis, b: Praxis) => { b.receive(a.missing(b.have())); a.receive(b.missing(a.have())); };

describe.each(ENGINES)("a space in two trees on %s", (_, make) => {
  const fresh = () => {
    const px = replica(make, "hub", new Wall(), 0, "person:admin");
    const company = makeTenancy(px, type("company"), { title: "The company", prefix: "CO", reach: "home" });
    const people = makeLevel(px, company, { title: "People", prefix: "PPL" });
    const life = makeTenancy(px, type("life-management"), { title: "Robin", prefix: "ROB", reach: "home" });
    const health = makeLevel(px, life, { title: "Health", prefix: "HEA" });
    return { px, company, people, life, health };
  };

  it("sits at the top of its own tree and under another, and is one space", () => {
    const { px, company, people, life } = fresh();
    const goal = px.make(life, "goal", { title: "Walk more" });
    place(px, life, people);
    expect(placed(px, people).map((p) => p.space)).toEqual([life]);
    expect(treesOf(px, life).map((t) => [t.parent, t.root])).toEqual([[null, life], [people, company]]);
    expect(px.space(life)!.parent).toBeNull();
    expect(px.items(life).map((i) => i.id)).toEqual([goal]);
  });

  it("is read in each tree's own words, with everything under it", () => {
    const { px, people, life, health } = fresh();
    place(px, life, people, { words: { kinds: { goal: "Objective" }, states: { goal: { doing: "On track" } } } });
    reword(px, health, { words: { kinds: { step: "Small step" } } });
    const there = readIn(px, health, people)!;
    expect(there.kinds.goal.title).toBe("Objective");
    expect(there.kinds.goal.states.find((s) => s.name === "doing")!.title).toBe("On track");
    expect(there.kinds.step.title).toBe("Small step");                     // what the other tree does not rename stays
    expect(px.space(life)!.form!.kinds.goal.title).toBe("Goal");           // its own tree is not touched
    expect(() => readIn(px, people, health)).toThrow(/not in the tree/);
  });

  it("placed again takes the new words, and keeps them when none are given", () => {
    const { px, people, life } = fresh();
    const a = place(px, life, people, { words: { kinds: { goal: "Objective" } } });
    expect(place(px, life, people)).toBe(a);
    expect(readIn(px, life, people)!.kinds.goal.title).toBe("Objective");
    place(px, life, people, { words: { kinds: { goal: "Aim" } } });
    expect(readIn(px, life, people)!.kinds.goal.title).toBe("Aim");
    place(px, life, people, { words: null });
    expect(readIn(px, life, people)!.kinds.goal.title).toBe("Goal");
    expect(placed(px, people)).toHaveLength(1);
  });

  it("refuses a loop, the place it has already, and words for what it does not have", () => {
    const { px, company, people, life, health } = fresh();
    place(px, life, people);
    expect(() => place(px, company, company)).toThrow(/under itself/);
    expect(() => place(px, company, health)).toThrow(/under itself/);      // the company is above it, through the placing
    expect(() => place(px, health, life)).toThrow(/there already/);
    expect(() => place(px, life, company, { words: { kinds: { soup: "Soup" } } })).toThrow(/no kind soup/);
    expect(() => place(px, life, company, { words: { levels: ["One"] } as never })).toThrow(/levels/);
  });

  it("is never placed again in the tree it was made in", () => {
    const { px, company, people, life } = fresh();
    const ops = makeLevel(px, company, { title: "Ops", prefix: "OPS" }), team = makeLevel(px, people, { title: "Team", prefix: "TEA" });
    expect(() => place(px, team, company)).toThrow(/in that tree already/);
    expect(() => place(px, team, ops)).toThrow(/in that tree already/);
    expect(() => place(px, life, team)).not.toThrow();
  });

  it("is in every tree a placing leads to, and read there in each placing's words", () => {
    const { px, company, people, life, health } = fresh();
    const guest = px.makeSpace({ title: "Guest", prefix: "GST", form: LIFE, reach: "home" });
    place(px, life, guest, { words: { kinds: { goal: "Aim", step: "Move" } } });
    const link = place(px, guest, people, { words: { kinds: { goal: "Objective" } } });
    expect(treesOf(px, life).map((t) => [t.parent, t.root])).toEqual([[null, life], [guest, guest], [guest, company]]);
    expect(treesOf(px, health).map((t) => [t.parent, t.root])).toEqual([[life, life], [life, guest], [life, company]]);
    expect(treesOf(px, guest).at(-1)).toEqual({ parent: people, root: company, link });
    for (const s of [life, health]) {
      expect(readIn(px, s, guest).kinds.goal.title).toBe("Aim");
      expect(readIn(px, s, people).kinds.goal.title).toBe("Objective");    // the furthest up has the last word
      expect(readIn(px, s, people).kinds.step.title).toBe("Move");
      for (const up of above(px, s)) expect(() => readIn(px, s, up)).not.toThrow();
    }
  });

  it("is taken out again, left where it was", () => {
    const { px, people, life } = fresh();
    place(px, life, people);
    takeOut(px, life, people);
    expect(placed(px, people)).toEqual([]);
    expect(treesOf(px, life)).toHaveLength(1);
    expect(() => takeOut(px, life, people)).toThrow(/not placed/);
  });

  it("holds a space with no type, and leaves out one archived", () => {
    const { px, people } = fresh();
    const plain = px.makeSpace({ title: "Plain", prefix: "PLN", form: LIFE, reach: "home" });
    place(px, plain, people, { words: { kinds: { goal: "Aim" } } });
    expect(readIn(px, plain, people)!.kinds.goal.title).toBe("Aim");
    px.archive(plain);
    expect(placed(px, people)).toEqual([]);
  });

  it("reads a loop two replicas made without end, and alike", () => {
    const wall = new Wall();
    const a = replica(make, "a", wall), b = replica(make, "b", wall);
    const x = a.makeSpace({ title: "X", form: LIFE, reach: "home" }), y = a.makeSpace({ title: "Y", form: LIFE, reach: "home" });
    swap(a, b);
    place(a, x, y); wall.tick(); place(b, y, x);
    swap(a, b);
    expect(a.tables()).toEqual(b.tables());
    expect(treesOf(a, x)).toEqual(treesOf(b, x));
  });

  it("placed twice by two replicas at once is there once, and one taking out takes out both", () => {
    const wall = new Wall();
    const a = replica(make, "a", wall), b = replica(make, "b", wall);
    const x = a.makeSpace({ title: "X", form: LIFE, reach: "home" }), y = a.makeSpace({ title: "Y", form: LIFE, reach: "home" });
    swap(a, b);
    place(a, x, y); wall.tick(); place(b, x, y);
    swap(a, b);
    expect(placed(a, y)).toHaveLength(1);
    expect(placed(a, y)).toEqual(placed(b, y));
    takeOut(b, x, y); swap(a, b);
    expect(placed(a, y)).toEqual([]);
  });
});

describe.each(ENGINES)("PARALLAX on %s", (_, make) => {
  const fresh = () => {
    const px = replica(make, "hub", new Wall(), 0, "person:admin");
    const company = makeTenancy(px, type("company"), { title: "The company", prefix: "CO", reach: "home" });
    const art = makeLevel(px, company, { title: "Art", prefix: "ART" });
    const ops = makeLevel(px, company, { title: "Ops", prefix: "OPS" });
    return { px, company, art, ops };
  };

  it("is one relation, whichever side it is read from", () => {
    const { px, art, ops } = fresh();
    const p = pair(px, art, ops);
    expect(pair(px, ops, art)).toBe(p);
    expect(pairs(px, art)).toEqual(pairs(px, ops));
    expect(pairs(px)).toHaveLength(1);
    expect([...pairs(px)[0].between].sort()).toEqual([art, ops].sort());
  });

  it("is never between a part and what it reports to, at any depth, nor with itself", () => {
    const { px, company, art, ops } = fresh();
    const team = makeLevel(px, art, { title: "Sprites", prefix: "SPR" });
    expect(() => pair(px, art, art)).toThrow(/itself/);
    expect(() => pair(px, team, company)).toThrow(/reports/);
    expect(() => pair(px, company, team)).toThrow(/reports/);
    expect(() => pair(px, team, ops)).not.toThrow();
    const guest = px.makeSpace({ title: "Guest", prefix: "GST", form: LIFE, reach: "home" });
    place(px, guest, ops);
    expect(() => pair(px, guest, ops)).toThrow(/reports/);                  // a placing is a reporting line too
  });

  it("does not stand while one side reports to the other, its meetings kept", () => {
    const { px, art, ops } = fresh();
    const guest = px.makeSpace({ title: "Guest", prefix: "GST", form: LIFE, reach: "home" });
    const p = pair(px, guest, art), m = meet(px, p, { at: "2026-12-01" });
    pair(px, guest, ops);
    place(px, guest, art);
    expect(pairs(px, art)).toEqual([]);
    expect(pairs(px, guest)).toHaveLength(1);                              // the pair with ops stands
    expect(() => meet(px, p)).toThrow(/reports to the other/);
    expect(meetings(px, p).map((x) => x.id)).toEqual([m]);
    takeOut(px, guest, art);
    expect(pairs(px, art).map((x) => x.id)).toEqual([p]);
  });

  it("paired on one replica and placed on another at once, does not stand on either", () => {
    const wall = new Wall();
    const a = replica(make, "a", wall), b = replica(make, "b", wall);
    const x = a.makeSpace({ title: "X", form: LIFE, reach: "home" }), y = a.makeSpace({ title: "Y", form: LIFE, reach: "home" });
    swap(a, b);
    const p = pair(a, x, y); wall.tick(); place(b, x, y);
    swap(a, b);
    for (const px of [a, b]) { expect(pairs(px)).toEqual([]); expect(() => meet(px, p)).toThrow(/reports to the other/); }
  });

  it("takes only a day there is", () => {
    const { px, art, ops } = fresh();
    const p = pair(px, art, ops);
    for (const at of ["2026-13-45", "2026-02-30", "2026-02-30T10:00:00Z", "2026-12-18T25:00:00Z", "2026-12-18T10:00"])
      expect(() => meet(px, p, { at }), at).toThrow(/a day or a time/);
    expect(meetings(px, p)).toEqual([]);
    meet(px, p, { at: "2028-02-29" }); meet(px, p, { at: "2026-12-18T23:30:00-05:00" });
    expect(pairs(px, art)[0].met).toBe("2028-02-29");
  });

  it("keeps every meeting held on it, and what each side carried home", () => {
    const { px, art, ops } = fresh();
    const p = pair(px, art, ops);
    const first = meet(px, p, { at: "2026-12-01", home: { [art]: "Name the failure out loud", [ops]: "Show it, then say it" } });
    const second = meet(px, p, { at: "2026-12-18T15:00:00Z" });
    carryHome(px, second, ops, "One picture a push");
    expect(meetings(px, p)).toMatchObject([
      { id: first, at: "2026-12-01", home: { [art]: "Name the failure out loud", [ops]: "Show it, then say it" } },
      { id: second, at: "2026-12-18T15:00:00Z", home: { [ops]: "One picture a push" } },
    ]);
    expect(pairs(px, art)[0].met).toBe("2026-12-18T15:00:00Z");
    expect(() => carryHome(px, second, p, "x")).toThrow(/not a side/);
    expect(() => meet(px, p, { at: "yesterday" })).toThrow(/at/);
    expect(() => meet(px, first)).toThrow(/no PARALLAX/);
  });

  it("released, its record stays, and the two paired again have it still", () => {
    const { px, art, ops } = fresh();
    const p = pair(px, art, ops);
    const m = meet(px, p, { at: "2026-12-01" });
    release(px, p);
    expect(pairs(px, art)).toEqual([]);
    expect(meetings(px, p).map((x) => x.id)).toEqual([m]);
    expect(() => meet(px, p)).toThrow(/released/);
    const again = pair(px, ops, art);
    expect(again).not.toBe(p);
    expect(meetings(px, again).map((x) => x.id)).toEqual([m]);
  });

  it("two sides writing at once, and pairing at once, lose nothing", () => {
    const wall = new Wall();
    const a = replica(make, "a", wall), b = replica(make, "b", wall);
    const x = a.makeSpace({ title: "X", form: LIFE, reach: "home" }), y = a.makeSpace({ title: "Y", form: LIFE, reach: "home" });
    swap(a, b);
    const pa = pair(a, x, y); wall.tick(); const pb = pair(b, y, x);
    const ma = meet(a, pa, { at: "2026-12-01", home: { [x]: "from a" } });
    meet(b, pb, { at: "2026-12-02", home: { [y]: "from b" } });
    swap(a, b);
    expect(pairs(a)).toHaveLength(1);
    expect(pairs(a)).toEqual(pairs(b));
    expect(meetings(a, pa).map((m) => m.at)).toEqual(["2026-12-01", "2026-12-02"]);
    carryHome(a, ma, x, "x again"); wall.tick(); carryHome(b, ma, y, "y too");
    swap(a, b);
    expect(a.tables()).toEqual(b.tables());
    expect(meetings(a, pb)[0].home).toEqual({ [x]: "x again", [y]: "y too" });
    release(b, pb); swap(a, b);
    expect(pairs(a)).toEqual([]);
    const before = a.tables(); a.rebuild();
    expect(a.tables()).toEqual(before);
  });

  it("is kept on the side that reaches fewer, so no meeting goes further than either space", () => {
    const wall = new Wall();
    const a = replica(make, "a", wall), b = replica(make, "b", wall);
    const open = a.makeSpace({ title: "Open", form: LIFE, reach: "public" }), own = a.makeSpace({ title: "Own", form: LIFE, reach: "phone" });
    const p = pair(a, open, own);
    meet(a, p, { home: { [own]: "kept here" } });
    b.receive(a.missing(b.have()));
    expect(JSON.stringify(b.tables())).not.toContain("kept here");
    expect(pairs(b)).toEqual([]);
  });

  it("is written in format 1, which every build folds", () => {
    const { px, art, ops } = fresh();
    meet(px, pair(px, art, ops), { home: { [art]: "a" } });
    place(px, px.makeSpace({ title: "P", form: LIFE, reach: "home" }), ops, { words: { kinds: { goal: "Aim" } } });
    expect(px.missing({}).every((e) => e.v === 1)).toBe(true);
  });

  it("leaves a lane's memory, and links between items, as they were", () => {
    const { px, art } = fresh();
    const mind = px.makeSpace({ title: "Mind", prefix: "MIND", form: WORKING_MEMORY });
    hold(px, mind, "a thing");
    const one = px.make(art, "task", { title: "One" }), two = px.make(art, "task", { title: "Two" });
    const l = px.link(one, "blocks", two);
    expect(px.links(one).map((x) => x.id)).toEqual([l]);
    expect(() => px.link(one, "parallax" as never, two)).toThrow(/a link is one of/);
  });
});

describe("the words a type calls things by", () => {
  it("start SOFTWARE TICKETS on the ladder", () => {
    const t = type("software-tickets");
    expect(t.tenancy!.levels).toEqual(["Product", "Quest"]);
    expect(t.tenancy!.terms).toEqual({ item: "Challenge", part: "Waystep", line: "Step", cycle: "Cycle", kind: "Kind" });
    expect([t.kinds.job.title, t.kinds.bug.title]).toEqual(["Job", "Bug"]);
  });

  it("are changed at any level and checked", () => {
    const t = type("software-tickets");
    const r = resolve(t, { words: { terms: { item: "Ticket" } } });
    expect(r.tenancy!.terms).toMatchObject({ item: "Ticket", part: "Waystep" });
    expect(t.tenancy!.terms!.item).toBe("Challenge");
    const bad = (terms: object) => checkForm({ ...t, tenancy: { ...t.tenancy!, terms } }).join();
    expect(bad({ soup: "Soup" })).toMatch(/term/);
    expect(bad({ item: " " })).toMatch(/term/);
    expect(checkForm({ ...t, tenancy: { ...t.tenancy!, own: { words: { terms: { soup: "Soup" } as never } } } }).join()).toMatch(/term/);
  });
});
