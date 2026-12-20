// E-35: PRAXIS runs on the phone too (C-111) -- no node:*, no fs, and nothing imported from the companion.
// TYPES and TENANCIES (the user, 2026-11-29 and 2026-11-30; companion docs/PROJECTS.md 14). The first layer is the TYPE
// of management -- Project, Life, Recipe -- not a list of projects. A type is a FORM with a tenancy block: what its item
// is called (a kind's title), its states (each in one of the four phases), what each level of space is called, its RUN
// MODE and the parts it switches on. A TENANCY is a tree of spaces made from one type:
//
//   inherited    a space under another takes its form, words and mode as they stand there
//   own words    any level may call a kind or a state by another word, or set another run mode, for itself and every
//                space under it (reword); it keeps them as `tenancy.own`, so a change above is carried down again
//                without losing them
//   structure    kinds, states and fields change only at the root (retype), and never drop one an item still uses
//
//   two trees    E-33: a space may also be PLACED under a space of another tree (a person in a company, and at the top of
//                their own life), each tree reading it in its own words. It stays one space, in the tree it was made in
//
// Each space holds its form RESOLVED (the engine checks items against the whole form), so the phone, the hub and the
// site read a space alike. Nothing here changes the event format: a form is a value, and a build that does not know the
// tenancy block keeps and folds it as it is.

import type { By, Praxis, Reach, Space } from "./engine.js";
import { checkForm, checkWords, PHASES, type Form, type Own, type Phase, type Words } from "./form.js";

/** what is wrong with a form as a TYPE, or [] when nothing is */
export function checkType(f: Form): string[] {
  const out = checkForm(f);
  if (!f || typeof f !== "object" || f.tenancy === undefined) out.push("a type needs a tenancy block");
  return out;
}

const mustType = (f: Form) => {
  const problems = checkType(f);
  if (problems.length) throw new Error(`the type: ${problems.join("; ")}`);
};

/** a base form with a space's own words and mode laid over it; the base is left as it was */
export function resolve(base: Form, own?: Own): Form {
  const f = structuredClone(base);
  if (!f.tenancy) throw new Error("only a type's form is resolved");
  delete f.tenancy.own;
  if (!own || (own.mode === undefined && own.words === undefined)) return f;
  f.tenancy.own = structuredClone(own);
  if (own.mode !== undefined) f.tenancy.mode = own.mode;
  if (own.words?.levels !== undefined) f.tenancy.levels = [...own.words.levels];
  return lay(f, own.words ?? {});
}

/** words laid over a form (changed in place) for the kinds, states and terms it has */
function lay(f: Form, w: Words): Form {
  for (const [k, title] of Object.entries(w.kinds ?? {})) if (f.kinds[k]) f.kinds[k].title = title;
  for (const [k, states] of Object.entries(w.states ?? {}))
    for (const s of f.kinds[k]?.states ?? []) if (states[s.name] !== undefined) s.title = states[s.name];
  if (w.terms !== undefined && f.tenancy) f.tenancy.terms = { ...f.tenancy.terms, ...w.terms };
  return f;
}

const live = (px: Praxis) => px.spaces().filter((s) => !s.archived);
const typed = (s: Space | null): s is Space & { form: Form } => !!s?.form?.tenancy;
const children = (px: Praxis, id: string) => live(px).filter((s) => s.parent === id && typed(s));

/** the roots of every tenancy this replica holds */
export function tenancies(px: Praxis): Space[] {
  return live(px).filter((s) => typed(s) && !typed(s.parent ? px.space(s.parent) : null));
}

/** a space's depth in its tenancy: 0 at the root */
export function levelOf(px: Praxis, space: string): number {
  let n = 0;
  for (let s = px.space(space), seen = new Set<string>(); s?.parent && typed(px.space(s.parent)) && !seen.has(s.id); n++) {
    seen.add(s.id);
    s = px.space(s.parent);
  }
  return n;
}

/** the root of the tenancy a space is in */
export function rootOf(px: Praxis, space: string): string {
  let s = px.space(space);
  if (!typed(s)) throw new Error(`${space} is not in a tenancy`);
  for (const seen = new Set<string>(); s.parent && typed(px.space(s.parent)) && !seen.has(s.id);) {
    seen.add(s.id);
    s = px.space(s.parent)!;
  }
  return s.id;
}

/** a TENANCY made from a type: its root space */
export function makeTenancy(px: Praxis, type: Form, o: { title: string; prefix?: string; reach?: Reach } & By): string {
  mustType(type);
  return px.makeSpace({ title: o.title, prefix: o.prefix, reach: o.reach, form: resolve(type), actor: o.actor });
}

/** a level under a space of a tenancy, inheriting its form, words and mode; refused past the type's levels */
export function makeLevel(px: Praxis, parent: string, o: { title: string; prefix?: string } & By): string {
  const p = px.space(parent);
  if (!typed(p)) throw new Error(`${parent} is not in a tenancy`);
  const levels = p.form.tenancy!.levels;
  if (levelOf(px, parent) + 1 >= levels.length)
    throw new Error(`${p.form.tenancy!.type} has ${levels.length} levels (${levels.join(", ")}); ${p.title} is the last`);
  return px.makeSpace({ title: o.title, prefix: o.prefix, reach: p.reach, parent, form: resolve(p.form), actor: o.actor });
}

/** the form a space's parent hands down: the parent's own, resolved (or, at the root, the type it stands on) */
function baseOf(px: Praxis, s: Space & { form: Form }): Form {
  const p = s.parent ? px.space(s.parent) : null;
  return typed(p) ? p.form : resolve(s.form);        // at the root, its form without its own words is the type
}

/** a space's own words and run mode, carried down to every space under it */
export function reword(px: Praxis, space: string, own: Own, o: By = {}) {
  const s = px.space(space);
  if (!typed(s)) throw new Error(`${space} is not in a tenancy`);
  const base = baseOf(px, s);
  if (own.words?.levels !== undefined && own.words.levels.length !== base.tenancy!.levels.length)
    throw new Error(`the levels are renamed, not added or taken away: ${base.tenancy!.levels.length} names`);
  const next = resolve(base, own);
  const problems = checkForm(next);
  if (problems.length) throw new Error(`the words: ${problems.join("; ")}`);
  px.transaction(() => { px.adopt(space, next, o); carry(px, space, o); });
}

/** a new structure for a tenancy, at its root -- carried to every space, each keeping its own words */
export function retype(px: Praxis, root: string, type: Form, o: By = {}) {
  mustType(type);
  const r = px.space(root);
  if (!typed(r)) throw new Error(`${root} is not in a tenancy`);
  if (rootOf(px, root) !== root) throw new Error("a tenancy's kinds and states change at its root");
  const all = [root, ...under(px, root)];
  for (const id of all) for (const it of px.items(id))
    if (it.space === id && (!type.kinds[it.kind] || (it.state !== null && !type.kinds[it.kind].states.some((x) => x.name === it.state))))
      throw new Error(`${it.handle} is a ${it.kind} in state ${it.state}, which the type would no longer have`);
  const next = resolve(type, r.form.tenancy!.own);
  const problems = checkForm(next);
  if (problems.length) throw new Error(`the type with ${r.title}'s words: ${problems.join("; ")}`);
  px.transaction(() => { px.adopt(root, next, o); carry(px, root, o); });
}

/** every space under one, nearest first */
function under(px: Praxis, id: string): string[] {
  const out: string[] = [];
  for (let at = [id]; at.length;) {
    at = at.flatMap((x) => children(px, x).map((c) => c.id));
    out.push(...at);
  }
  return out;
}

/** each space under one re-resolved over its parent, keeping its own words */
function carry(px: Praxis, from: string, o: By) {
  for (const c of children(px, from)) {
    const p = px.space(from)!.form!;
    px.adopt(c.id, resolve(p, c.form!.tenancy!.own), o);
    carry(px, c.id, o);
  }
}

// ---- E-33: a space in two trees

/** a space placed under another from a different tree, and that tree's words for it */
export interface Placed { link: string; space: string; under: string; words: PlaceWords | null }
export type PlaceWords = Omit<Words, "levels">;

/** every standing placing, the earliest of any made twice, leaving out spaces this replica has not or has archived */
function placings(px: Praxis): Placed[] {
  const out = new Map<string, Placed>();
  const here = new Set(live(px).map((s) => s.id));
  for (const l of px.spaceLinks("holds")) {
    const key = `${l.item} ${l.to}`;
    if (!l.gone && here.has(l.item) && here.has(l.to) && !out.has(key))
      out.set(key, { link: l.id, space: l.to, under: l.item, words: (l.fields.words as PlaceWords | null | undefined) ?? null });
  }
  return [...out.values()];
}

/** the spaces placed under a space from other trees */
export function placed(px: Praxis, under: string): Placed[] { return placings(px).filter((p) => p.under === under); }

/** the spaces straight above one: where it was made, then each it is placed under, with that placing */
function ups(px: Praxis, all: Placed[], id: string): { to: string; by: Placed | null }[] {
  const parent = px.space(id)?.parent;
  return [...(parent ? [{ to: parent, by: null }] : []), ...all.filter((p) => p.space === id).map((p) => ({ to: p.under, by: p }))];
}

/** every space above one, in its own tree and any it is placed in: what it reports to */
export function above(px: Praxis, space: string): Set<string> {
  const all = placings(px), out = new Set<string>();
  for (const at = [space]; at.length;)
    for (const { to } of ups(px, all, at.pop()!)) if (!out.has(to)) { out.add(to); at.push(to); }
  return out;
}

/** the top of the tree a space was made in */
function topOf(px: Praxis, id: string): string {
  const seen = new Set([id]);
  for (let up = px.space(id)?.parent; up && px.space(up) && !seen.has(up); up = px.space(up)!.parent) { id = up; seen.add(up); }
  return id;
}

/** a space PLACED under a space of another tree too, read there in that tree's words (`words`; none given keeps what it
 *  had, null empties them). The placing is kept by the space it is placed under. Returns its link's id. */
export function place(px: Praxis, space: string, under: string, o: { words?: PlaceWords | null } & By = {}): string {
  const s = px.space(space);
  if (!s?.form) throw new Error(`no space ${space}`);
  if (!px.space(under)) throw new Error(`no space ${under}`);
  if (space === under || above(px, under).has(space)) throw new Error(`${s.title} cannot be placed under itself`);
  if (s.parent === under) throw new Error(`${s.title} is there already: it was made there`);
  if (topOf(px, space) === topOf(px, under)) throw new Error(`${s.title} is in that tree already: a placing is in another`);
  if (o.words) {
    const problems = checkWords(s.form, o.words);
    if ("levels" in o.words) problems.push("a placing renames no levels");
    if (problems.length) throw new Error(`the words: ${problems.join("; ")}`);
  }
  return px.transaction(() => {
    const had = placed(px, under).find((p) => p.space === space);
    const link = had?.link ?? px.linkSpace(under, "holds", space, o);
    if (o.words !== undefined) px.setLink(link, "words", o.words, o);
    return link;
  });
}

/** a space taken out of a tree it was placed in; it stays where it was made */
export function takeOut(px: Praxis, space: string, under: string, o: By = {}) {
  const had = px.links(under, "holds").filter((l) => l.to === space);
  if (!had.length) throw new Error(`${px.space(space)?.title ?? space} is not placed there`);
  px.transaction(() => { for (const l of had) px.unlink(l.id, o); });
}

/** the trees a space sits in, its own first: the space it is under there (null at the top), that tree's root, and the
 *  link when it is placed there itself. A placing under a space that is placed in turn is in that tree as well. */
export function treesOf(px: Praxis, space: string): { parent: string | null; root: string; link: string | null }[] {
  const s = px.space(space);
  if (!s) throw new Error(`no space ${space}`);
  const all = placings(px);
  const roots = (from: string) => {
    const out: string[] = [], seen = new Set([space]);
    const walk = (id: string) => {
      if (seen.has(id) || !px.space(id)) return;
      seen.add(id);
      const parent = px.space(id)!.parent;
      if (!parent || !px.space(parent)) out.push(id);
      for (const { to } of ups(px, all, id)) walk(to);
    };
    walk(from);
    return out;
  };
  const own = s.parent ? roots(s.parent) : [];
  return [...(own.length ? own : [topOf(px, space)]).map((root) => ({ parent: s.parent, root, link: null })),
    ...all.filter((p) => p.space === space).flatMap((p) => roots(p.under).map((root) => ({ parent: p.under, root, link: p.link })))];
}

/** a space's form as it is read under one above it: in the words of each placing on the shortest way up, the furthest
 *  up having the last word */
export function readIn(px: Praxis, space: string, under: string): Form {
  const all = placings(px), from = new Map<string, { below: string; by: Placed | null }>();
  for (const at = [space]; at.length && !from.has(under);) {
    const below = at.shift()!;
    for (const { to, by } of ups(px, all, below)) if (to !== space && !from.has(to)) { from.set(to, { below, by }); at.push(to); }
  }
  const form = px.space(space)?.form;
  if (!form || !from.has(under))
    throw new Error(`${px.space(space)?.title ?? space} is not in the tree under ${px.space(under)?.title ?? under}`);
  const words: PlaceWords[] = [];
  for (let at = under; at !== space; at = from.get(at)!.below) words.unshift(from.get(at)!.by?.words ?? {});
  return words.reduce(lay, structuredClone(form));
}

// ---- the types kept, each an item, so a type has its history and syncs like anything else

/** the form of the space types are kept in */
export const TYPES: Form = {
  name: "types",
  version: 1,
  kinds: {
    type: {
      title: "Type",
      states: [{ name: "kept", phase: "doing" }, { name: "retired", phase: "aside" }],
      fields: { form: { type: "long", title: "the type, as a form (JSON)" } },
    },
  },
};

const formOf = (v: unknown): Form | null => {
  try { const f = JSON.parse(String(v)) as Form; return checkType(f).length ? null : f; } catch { return null; }
};

/** a type kept in a TYPES space: a type of the same name is rewritten, never kept twice. Returns its item's id. */
export function saveType(px: Praxis, space: string, type: Form, o: By = {}): string {
  mustType(type);
  const name = type.tenancy!.type.trim();
  const had = px.items(space, { kind: "type" }).find((it) => formOf(it.fields.form)?.tenancy!.type.trim() === name);
  const json = JSON.stringify(type);
  return px.transaction(() => {
    if (had) {
      if (had.title !== name) px.set(had.id, "title", name, o);
      if (had.fields.form !== json) px.set(had.id, "form", json, o);
      if (had.state !== "kept") px.state(had.id, "kept", o);
      return had.id;
    }
    return px.make(space, "type", { title: name, form: json }, o);
  });
}

/** the types kept in a space, by name */
export function types(px: Praxis, space: string): Form[] {
  return px.items(space, { kind: "type", phase: "doing" }).map((it) => formOf(it.fields.form)).filter((f): f is Form => !!f)
    .sort((a, b) => a.tenancy!.type.localeCompare(b.tenancy!.type));
}

/** every state any of these forms uses, by phase and then the most used: what a new type's states are picked from */
export function statesInUse(forms: Form[]): { name: string; title: string; phase: Phase; count: number }[] {
  const seen = new Map<string, { name: string; title: string; phase: Phase; count: number }>();
  for (const f of forms) {
    const once = new Set<string>();
    for (const k of Object.values(f.kinds ?? {})) for (const s of k.states ?? []) {
      const key = `${s.phase}:${s.name}`;
      if (once.has(key)) continue;
      once.add(key);
      const had = seen.get(key);
      if (had) had.count++;
      else seen.set(key, { name: s.name, title: s.title ?? s.name, phase: s.phase, count: 1 });
    }
  }
  return [...seen.values()].sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase) || b.count - a.count ||
    a.title.localeCompare(b.title));
}

// ---- the types offered at first (companion docs/PROJECTS.md 14; every word DRAFT, for the user to change)

const st = (name: string, phase: Phase, title: string) => ({ name, phase, title });

export const STARTER_TYPES: Form[] = [
  {
    name: "software-tickets", version: 1,
    tenancy: { type: "Software Tickets", levels: ["Product", "Quest"], mode: "hybrid", components: ["board", "calendar", "points", "breath", "reviews"],
      // the house's own ladder (T-669, T-710, T-897)
      terms: { item: "Challenge", part: "Waystep", line: "Step", cycle: "Cycle", kind: "Kind" } },
    kinds: {
      job: { title: "Job", prefix: "JOB", points: 5, fields: { description: { type: "long", title: "Description" } },
        states: [st("backlog", "open", "Backlog"), st("ready", "open", "Ready for Development"), st("in-progress", "doing", "In progress"),
                 st("review", "doing", "Code Review"), st("closed", "done", "Closed"), st("superseded", "aside", "Superseded")] },
      bug: { title: "Bug", prefix: "BUG", points: 3, fields: { description: { type: "long", title: "Description" } },
        states: [st("backlog", "open", "Backlog"), st("in-progress", "doing", "In progress"), st("closed", "done", "Closed"),
                 st("superseded", "aside", "Superseded")] },
    },
  },
  {
    name: "life-management", version: 1,
    tenancy: { type: "Life Management", levels: ["Person", "Area of life", "Five-year plan", "This week"], mode: "human", components: ["calendar", "points", "reviews"] },
    kinds: {
      goal: { title: "Goal", points: 20, states: [st("open", "open", "Someday"), st("doing", "doing", "Under way"), st("done", "done", "Reached"), st("aside", "aside", "Set aside")] },
      step: { title: "Step", points: 1, states: [st("open", "open", "To do"), st("doing", "doing", "Doing"), st("done", "done", "Done"), st("aside", "aside", "Set aside")] },
      habit: { title: "Habit", points: 2, states: [st("open", "open", "Starting"), st("doing", "doing", "Keeping"), st("aside", "aside", "Resting")] },
    },
  },
  {
    name: "company", version: 1,
    tenancy: { type: "Company", levels: ["Company", "Function", "Team", "Project"], mode: "hybrid", components: ["board", "calendar", "points", "breath", "parallax", "reviews"] },
    kinds: {
      initiative: { title: "Initiative", points: 20, states: [st("proposed", "open", "Proposed"), st("running", "doing", "Running"), st("landed", "done", "Landed"), st("stopped", "aside", "Stopped")] },
      task: { title: "Task", points: 3, states: [st("open", "open", "Open"), st("doing", "doing", "Doing"), st("done", "done", "Done"), st("aside", "aside", "Set aside")] },
      routine: { title: "Routine", fields: { trigger: { type: "text", title: "Trigger" }, done_when: { type: "text", title: "Done when" }, watched_by: { type: "text", title: "Watched by" } },
        states: [st("draft", "open", "Draft"), st("running", "doing", "Running"), st("stopped", "aside", "Stopped")] },
    },
  },
  {
    name: "collections", version: 1,
    tenancy: { type: "Collections", levels: ["Collection", "Shelf"], mode: "human", components: ["board"] },
    kinds: {
      entry: { title: "Entry", fields: { link: { type: "text", title: "Link" }, rating: { type: "rating", title: "Rating" } },
        states: [st("wanted", "open", "Wanted"), st("have", "doing", "Have"), st("loved", "done", "Loved"), st("gone", "aside", "Gone")] },
    },
  },
  {
    name: "recipe-management", version: 1,
    tenancy: { type: "Recipe Management", levels: ["Kitchen", "Collection", "Month"], mode: "hybrid", components: ["board", "points"] },
    kinds: {
      recipe: { title: "Recipe", prefix: "RECIPE", points: 3,
        fields: { serves: { type: "number", title: "Serves" }, link: { type: "text", title: "Link" }, method: { type: "long", title: "Method" } },
        states: [st("idea", "open", "Idea"), st("shopping", "doing", "Shopping"), st("cooking", "doing", "Cooking"), st("tested", "done", "Tested"), st("retired", "aside", "Retired")] },
    },
  },
  {
    name: "integration-work", version: 1,
    tenancy: { type: "Integration Work: Enlightening Shadows", levels: ["Person", "The week"], mode: "human", components: ["calendar", "points", "reviews"] },
    kinds: {
      practice: { title: "Practice", points: 2, fields: { noticed: { type: "long", title: "What I noticed" } },
        states: [st("noticed", "open", "Noticed"), st("tending", "doing", "Tending"), st("lit", "done", "Lit"), st("resting", "aside", "Resting")] },
    },
  },
];
