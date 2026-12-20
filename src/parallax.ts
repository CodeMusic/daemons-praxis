// E-33: PRAXIS runs on the phone too (C-111) -- no node:*, no fs, and nothing imported from the companion.
// PARALLAX (the user, 2026-11-29; companion docs/PROJECTS.md 14): a link across the tree, between two spaces that do not
// report to each other, for perspective. It is both the standing relation and the record of every meeting held on it:
//
//   the relation   a "parallax" link between two spaces, the same read from either side. Two made at once are one pair
//   a meeting      a "meeting" link to it, with when it was held and what each side carried home, each a field of its own,
//                  so two sides writing at once both stand
//   released       the relation stops standing; its meetings stay, and are there again if the two are paired again
//   across         a pair one of whose sides has come to report to the other (placed there since, or on another replica at
//                  the same time) does not stand while that is so. Its meetings stay
//   where          kept in whichever of the two spaces reaches fewer (Reach) as it is made, so what was said goes no
//                  further than either

import { REACHES, type By, type Praxis } from "./engine.js";
import { AT } from "./events.js";
import { hlcIso } from "./hlc.js";
import { above } from "./tenancy.js";

export interface Pair {
  id: string;
  between: [string, string];   // the two spaces, in one order on every replica
  met: string | null;          // when they last met
}
export interface Meeting {
  id: string;
  at: string;                         // when it was held: a day, or a time
  home: Record<string, string>;       // what each side carried home, by its space's id
  actor: string;
}

const sides = (l: { item: string; to: string }) => [l.item, l.to].sort() as [string, string];
const same = (a: { item: string; to: string }, b: { item: string; to: string }) => sides(a).join() === sides(b).join();

/** neither of two spaces reports to the other, in any tree */
const across = (px: Praxis, a: string, b: string) => !above(px, a).has(b) && !above(px, b).has(a);

/** a day there is (Date.parse takes 30 February for 2 March), or a time on one */
function isWhen(at: string): boolean {
  const day = at.slice(0, 10), ms = Date.parse(day);
  return (AT.test(at) || at === day) && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(ms) && !Number.isNaN(Date.parse(at)) &&
    new Date(ms).toISOString().startsWith(day);
}

function relation(px: Praxis, id: string) {
  const all = px.spaceLinks("parallax"), l = all.find((x) => x.id === id);
  if (!l) throw new Error(`no PARALLAX ${id}`);
  return { link: l, alike: all.filter((x) => same(x, l)) };
}

/** the standing pairs, the earliest made first: every one, or one space's */
export function pairs(px: Praxis, space?: string): Pair[] {
  const out = new Map<string, Pair>();
  for (const l of px.spaceLinks("parallax")) {
    const between = sides(l), key = between.join();
    if (l.gone || out.has(key) || (space !== undefined && !between.includes(space)) || !across(px, ...between)) continue;
    out.set(key, { id: l.id, between, met: meetings(px, l.id).at(-1)?.at ?? null });
  }
  return [...out.values()];
}

/** two spaces paired; the pair they are already, if they are. Never a space and one it reports to, in any tree. */
export function pair(px: Praxis, a: string, b: string, o: By = {}): string {
  const x = px.space(a), y = px.space(b);
  if (!x || !y) throw new Error(`no space ${x ? b : a}`);
  if (a === b) throw new Error("a space has no PARALLAX with itself");
  if (!across(px, a, b)) throw new Error(`one of ${x.title} and ${y.title} reports to the other: PARALLAX is across the tree`);
  const had = pairs(px, a).find((p) => p.between.includes(b));
  if (had) return had.id;
  const [from, to] = REACHES.indexOf(x.reach) <= REACHES.indexOf(y.reach) ? [a, b] : [b, a];
  return px.linkSpace(from, "parallax", to, o);
}

/** a pair released: it stands no more, and its meetings are kept */
export function release(px: Praxis, id: string, o: By = {}) {
  const standing = relation(px, id).alike.filter((l) => !l.gone);
  px.transaction(() => { for (const l of standing) px.unlink(l.id, o); });
}

/** a meeting held on a standing pair (`at`: now, unless it says); its id */
export function meet(px: Praxis, id: string, o: { at?: string; home?: Record<string, string> } & By = {}): string {
  const { link, alike } = relation(px, id);
  if (alike.every((l) => l.gone)) throw new Error("the pair was released: pair them again first");
  if (!across(px, ...sides(link))) throw new Error("one side reports to the other now: PARALLAX is across the tree");
  if (o.at !== undefined && !isWhen(o.at)) throw new Error("a meeting's at is a day or a time, 2026-12-18T15:00:00Z");
  return px.transaction(() => {
    const m = px.linkSpace(link.item, "meeting", id, o);
    if (o.at !== undefined) px.setLink(m, "at", o.at, o);
    for (const [space, words] of Object.entries(o.home ?? {})) carryHome(px, m, space, words, o);
    return m;
  });
}

/** what one side carried home from a meeting, written or written again */
export function carryHome(px: Praxis, meeting: string, space: string, words: string, o: By = {}) {
  const m = px.spaceLinks("meeting").find((l) => l.id === meeting);
  if (!m) throw new Error(`no meeting ${meeting}`);
  if (!sides(relation(px, m.to).link).includes(space)) throw new Error(`${px.space(space)?.title ?? space} is not a side of it`);
  px.setLink(meeting, `home.${space}`, words, o);
}

/** every meeting the two spaces of a pair have held, oldest first, whichever time they were paired */
export function meetings(px: Praxis, id: string): Meeting[] {
  const { link, alike } = relation(px, id);
  const ids = new Set(alike.map((l) => l.id));
  return px.spaceLinks("meeting").filter((m) => !m.gone && ids.has(m.to)).map((m) => {
    const home: Record<string, string> = {};
    for (const s of sides(link)) { const w = m.fields[`home.${s}`]; if (typeof w === "string" && w) home[s] = w; }
    return { id: m.id, at: typeof m.fields.at === "string" ? m.fields.at : hlcIso(m.hlc), home, actor: m.actor };
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
