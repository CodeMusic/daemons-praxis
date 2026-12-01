import { describe, expect, it } from "vitest";
import {
  checkForm, checkType, COMPONENTS, levelOf, makeLevel, makeTenancy, resolve, retype, reword, rootOf, RUN_MODES, saveType,
  STARTER_TYPES, statesInUse, tenancies, TYPES, types, type Form,
} from "../src/index.js";
import { ENGINES, replica, Wall } from "./helpers.js";

// E-35 (the user, 2026-11-30): TYPES first. A type names what its item is called, picks or writes its states, its levels
// and its run mode; a TENANCY is made from it, its words and run mode inherited down and changed at any level.
const RECIPES: Form = {
  name: "recipe-management", version: 1,
  tenancy: { type: "Recipe Management", levels: ["Kitchen", "Collection", "Month"], mode: "hybrid", components: ["board", "points"] },
  kinds: {
    recipe: {
      title: "Recipe", prefix: "RECIPE", points: 3,
      states: [{ name: "idea", phase: "open", title: "Idea" }, { name: "cooking", phase: "doing", title: "Cooking" },
               { name: "tested", phase: "done", title: "Tested" }, { name: "retired", phase: "aside", title: "Retired" }],
      fields: { serves: { type: "number", title: "Serves" } },
    },
  },
};

describe("the tenancy block", () => {
  it("leaves a form without one as it was", () => {
    const { tenancy: _t, ...plain } = RECIPES;
    expect(checkForm(plain)).toEqual([]);
    expect(checkType(plain)).toContain("a type needs a tenancy block");
    expect(checkType(RECIPES)).toEqual([]);
  });

  it("checks levels, mode, components and the words it overrides", () => {
    const bad = (t: object) => checkForm({ ...RECIPES, tenancy: { ...RECIPES.tenancy!, ...t } });
    expect(bad({ levels: [] }).join()).toMatch(/levels/);
    expect(bad({ levels: ["a", "b", "c", "d", "e", "f", "g"] }).join()).toMatch(/levels/);
    expect(bad({ mode: "robot" }).join()).toMatch(/human, hybrid, ai/);
    expect(bad({ components: ["fax"] }).join()).toMatch(/component/);
    expect(bad({ own: { words: { kinds: { soup: "Soup" } } } }).join()).toMatch(/no kind soup/);
    expect(bad({ own: { words: { states: { recipe: { boiling: "Boiling" } } } } }).join()).toMatch(/no state boiling/);
    expect(RUN_MODES).toEqual(["human", "hybrid", "ai"]);
    expect(COMPONENTS).toContain("parallax");
  });

  it("resolves words and mode over a base, keeping the overrides", () => {
    const r = resolve(RECIPES, { mode: "ai", words: { kinds: { recipe: "Dish" }, states: { recipe: { cooking: "On the stove" } } } });
    expect(r.kinds.recipe.title).toBe("Dish");
    expect(r.kinds.recipe.states.find((s) => s.name === "cooking")!.title).toBe("On the stove");
    expect(r.tenancy!.mode).toBe("ai");
    expect(r.tenancy!.own!.mode).toBe("ai");
    expect(RECIPES.kinds.recipe.title).toBe("Recipe");                    // the base is not touched
  });
});

describe.each(ENGINES)("tenancies on %s", (_, make) => {
  const fresh = () => {
    const px = replica(make, "hub", new Wall(), 0, "person:admin");
    const kitchen = makeTenancy(px, RECIPES, { title: "Our kitchen", prefix: "KIT" });
    const dinners = makeLevel(px, kitchen, { title: "Weeknight dinners", prefix: "DIN" });
    const month = makeLevel(px, dinners, { title: "This month", prefix: "MON" });
    return { px, kitchen, dinners, month };
  };

  it("is a tree of spaces, two levels under its root, each with the type's words", () => {
    const { px, kitchen, dinners, month } = fresh();
    expect(tenancies(px).map((s) => s.id)).toEqual([kitchen]);
    expect([levelOf(px, kitchen), levelOf(px, dinners), levelOf(px, month)]).toEqual([0, 1, 2]);
    expect(rootOf(px, month)).toBe(kitchen);
    expect(px.space(month)!.form!.kinds.recipe.title).toBe("Recipe");
    expect(px.space(month)!.form!.tenancy!.mode).toBe("hybrid");
  });

  it("refuses a level past the type's levels, naming them", () => {
    const { px, month } = fresh();
    expect(() => makeLevel(px, month, { title: "Too deep" })).toThrow(/Kitchen, Collection, Month/);
  });

  it("carries a reword down, and not up", () => {
    const { px, kitchen, dinners, month } = fresh();
    reword(px, dinners, { mode: "ai", words: { states: { recipe: { cooking: "On the stove" } } } });
    const title = (s: string) => px.space(s)!.form!.kinds.recipe.states.find((x) => x.name === "cooking")!.title;
    expect([title(kitchen), title(dinners), title(month)]).toEqual(["Cooking", "On the stove", "On the stove"]);
    expect(px.space(month)!.form!.tenancy!.mode).toBe("ai");
    expect(px.space(kitchen)!.form!.tenancy!.mode).toBe("hybrid");
  });

  it("keeps a middle level's own words when the root is changed", () => {
    const { px, kitchen, dinners, month } = fresh();
    reword(px, dinners, { words: { kinds: { recipe: "Dish" } } });
    reword(px, kitchen, { mode: "human" });
    const next = structuredClone(RECIPES);
    next.version = 2;
    next.kinds.recipe.states.push({ name: "shared", phase: "done", title: "Shared" });
    retype(px, kitchen, next);
    expect(px.space(month)!.form!.kinds.recipe.title).toBe("Dish");
    expect(px.space(month)!.form!.kinds.recipe.states.map((s) => s.name)).toContain("shared");
    expect(px.space(month)!.form!.tenancy!.mode).toBe("human");
    expect(px.space(kitchen)!.form!.version).toBe(2);
  });

  it("refuses to drop a state an item still uses", () => {
    const { px, kitchen, month } = fresh();
    const soup = px.make(month, "recipe", { title: "Lentil soup", serves: 6 });
    px.state(soup, "cooking");
    const next = structuredClone(RECIPES);
    next.version = 2;
    next.kinds.recipe.states = next.kinds.recipe.states.filter((s) => s.name !== "cooking");
    expect(() => retype(px, kitchen, next)).toThrow(/cooking/);
  });

  it("makes items at any level, read in that level's words", () => {
    const { px, dinners } = fresh();
    reword(px, dinners, { words: { states: { recipe: { tested: "A keeper" } } } });
    const soup = px.make(dinners, "recipe", { title: "Lentil soup" });
    px.state(soup, "tested");
    expect(px.item(soup)!.phase).toBe("done");
    expect(px.space(dinners)!.form!.kinds.recipe.states.find((s) => s.name === px.item(soup)!.state)!.title).toBe("A keeper");
  });

  it("keeps types as items, one per name, rewritten when saved again", () => {
    const px = replica(make, "hub", new Wall(), 0, "person:admin");
    const shelf = px.makeSpace({ title: "Types", prefix: "TYPE", form: TYPES });
    const a = saveType(px, shelf, RECIPES);
    const b = saveType(px, shelf, { ...RECIPES, version: 2 });
    expect(b).toBe(a);
    expect(types(px, shelf).map((t) => [t.tenancy!.type, t.version])).toEqual([["Recipe Management", 2]]);
    expect(() => saveType(px, shelf, { ...RECIPES, tenancy: undefined })).toThrow(/tenancy/);
  });
});

describe("the starter types and the states in use", () => {
  it("are every one a type", () => {
    expect(STARTER_TYPES.map((t) => t.tenancy!.type)).toEqual(["Software Tickets", "Life Management", "Company", "Collections",
      "Recipe Management", "Integration Work: Enlightening Shadows"]);
    for (const t of STARTER_TYPES) expect(checkType(t), t.name).toEqual([]);
  });

  it("are listed by phase, the most used first, counted once a type", () => {
    const twice: Form = { ...RECIPES, name: "other", kinds: { ...RECIPES.kinds, dish: RECIPES.kinds.recipe } };
    const used = statesInUse([RECIPES, twice]);
    expect(used.map((s) => s.phase)).toEqual([...used.map((s) => s.phase)].sort((a, b) =>
      ["open", "doing", "done", "aside"].indexOf(a) - ["open", "doing", "done", "aside"].indexOf(b)));
    expect(used.find((s) => s.name === "cooking")!.count).toBe(2);
    expect(used.find((s) => s.name === "cooking")!.title).toBe("Cooking");
  });
});
