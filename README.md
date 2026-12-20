# PRAXIS -- the engine

PRAXIS is the project system under the [DAEMONS companion](https://github.com/CodeMusic/daemons-companion)'s life
management: goals, journals, tending, and any project a person runs. Its points are **ARETE**. The design is the
companion's [`docs/PROJECTS.md`](https://github.com/CodeMusic/daemons-companion/blob/main/docs/PROJECTS.md); this
repository is its section 4, the engine (C-429). It was a package inside the companion until two apps needed it, and it
came out with its history (C-435): the companion and the site EUDAIMONIA each pin it by tag.

It imports **nothing from the companion and no package at all**: it runs on the phone's expo-sqlite and Node's
`node:sqlite` through the same small `Db` interface the companion's Store uses (C-111). `test/portable.test.ts` holds it
to that.

## What it is

- **One append-only log.** Every change is an event, `{ v, id, space, item, op, field?, value?, actor, replica, hlc }`,
  with ops `make set move link unlink state note effort award spend propose accept decline archive`. The tables
  (`px_*`) are a fold of the log and can be rebuilt from it at any time (`rebuild()`).
- **Ids** are UUIDv7s, made anywhere, offline. An id two replicas must make alike (an award, an accepted proposal's
  change) is a UUIDv8 derived from a SHA-256 of what it names. The SHA-256 is plain TypeScript, so the phone and the
  hub derive the same id.
- **A hybrid logical clock** orders every event, so "the later write wins" means the same thing on every replica, and a
  change made after reading another always comes later, even from a slow clock.
- **SPACES, KINDS, STATES, FIELDS and FORMS.** A space is made from a form (data: kinds, each with states in four
  phases, open, doing, done and aside, and typed fields). Taking a newer form is an event.
- **A note can be taken back** (`removeNote(note)`, v0.7.0, E-11): its words leave the tables and the log of every replica that learns
  of it, the one thing that changes the log. A build before v0.7.0 goes on showing it, until it
  is upgraded; a sealed relay keeps the encrypted original, and a backup what it had. Anyone who may change a space may take back any note in it.
- **A note may say when it was written** (`note(item, text, { at })`, v0.3.0), for one brought in from elsewhere: EUDAIMONIA's
  mirror of Redmine keeps each journal's own time this way. A note made here has none; it was written when it was kept.
- **Handles** (`LIFE-12`) are numbered by the space's keeper, provisional (`LIFE-~a3f2`) until then, kept once given. A
  kind with a `prefix` of its own is numbered on its own (`STEP-17`; kinds sharing a prefix share its numbers), and the
  keeper may give an item a chosen number as it is made (`make(..., { number })`), so items brought in from elsewhere
  keep the numbers they had (C-430: GOALS).

## How two replicas merge

| What | Rule |
|---|---|
| a field | the later write wins; every write is kept (`writes()`) and can be set again |
| a long body | the same, and a write that lost to one it never saw is set aside (`versions()`) |
| links, tags, a checklist | added and removed by event id: a concurrent add stands |
| a parent | a field; two moves that make a loop set the later aside (`tree()`) |
| ARETE | awards and spends are entries, summed. An award's id comes from its item and key (`finish:1`), so two replicas that finish one step offline pay once. Undo takes it back, and finishing again pays once. A rule can say what a finish pays (`state(item, "done", { pay })`, under its own cap), and a finish paid nothing is still an entry, so every finish can be read from the ledger (`ledger(space, { since })`, each entry with its item's kind) |
| a proposal | counts only once accepted; an accept anywhere takes it |
| a join | a space joined to another (`join(space, into)`, C-431) is read there: its items numbered by that space's keeper, each keeping every number it had (`handle`, then `handle.<home>`), its ARETE and proposals counted there. Its events stay its own. Two joins that make a loop are read with the loop's earliest-made space as their home |

## Sync

`have()` says what a replica has seen (per space, the latest time from each replica). `missing(have)` is what the
other lacks, and `receive(events)` takes it. `sync(a, b)` runs the exchange both ways over any `Peer`, so the transport
does not matter: HTTP, a relay, Bluetooth, a file carried by hand. `push(from, to)` runs it one way (C-431: a phone that
hosted alone hands what it made to a hub). A space whose reach is `phone` is never sent, and `reaches` narrows the rest.

- **A phone that hosted alone joins a hub and loses nothing.** It pushes its spaces; the hub joins the phone's LIFE to
  its own (`join`), and from then on reads one LIFE, every number and every ARETE kept.
- **A clock set wrong cannot drag the others.** A time more than `AHEAD` (a day, `Options.ahead`) past this replica's
  clock is not taken yet (`Received.ahead`); it is offered again at the next exchange, and taken once the clock catches
  up.
- **Blobs** (`src/blobs.ts`): every binary is kept under its SHA-256, in a `BlobStore` the app provides (a folder, the
  phone's documents, memory). A field of type `blob` names one; `blobs(spaces)` lists every one a replica's spaces name.
  `local(px, store)` makes a Praxis and its store one side of an exchange, and `sync` then moves every blob one side
  names and the other holds, checked against its name before it is kept -- so any replica that holds a blob can serve
  it. Which replicas may exchange which spaces (membership) is still the transport's to decide.

## Sealed spaces

A replica can keep a space's events and blobs **without reading them** (C-434: a relay, a backup in a cloud;
`src/seal.ts`). Each space has a key (`newKey()`). `sealEvent` puts an event's item, op, field, value and actor inside
a box sealed under it, and leaves open only what an exchange needs to say what it has seen: the space, the replica that
wrote it, its time, and its id. The box is bound to that open part, so it cannot be moved to another event.

- **The relay is an ordinary Praxis.** A sealed event is of format `SEALED` (a million), which no build will ever read,
  so every build keeps it, orders it and passes it on as it came, never folding it (the same rule as any newer format).
  A relay needs no code of its own for events, and `keepSealed(store)` keeps sealed blobs as they are given.
- **A keyed replica sees a relay through `sealed(far, { keys, cipher, named })`**: what it sends is sealed first, what
  it is sent is opened. Only the spaces it holds keys of are asked for. An event its key will not open is never taken,
  nor any later one of the same replica in that space, so what it holds is never missing a middle (`unread` counts
  them). `syncSealed(near, far, sealing)` is `sync` through it.
- **Blobs** are sealed under the key of a space that names them and kept under `sealedName(key, hash)`, a name that says
  nothing of the blob's own hash. One is taken back only if it opens and is what its hash says.
- **The keys travel wrapped.** `wrapKeys(keys, wrapping)` seals every space key a household holds under one key (the
  app derives it from a recovery code), kept at the relay under `keyringName(wrapping, generation)` -- a relay keeps a name's bytes for good, so a keyring
  that grows is kept again as the next generation -- and `unwrapKeys` opens it.
- **The cipher is the app's**, since this package imports nothing: an AEAD such as ChaCha20-Poly1305 (`Cipher`, with
  its nonce length). The nonce is made here and travels at the front of the box.

## The event format

Replicas run different builds: a phone on last month's release syncs with a hub on today's. So **every event carries
its format as `v`** (`FORMAT` in `src/events.ts`, the newest this build reads: 2). An event without one is format 1,
which is what the engine wrote before the field, and a log from then is given the column, every event at 1, the first
time it is opened. **An event is written in the oldest format that reads it as it is meant** (`formatFor`), not always
the newest, so a build that reads only format 1 still folds every change but those format 2 added: a join, and the
numbers a home gives the items joined to it. An event claiming an older format than its change needs is refused.

| Format | Since | What it added |
|---|---|---|
| 1 | C-429, v0.1.0 | everything else |
| 2 | C-431, v0.2.0 | `joined` on a space, `handle.<home>` on an item |

- **A build folds every format up to its own.** An event of a newer format is checked as far as its **envelope** (`v`,
  `id`, `space`, `item`, `op`, `field`, `actor`, `replica`, `hlc`), **kept and sent on as it came, but not folded**.
  `receive()` counts it as `newer`, and `waiting()` says how many the log holds. Because the log holds it, `have` stays
  true, nothing is sent twice, and a replica on an older build still relays it to one that reads it.
- **When a build that reads it opens the database, the tables are folded again**, and what waited is in them. Going back
  to an older build folds again without it. The format of the build that last opened a database is in `px_meta`.
- **The envelope never changes.** A new format may change what an event says -- a new op, a new field, a new value --
  and puts anything new inside `value`. Raise `FORMAT` in the same commit as any change an older build would fold
  wrongly, teach `formatFor` which changes need it, and say so in the tag's notes and the table above.

`test/format.test.ts` runs an older and a newer build against one database.

## Use

In an app's `package.json`, pinned by tag:

```json
"dependencies": { "@daemons/praxis": "git+https://github.com/CodeMusic/daemons-praxis.git#v0.8.0" }
```

```ts
import { Praxis } from "@daemons/praxis";
const px = new Praxis(db);                 // a node:sqlite DatabaseSync, or fromExpo(openDatabaseSync(...))
const life = px.makeSpace({ title: "Life", prefix: "LIFE", form, reach: "home" });
const step = px.make(life, "step", { title: "Water the seedlings" });
px.state(step, "done");                    // pays the step's ARETE, once
```

The package is TypeScript source (`src/`); nothing is compiled. It uses **only syntax a type stripper can erase**
(`erasableSyntaxOnly`, v0.3.1: no parameter properties, enums or namespaces), so Node's own type stripping can load it. Its files import each other as `./x.js`, as Node's
ESM does, so a bundler is told to resolve that to `x.ts`. **tsx and vitest** do it already. **Metro** needs a line in
`metro.config.js`'s `resolveRequest` (the companion's `app/metro.config.js` has it).

The companion's GOALS are the first use (`server/src/goals.ts`, C-430): a LIFE space, its form's rules paying ARETE
under daily caps, behind the routes the app and the boards already call.

**WORKING MEMORY** (`src/working.ts`, C-469, v0.4.0) is the one form the package carries itself, so every app reads it
alike: what a daemon has in mind now. `hold()` keeps about seven (`SPAN`), each about one thing and rewritten when held
again; a new one lets go the least rehearsed (`rehearse()` keeps one), and `letGo()` clears them, as the night does once
it has made its memory. Nothing is paid for holding.

**TYPES and TENANCIES** (`src/tenancy.ts`, E-35, v0.6.0). The first layer is the type of management (Project, Life,
Recipe), not a list of projects. A type is a form with a `tenancy` block: what its item is called (a kind's title), its
states (each in one of the four phases), what each level of space is called, its run mode (`human`, `hybrid` or `ai`)
and the parts it switches on. `makeTenancy()` makes a tenancy's root from a type, and `makeLevel()` makes a space under
it, up to the type's levels. `reword()` lets any level call a kind or state by another word, or set another run mode, for
itself and every level under it. `retype()` changes the kinds and states at the root, carrying the change down without
losing any level's own words. It refuses to drop a kind or state an item still uses. Each space keeps its form resolved,
so the engine checks items as it always has. `saveType()` and `types()` keep types as items of a `TYPES` space, and
`statesInUse()` lists the states every type uses, to pick a new type's from. `STARTER_TYPES` are the first six, all
DRAFT. Nothing here changes the event format: a form is a value, and an older build keeps the tenancy block as it is.
A type also has words for its `terms` (v0.8.0): an item of any kind, an item inside an item, a checklist's line, a cycle,
and "kind" itself. SOFTWARE TICKETS starts with Challenge, Waystep, Step, Cycle and Kind, its projects called Quests.

**A space in two trees** (`src/tenancy.ts`, E-33, v0.8.0). `place(space, under, { words })` puts a space under one of
another tree as well: a person in a company, and at the top of their own life. It stays one space, with its items,
numbers and own tree. `readIn(space, under)` is its form, or that of a space below it, in the other tree's words; through a
placing under a space that is itself placed, each placing's words are laid in turn, the furthest up last.
`placed()` lists what is placed under a space, `treesOf()` the trees one sits in, `above()` everything it reports to in
any of them, and `takeOut()` undoes a placing. A space is never placed again in the tree it was made in. The space it is placed under keeps the placing. A replica without the
placed space leaves it out: placing shares nothing by itself.

**PARALLAX** (`src/parallax.ts`, E-33, v0.8.0) is a link across the tree, between two spaces where neither reports to
the other. `pair()` makes the relation, the same from either side. `meet()` records a meeting held on it, `carryHome()`
what one side took back from it, and `meetings()` reads them all. `release()` ends the relation and keeps its meetings,
which are there again if the two are paired again. A pair does not stand while one side reports to the other, as when
it is placed there later; its meetings stay readable. It is kept in whichever of the two spaces reaches fewer when they are
paired, so what was said goes no further than either did then; widening that space's reach later widens its meetings' too.

Both are links from a space (`linkSpace()`), in event format 1: an older build keeps, folds and passes them on.

## Test

Node 22.13 or later: `npm install`, then `npm test` and `npm run typecheck` (GitHub runs both at every push). Every
suite runs twice, on `node:sqlite` and through `fromExpo()` over expo-sqlite's call shapes. The native expo-sqlite
itself is only exercised on a phone. `test/converge.test.ts` has three replicas with skewed clocks make random changes
and exchange them at random. They must end with the same tables and the same ARETE, and so must fresh replicas that
receive every event one at a time in shuffled orders.

## Releasing

A release is a tag, `v<major>.<minor>.<patch>`, on `main`, with its tests passing. Each app moves its pin when it is
ready. A new `FORMAT` is at least a minor release. The tickets are the companion's (`C-` ids).
