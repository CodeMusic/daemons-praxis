// C-429: PRAXIS runs on the phone too (C-111) -- no node:*, no fs, and nothing imported from the companion.
// FORMS (PROJECTS.md 4.2): a space is made from one, and a form is data, not code -- the KINDS a space holds, each with
// its FIELDS and STATES, and the views, rules and rewards (kept as they are here; C-430 and after read them). A space
// keeps its form as a field of its own, so taking a newer version is an event like any other.

import { HASH } from "./ids.js";

export const PHASES = ["open", "doing", "done", "aside"] as const;   // a state is one of four -- never "failed"
export type Phase = typeof PHASES[number];

export const FIELD_TYPES = ["text", "long", "number", "date", "duration", "rating", "choice", "item", "blob",
  "virtue", "centre", "feeling"] as const;
export type FieldType = typeof FIELD_TYPES[number];

export interface FieldDef { type: FieldType; title?: string; choices?: string[] }
export interface StateDef { name: string; phase: Phase; title?: string }
export interface KindDef {
  title: string;
  points?: number;                    // ARETE for finishing one, unless the item carries its own
  prefix?: string;                    // C-430: its items numbered on their own, under this prefix (STEP-17); without
                                      // one, a kind shares its space's numbers (LIFE-12). Kinds with one prefix share it.
  virtue?: string;
  states: StateDef[];                 // the first is where a new item starts
  fields?: Record<string, FieldDef>;
}
export interface Form {
  name: string;
  version: number;
  kinds: Record<string, KindDef>;
  views?: unknown[];
  rules?: unknown[];
  rewards?: unknown;
  tenancy?: TenancyDef;               // E-35: a form that is a TYPE, and every space of a tenancy made from one
}

// E-35 (the user, 2026-11-30): a TYPE of management names what its item is called, its states, its levels and its RUN
// MODE -- who holds the carrying seats and who the seeing ones. Words and mode are inherited down a tenancy's levels and
// may be changed at any of them (OWN); structure only at its root (tenancy.ts). All names DRAFT.
export const RUN_MODES = ["human", "hybrid", "ai"] as const;
export type RunMode = typeof RUN_MODES[number];
/** the parts a type switches on */
export const COMPONENTS = ["board", "calendar", "points", "breath", "parallax", "reviews"] as const;
export type Component = typeof COMPONENTS[number];
/** E-33: the things every type has a word for, beside its kinds, states and levels: an item of any kind, an item inside an
 *  item, a line of its checklist, a cycle of work, and what "kind" itself is called */
export const TERMS = ["item", "part", "line", "cycle", "kind"] as const;
export type Terms = Partial<Record<typeof TERMS[number], string>>;
/** words a level calls things by: a kind's title, a state's title, the levels' names below it, and its TERMS */
export interface Words { kinds?: Record<string, string>; states?: Record<string, Record<string, string>>; levels?: string[]; terms?: Terms }
/** what one space of a tenancy changed for itself and every space under it */
export interface Own { words?: Words; mode?: RunMode }
export interface TenancyDef {
  type: string;                       // the type's name as people read it: Recipe Management
  levels: string[];                   // what each depth of space is called, the root first: Kitchen, Collection, Month
  mode: RunMode;
  components: string[];
  terms?: Terms;                      // E-33: its words for TERMS; one it does not name is the app's to call
  own?: Own;                          // this space's own words and mode, kept so a change above can be carried down again
}
/** the most levels a type may have */
export const LEVELS_MOST = 6;

/** the columns every item has, which the engine indexes; a kind's own fields are everything else */
export const CORE = ["title", "short", "state", "parent", "position", "points", "virtue", "due", "archived", "handle"] as const;
/** the most a device shows of a title */
export const SHORT = 40;
/** E-33: the ways one SPACE names another: the spaces placed under it from other trees (tenancy.ts), its PARALLAX relations,
 *  and the meetings held on one, each a link to the relation's own link (parallax.ts) */
export const SPACE_LINKS = ["holds", "parallax", "meeting"] as const;
/** the ways one item names another (a parent is not one: it is a field, so an item has one) */
export const LINK_TYPES = ["blocks", "follows", "relates", "made-from", "tag", "check"] as const;

const NAME = /^[\w.:@-]{1,64}$/;
/** what a handle's prefix may be: LIFE, T, STEP */
export const PREFIX = /^[A-Z][A-Z0-9]{0,9}$/;

/** what is wrong with a form, or [] when nothing is */
export function checkForm(f: unknown): string[] {
  const out: string[] = [];
  const form = f as Form;
  if (typeof form !== "object" || form === null) return ["a form is an object"];
  if (typeof form.name !== "string" || !form.name) out.push("a form needs a name");
  if (!Number.isInteger(form.version)) out.push("a form needs a whole-number version");
  if (typeof form.kinds !== "object" || form.kinds === null || !Object.keys(form.kinds).length) return [...out, "a form needs kinds"];
  for (const [k, kind] of Object.entries(form.kinds)) {
    if (!NAME.test(k) || k === "space") out.push(`kind "${k}" cannot be a kind's name`);
    if (typeof kind.title !== "string") out.push(`kind ${k} needs a title`);
    if (kind.points !== undefined && !(Number.isInteger(kind.points) && kind.points >= 0)) out.push(`kind ${k}'s points are a whole number`);
    if (kind.prefix !== undefined && !PREFIX.test(kind.prefix)) out.push(`kind ${k}'s prefix is a handle's prefix (STEP)`);
    if (!Array.isArray(kind.states) || !kind.states.length) out.push(`kind ${k} needs states`);
    else {
      const names = new Set<string>();
      for (const s of kind.states) {
        if (!NAME.test(s.name) || names.has(s.name)) out.push(`kind ${k}: state "${s.name}" is not a name, or is twice`);
        names.add(s.name);
        if (!PHASES.includes(s.phase)) out.push(`kind ${k}: state ${s.name}'s phase is one of ${PHASES.join(", ")}`);
      }
    }
    for (const [name, fd] of Object.entries(kind.fields ?? {})) {
      if (!NAME.test(name) || (CORE as readonly string[]).includes(name) || name === "kind") out.push(`kind ${k}: "${name}" cannot be a field's name`);
      if (!FIELD_TYPES.includes(fd.type)) out.push(`kind ${k}: field ${name}'s type is one of ${FIELD_TYPES.join(", ")}`);
      if (fd.type === "choice" && !(Array.isArray(fd.choices) && fd.choices.length)) out.push(`kind ${k}: field ${name} needs choices`);
    }
  }
  if (form.tenancy !== undefined) out.push(...checkTenancy(form));
  return out;
}

function checkTenancy(form: Form): string[] {
  const t = form.tenancy as TenancyDef, out: string[] = [];
  if (typeof t !== "object" || t === null) return ["a tenancy block is an object"];
  if (typeof t.type !== "string" || !t.type.trim()) out.push("a type needs a name");
  const levelsOk = (l: unknown) => Array.isArray(l) && l.length >= 1 && l.length <= LEVELS_MOST && l.every((x) => typeof x === "string" && x.trim());
  if (!levelsOk(t.levels)) out.push(`a type's levels are 1 to ${LEVELS_MOST} names`);
  if (!RUN_MODES.includes(t.mode)) out.push(`a run mode is one of ${RUN_MODES.join(", ")}`);
  if (!Array.isArray(t.components) || t.components.some((c) => !(COMPONENTS as readonly string[]).includes(c)))
    out.push(`a component is one of ${COMPONENTS.join(", ")}`);
  out.push(...checkTerms(t.terms));
  const own = t.own;
  if (own !== undefined) {
    if (own.mode !== undefined && !RUN_MODES.includes(own.mode)) out.push(`a run mode is one of ${RUN_MODES.join(", ")}`);
    const w = own.words ?? {};
    out.push(...checkWords(form, w));
    if (w.levels !== undefined && !levelsOk(w.levels)) out.push(`a type's levels are 1 to ${LEVELS_MOST} names`);
  }
  return out;
}

function checkTerms(terms: unknown): string[] {
  if (terms === undefined) return [];
  if (typeof terms !== "object" || terms === null) return ["the terms are an object"];
  return Object.entries(terms).filter(([t, word]) => !(TERMS as readonly string[]).includes(t) || typeof word !== "string" || !word.trim())
    .map(([t]) => `term ${t} is a name for one of ${TERMS.join(", ")}`);
}

/** what is wrong with words for a form's kinds and states, and its terms, or [] when nothing is */
export function checkWords(form: Form, w: Words): string[] {
  const out = checkTerms(w.terms);
  for (const [k, title] of Object.entries(w.kinds ?? {})) {
    if (!form.kinds?.[k]) out.push(`the words name no kind ${k}`);
    if (typeof title !== "string" || !title.trim()) out.push(`kind ${k}'s word is a name`);
  }
  for (const [k, states] of Object.entries(w.states ?? {})) {
    const kind = form.kinds?.[k];
    if (!kind) { out.push(`the words name no kind ${k}`); continue; }
    for (const [st, title] of Object.entries(states ?? {})) {
      if (!kind.states?.some((x) => x.name === st)) out.push(`kind ${k} has no state ${st}`);
      if (typeof title !== "string" || !title.trim()) out.push(`state ${st}'s word is a name`);
    }
  }
  return out;
}

/** what is wrong with a value for a field of this type, or null when nothing is */
export function checkValue(fd: FieldDef, v: unknown): string | null {
  if (v === null) return null;                                              // emptied
  switch (fd.type) {
    case "number": case "duration": return typeof v === "number" && Number.isFinite(v) ? null : "a number";
    case "rating": return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 5 ? null : "a rating, 0 to 5";
    case "choice": return typeof v === "string" && fd.choices!.includes(v) ? null : `one of ${fd.choices!.join(", ")}`;
    case "date": return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? null : "a date, YYYY-MM-DD";
    case "blob": return typeof v === "string" && HASH.test(v) ? null : "a blob's SHA-256, as hex (blobs.ts)";   // C-431
    default: return typeof v === "string" ? null : "text";
  }
}
