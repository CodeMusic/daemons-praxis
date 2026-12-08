// v0.3.0: a note may say when it was written; a database from before that gains the column and is folded again.
import { DatabaseSync } from "node:sqlite";
import { it, expect } from "vitest";
import { derivedId, Praxis, type Db } from "../src/index.js";
it("adds the at column to a database from before it, and folds again", () => {
  const d = new DatabaseSync(":memory:");
  const form = { name: "T", version: 1, kinds: { step: { title: "Step", states: [{ name: "open", phase: "open" as const }] } } };
  const px = new Praxis(d as unknown as Db);
  const s = px.makeSpace({ title: "Life", form });
  const i = px.make(s, "step", { title: "a" });
  px.note(i, "old");
  d.exec("ALTER TABLE px_notes DROP COLUMN at");
  const again = new Praxis(d as unknown as Db);
  expect(again.notes(i).map((n) => [n.text, n.at])).toEqual([["old", null]]);
  again.note(i, "new", { at: "2026-11-01T00:00:00Z" });
  expect(again.notes(i).map((n) => n.at)).toEqual([null, "2026-11-01T00:00:00Z"]);
});

// E-11 (v0.7.0): a note taken back is gone, wherever it had reached and in whatever order.
const FORM = { name: "T", version: 1, kinds: { step: { title: "Step", states: [{ name: "open", phase: "open" as const }] } } };
const open = () => { const d = new DatabaseSync(":memory:"); return { d, px: new Praxis(d as unknown as Db) }; };
const held = (d: DatabaseSync) => JSON.stringify(["px_events", "px_notes", "px_writes", "px_values"].map((t) => d.prepare(`SELECT * FROM ${t}`).all()));
function noted() {
  const a = open(), s = a.px.makeSpace({ title: "Life", form: FORM, reach: "home" }), i = a.px.make(s, "step", { title: "a" });
  return { a, s, i, said: a.px.note(i, "a secret", { at: "2026-11-01T00:00:00Z" }), kept: a.px.note(i, "plain") };
}
it("takes a note back: its words are nowhere, and stay nowhere when it is folded again", () => {
  const { a, i, said } = noted();
  a.px.removeNote(said);
  a.px.removeNote(said);
  expect(a.px.notes(i).map((n) => n.text)).toEqual(["plain"]);
  expect(held(a.d)).not.toContain("a secret");
  a.px.rebuild();
  expect(a.px.notes(i).map((n) => n.text)).toEqual(["plain"]);
  expect(() => a.px.removeNote(i)).toThrow(/no note/);
});
it("takes it back on every replica, whichever way round its events come", () => {
  const { a, i, said } = noted(), before = a.px.missing({});
  a.px.removeNote(said);
  const after = a.px.missing({}), taking = after.filter((e) => !before.some((x) => x.id === e.id));
  expect(taking.length).toBe(1);
  for (const order of [[before, taking], [taking, before], [after], [after, before]]) {
    const b = open();
    for (const events of order) b.px.receive(events);
    expect(b.px.notes(i).map((n) => n.text)).toEqual(["plain"]);
    expect(held(b.d)).not.toContain("a secret");
    b.px.rebuild();
    expect(held(b.d)).not.toContain("a secret");
  }
});
it("is not taken back from another space", () => {
  const { a, said } = noted(), b = noted();
  a.px.removeNote(said);
  const [taking] = a.px.missing({}).slice(-1);
  const other = b.a.px.makeSpace({ title: "Other", form: FORM, reach: "home" });
  expect(b.a.px.receive([{ ...taking, space: other, item: b.said }]).applied).toBe(1);
  expect(b.a.px.notes(b.i).map((n) => n.text)).toEqual(["a secret", "plain"]);
});
it("takes back one that was proposed and accepted, words and all", () => {
  const { a, i } = noted(), p = a.px.propose(i, { op: "note", value: { text: "proposed secret" } });
  a.px.accept(p);
  const n = a.px.notes(i).find((x) => x.text === "proposed secret")!, before = a.px.missing({});
  a.px.removeNote(n.id);
  const after = a.px.missing({}), taking = after.filter((e) => !before.some((x) => x.id === e.id));
  const whole = (d: DatabaseSync) => held(d) + JSON.stringify(d.prepare("SELECT * FROM px_proposals").all());
  for (const order of [[before, taking], [taking, before], [after]]) {
    const b = open();
    for (const events of order) b.px.receive(events);
    b.px.rebuild();
    expect(whole(b.d)).not.toContain("proposed secret");
    expect(b.px.notes(i).length).toBe(2);
  }
  expect(whole(a.d)).not.toContain("proposed secret");
});
it("empties, when it is upgraded, what was taken back while an older build kept the database", () => {
  const { a, i, said } = noted();
  a.px.removeNote(said);
  a.d.prepare("UPDATE px_notes SET text = 'a secret' WHERE id = ?").run(said);
  a.d.prepare("UPDATE px_events SET value = ? WHERE id = ?").run(JSON.stringify({ text: "a secret" }), said);
  const again = new Praxis(a.d as unknown as Db);
  expect(again.notes(i).map((n) => n.text)).toEqual(["plain"]);
  expect(held(a.d)).not.toContain("a secret");
});
it("is taken back whatever forged event came first", () => {
  const { a, i, said } = noted(), before = a.px.missing({});
  a.px.removeNote(said);
  const [taking] = a.px.missing({}).slice(-1), b = open();
  b.px.receive(before);
  b.px.receive([{ ...taking, id: taking.id.replace(/.$/, (c) => (c === "0" ? "1" : "0")), value: false }]);
  b.px.receive([taking]);
  expect(b.px.notes(i).map((n) => n.text)).toEqual(["plain"]);
});
it("is not taken back, words and log, by a note another space forged in its place", () => {
  const { a, s, i } = noted(), p = a.px.propose(i, { op: "note", value: { text: "proposed secret" } });
  const before = a.px.missing({}), b = open();
  a.px.accept(p);
  b.px.receive(before);
  const other = b.px.makeSpace({ title: "Other", form: FORM, reach: "home" }), [made] = b.px.missing({}).filter((e) => e.space === other);
  const id = derivedId("accepted", p), fresh = () => b.px.missing({}).length.toString(16).padStart(2, "0");
  b.px.receive([{ ...made, id, item: i, op: "note", value: { text: "mine" } }]);
  b.px.receive([{ ...made, id: made.id.replace(/..$/, fresh()), item: id, op: "set", field: "removed", value: true, hlc: made.hlc.replace(/:.....:/, ":0000z:") }]);
  b.px.receive(a.px.missing({}));
  expect(JSON.stringify(b.d.prepare("SELECT * FROM px_events WHERE space = ?").all(s))).toContain("proposed secret");
  expect(JSON.stringify(b.d.prepare("SELECT * FROM px_proposals").all())).toContain("proposed secret");
});
it("finishes emptying, if it was cut short", () => {
  const { a, i, said } = noted();
  a.px.removeNote(said);
  a.d.prepare("UPDATE px_notes SET text = 'a secret' WHERE id = ?").run(said);
  a.d.prepare("UPDATE px_events SET value = ? WHERE id = ?").run(JSON.stringify({ text: "a secret" }), said);
  a.d.exec("CREATE TRIGGER cut BEFORE UPDATE ON px_events BEGIN SELECT RAISE(FAIL, 'cut short'); END");
  expect(() => new Praxis(a.d as unknown as Db)).toThrow(/cut short/);
  a.d.exec("DROP TRIGGER cut");
  expect(new Praxis(a.d as unknown as Db).notes(i).map((n) => n.text)).toEqual(["plain"]);
  expect(held(a.d)).not.toContain("a secret");
});
