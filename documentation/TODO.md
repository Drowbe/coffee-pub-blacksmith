# TODO - Active Work

**Master list of what we will do.** Restructured 2026-08-27, when this file had reached 2,400 lines and had
become the place design memos went to live.

**What an entry looks like:** a title, enough to know what the work is and why it matters, the file or
setting it touches, and how it will be verified. Three to eight lines. If an entry needs more than that, the
extra is design and belongs in a plan -- link the plan and keep the entry short.

**What does not belong here:**

| Content | Where it goes |
|---|---|
| Design, rationale, phasing, rejected alternatives | `documentation/plans/` |
| How the code works | `documentation/architecture/` |
| The public surface | `documentation/api/` |
| Verification owed on shipped code | `testing/` |
| Anything finished | `CHANGELOG.md`, and deleted from here |
| Work spanning the Coffee Pub suite | `documentation/TODO-GLOBAL.md` |

**When an item is done it is deleted, not ticked.** A file of completed items cannot be told apart from one
nobody reads.

---

## Tile Interactions

### Put clickable behaviours on tiles, replacing the Gather Item region behaviour

A chest or puzzle piece should carry its own behaviour when moved or copied, and show that it can be used.
Design and order of work in [plan-tile-interactions.md](plans/plan-tile-interactions.md). Touches
`scripts/manager-gather.js` and `scripts/manager-region-behaviors.js`. Do not release the region version first.
Verify: in Foundry with a player client, from a testing document written with the change.

---

## Request a Roll

### Decide which quick rolls ship as defaults

All twenty-four built-ins seed a new world today. The seed flag
(`requestRollQuickRollsSeeded`) means this can change without disturbing a table that has
already built its own library, so the decision is deferrable — but it should be made
deliberately rather than by default. Touches `QuickRollsManager.DEFAULTS` and the counts
table in `tools/check-quick-rolls.mjs`, which asserts them. Verified by creating a fresh
world and reading the QUICK tab.

### Quick rolls cannot be reordered

Categories render in first-seen order and rolls in insertion order. There is no way to
move either, so a library built over several sessions reads in the order it was built.
Touches `QuickRollsManager.byCategory()` and the Roll Builder. Verified by dragging or
promoting a roll and reopening the window.

### A quick roll cannot be a tool check or a dice formula

The builder offers skill, ability and save — the three where a roll is fully described by
a type and a CONFIG id. Tools are per-actor and dice are a whole formula, and neither
collapses to the two fields a quick roll stores. Both would need a wider record and a
wider builder. Verified by building one of each and firing it.

## Now - stack ranked

The order the author would pick work up in today, and **the only place priority is expressed** -- the
sections below are the same list grouped by area. An item leaves this table when it is deleted from the
file, not when it is finished, since those are the same moment.

**Status vocabulary**, so a glance is enough: **Not started** - nothing written. **In progress** - partly
shipped, and the row says what is left. **Blocked** - waiting on something named in the next column.
**Diagnosing** - the cause is not known and the next step is a measurement, not a fix.

| # | Item | Status | Next step | Area |
|---|---|---|---|---|
| 1 | Combat tooling assumes one combat at a time: two fights on two stages corrupt the statistics, the timers and the movement mode | Not started -- audited 2026-10-26, deferred by the author | The fix list in the entry; it gates running two fights on two stages | [Critical bugs](#critical-bugs) |
| 2 | The socket architecture doc is fiction -- 67 of 83 symbols phantom, and it invents a security model | Not started | Write the sockets harness suite first, so the rewrite has a regression net | [Documentation](#documentation) |
| 3 | `T` over an enemy targeted nothing, on the player's own turn | Diagnosing | Two console lines at the table the next time it happens; three outcomes, three different owners | [Critical bugs](#critical-bugs) |
| 4 | Protect the live campaign statistics | In progress -- backup done, version stamp not | Write the version stamp. It blocks the damage-semantics change | [Statistics](#statistics) |
| 5 | The window framework does not own the frame | Not started -- plan written | Audit Minstrel and Artificer first, not last | [Windows](#windows-menubar-and-toolbars) |
| 6 | Finish the importer re-founding | In progress -- steps 0-4 shipped and live | Step 5, guide and prompt derivation | [Importer](#importer) |
| 7 | Statistics are midi-first in load-bearing places | Not started -- audited 2026-08-04 | Per-statistic fix; the audit is in the plan | [Statistics](#statistics) |
| 8 | Save-based offense: caster damage fixed and VERIFIED, caster accuracy declined as unknowable without midi | Not started -- phase 2 closed 2026-09-07 | Re-scope phases 3-4 around what core dnd5e can answer, before either is begun | [Statistics](#statistics) |
| 9 | The canvas surfaces have no contract | Not started -- plan written | Turn `getCanvasLayer()` into an API, with Herald's box as the second tenant | [Canvas](#canvas-pins-and-notes) |
| 10 | Stylesheet cleanup -- retrofit the neutral overlay tokens | Not started | The token-adoption pass; verify no hex in `styles/` matches a `vars.css` value | [Design system](#design-system-and-css) |
| 11 | Player frame rate | Not started, deliberately | Measure. Nothing is a confirmed defect yet and nothing should be optimised before it is | [Performance](#performance) |

---

## Critical bugs

### Combat tooling assumes one combat at a time (CRITICAL, deferred by the author 2026-10-26)

**Critical, and not being done the day it was found: the author chose to build the Stage Manager first.** A split party
running two fights at once hits every item below, so this must land before the Stage Manager is used for that.

Found 2026-10-26 auditing for the Stage Manager (`plans/plan-stage-manager.md`). Combats run side by side on
different scenes, and `game.combat` is only the active combat of the scene being viewed (or the one picked in the
tracker), but the statistics, both timers and the movement-mode switch each hold one global instance and several
hooks ignore which combat fired them. With two combats going: starting one wipes the other's in-memory stats and
its numbers are written to the viewed combat's flag (`stats-combat.js`, `stats-sources.js`); one shared turn
timer is restarted, stopped or advanced by either combat (`timer-combat.js`, `timer-planning.js`);
`timer-round.js` throws when no combat is viewed and otherwise rewrites the viewed combat's totals; and the second
`createCombat` overwrites the saved pre-combat movement mode so the table is left in combat movement
(`token-movement.js`). The turn ring, tracker close and planning timer degrade; the combat bar, defeated handling
and XP at combat end are already safe. Fixes: key stats by `combat.id`, give each timer a tracked combat id and
ignore other combats' updates and deletes, count open combats before restoring movement mode, and read the hook's
`combat` in `timer-round.js`. **Verify:** two combats on two scenes, one started while the other runs, then
each ended in turn; stats, timers and movement mode stay correct for the one still running.

### `T` over an enemy targeted nothing, on the player's own turn (opened 2026-08-27)

Seen live 2026-08-26. A player on their turn moused over an enemy, pressed **T**, nothing was targeted, no
error. They own more than one token; the turn indicator was on the correct one.

The `T` path is entirely core's and dnd5e does not touch it. `ClientKeybindings.#onTarget`
(`client/helpers/interaction/client-keybindings.mjs:720-728`) is four silent gates: canvas ready, active
layer is `TokenLayer`, `canvas.tokens.hover` set, and the token not `isSecret`. Hover is established by the
pointer *entering* a token and is never recomputed from where the mouse sits, so anything that moves the
world under a stationary pointer can leave it null -- and `combatTrackerPanToCombatant` and
`combatTrackerAutoSelectToken` both move the world at turn start. Our scene control group was investigated
and cleared: its `onChange` is empty, so it never deactivates the token layer.

**Diagnose before building.** At the moment it fails, in the player's console:
`canvas.activeLayer?.constructor.name` (expect `TokenLayer`) and `canvas.tokens.hover?.name` (expect the
enemy). Wrong layer, null hover, and both-correct are three different bugs and three different owners.

### Something writes an invalid `properties` value onto items created on NPCs (opened 2026-08-21)

An item created on an NPC with no `properties` in its payload stores `properties: ["gear"]`; the identical
payload on a character stores `[]`. `"gear"` is valid for neither (`dnd5e.mjs:45532`, dnd5e 5.3.3) and it
lands on containers too, so it is not type-specific. Not us and not the obvious suspects: no Coffee Pub
sibling writes `system.properties`, and chris-premades, DAE and automated-conditions-5e are clean on it.

Invalid data in a live world rather than a broken feature, which is why it is filed rather than chased.
**The way in:** a temporary `preCreateItem` hook logging `item._source.system.properties` on entry, which
separates "already present" from "written by something in the chain".

### Advantage/disadvantage discards a built formula's keep modifier (opened 2026-08-16)

Reported from play: build `4d6kh3` in the dice tray, click Disadvantage, and the `kh3` is gone. Normal
works. `manager-rolls.js:902-903` replaces the formula outright for the `dice` roll type rather than
wrapping the existing dice term. Mechanism confirmed in source, behaviour not yet confirmed in a world.

**Verify:** build `4d6kh3`, click each of the three buttons, and read the formula in the result tooltip.

### Retry Failed silently retries the wrong entry on an envelope payload

`_failedPayloadEntries` (`window-json-import.js:505-516`) re-parses raw text with its own array-or-object
rule instead of calling the registry parser. Given an envelope, `entries` is `[envelope]`, so index 0
resolves to the whole envelope and the rest resolve to `undefined` and are filtered away -- one wrong object
is retried, the rest are dropped, with no error and a plausible result screen. Retry must go through the
same unwrap, and payload context must live on the window rather than round-trip through the textarea.

### The import result screen reads as a failure when nothing failed

An entry importing with warnings shows `1 processed - 0 succeeded - 1 warnings - 0 failed` under a WARNING
banner. Every number is correct; the presentation is not, and on 2026-08-25 it stopped a live import that
would have succeeded. The trigger that produced those particular warnings is fixed; the summary is not.

The same line has a second symptom, found on 2026-08-31: a FAILED entry carrying warnings reads
`0 warnings` while five warning rows render directly beneath it. Both symptoms are one cause. `summarize`
in `registry-json-import.js` counts mutually exclusive entry STATES -- an entry is success, warning or
error -- while the labels name MESSAGES and the renderer shows every message an entry carries whatever its
state. Fix the vocabulary rather than the arithmetic: the counts are of entries, so either say so or count
messages instead.

**Verify:** import an entry producing one warning and no errors -- the summary says it imported. Then
import one that fails while carrying warnings -- the warning count matches the rows shown.

### Dead `render` option on directly-constructed DialogV2 instances

`render` and `close` are `DialogV2WaitOptions` -- options of the static `wait()`/`confirm()`/`prompt()`
methods, not constructor options -- so `new DialogV2({ render })` silently ignores the callback.
`window-vote-config.js:148` uses it to focus the title field, which has therefore never happened. Audit the
other `new DialogV2` sites (`api-menubar.js` x4, `manager-vote.js` x2, `utility-common.js` x1).

### Configure Pin - section checkbox labels render too small

`font-size: 11px`, `text-transform: none` and `line-height: 1.4` are set on
`.blacksmith-pin-config-section-check-label` and not applying (`styles/window-pin-config.css`,
`templates/window-pin-config.hbs`). Find the winning selector rather than adding `!important`.

---

## Dialog API (requested by Squire, 2026-12-02)

Squire built these for its approval and transfer dialogs and will delete its copies once ours ship. Its
reference: `coffee-pub-squire/scripts/manager-gm-approval.js` (`decide`, `showTimedOut`, `itemSummary`) and
`styles/dialog-decision.css`. Tell Squire the version these land in.

### A deadline on `api.dialog`: countdown, then a timed-out notice

Add `timeout: { ms } | { deadline }` (the earlier wins) to `wait`, `choose`, `prompt`, and `confirm` in
`scripts/api-dialog.js`. Show a draining bar with "1:30 left" under the content, in the danger colour for
the last 30s. On expiry, resolve the new `DIALOG_ACTIONS.TIMEOUT`, then open an un-awaited notice at the
same position and width, using `expired: { title, content }`, or no notice when `expired: false`.
`confirm` resolves a `timeoutValue`, which defaults to `closeValue`. `gmRequest.askUser` handlers also get
a `deadline` with a 2s margin built in, so a dialog closes before the GM stops waiting. Verify with a suite
check in `testing/suites/`, then live with a 10s timeout.

### Cascade stacked dialogs

Concurrent dialogs open exactly on top of each other, and two provisions requests hid one behind the
other. Offset each new dialog 32px down and right per dialog already open. Skip this only when the caller
passes `position.top` or `position.left`; a width alone still cascades, which Squire needs. Applied in
`openDialog`. Verify by opening three at once.

### A display-only entity header for dialog content

A 48px image, a bold name, and a muted detail line, for "the thing being asked about".
`.blacksmith-entity` is a selectable `<label>` with an input, so it does not fit. Add a component and
helper that escapes its own input, plus an entry in `documentation/designsystem/design-components.md`, and
use it in the rest provisions Allow/Deny dialog as consumer zero.

## NPC scaling

Written and awaiting live verification: `testing/npc-scaling.md`. What is left, and why, is in
`plans/plan-npc-scaling.md`.

### Redesign the Scale NPC indicators, as shared controls

The scene meter, the Now and Scaled pins, the Change chips and the before and after bars in `window-npc-scaling.js`
were written for this window and read as sloppy and washed out. Redesign them **before** anything is shared, since a
shared control is a contract for every Tool window in the suite. Decide first, then build:

- **Change chips** use the shared `.blacksmith-badge` (`-danger` up, `-info` down, `-success` and `-warning` if a
  direction is ever good or bad) instead of `.blacksmith-npc-scaling-delta`. No custom CSS left.
- **Meter** (`blacksmith-tool-meter`?): zones at full strength with no dimming, larger and clearer Now and Scaled
  markers, a legible scale. Decide whether it is a shared Tool window control, which needs the documentation in
  `designsystem/design-components.md`, or stays local.
- **Difficulty colours** are the combat bar's muted *text* palette (`CombatBarManager.getDifficultyChipColor`), which
  washes out as a fill, and the saturated palette exists only as hex in `styles/toolbar-encounter.css`
  (`.difficulty-badge.*`). Move the zone colours into design tokens (`vars.css` and `designsystem/design-tokens.md`,
  checked by `check-design-tokens.mjs`) and have the encounter toolbar read them too.
- **Before and after bars** need a shared home too, or a decision to drop them for the chip alone.
- **Slider** is the shared `.blacksmith-slider` (`window-form-controls.css`), not a `blacksmith-tool-*` control. Decide
  whether the Tool window set gains one (a filled track, the orange state) or keeps pointing at the form control.

Touches `window-npc-scaling.js`, `styles/window-npc-scaling.css`, `styles/window-tool-controls.css`,
`styles/vars.css`, `designsystem/`.

### Batch in the Scale NPC window

`api.npcScaling.applyToTokens` scales several tokens; the window scales one. Open it with several tokens
selected and offer to apply to all of one creature's. Touches `window-npc-scaling.js`.

### Auto-scale on drop

A `createToken` handler calling `api.npcScaling.apply(token, { cr, output: 'token' })`, opt-in three-valued.
Blocked on the author deciding how a creature's target CR is chosen (`getPartyCR` is a party total, not a
per-creature rating).

---

## Importer

Design, contract and build sequence: **`documentation/plans/plan-importer-api.md`**.

### Finish the re-founding: steps 9-11

Steps 0-8 are shipped and live: Item, Roll Table, Actor and Journal are declared and routing -- seventeen
profiles, plus the page-subtype seam a satellite now imports through --
each asserted against the parser it replaced and round-tripped through Foundry itself. The subtype seam
shipped with step 8, so the hardcoded `type: "text"` that blocked Librarian's codex and quests, Artificer's
recipes and Bibliosoph's injuries is gone -- Bibliosoph imports through it today.

What remains, in order, each leaving the module working: **9.** fragments, `tags` first. **10.** export
derivation and the three completeness layers. **11.** the parity check, then a consumer.

**Step 8's declaration and seam work is DONE, verified live on 2026-09-02. Its geography requirements are
NOT** -- see "Geography and the journal importer" below, where all three remain unmet. That entry names them
as requirements ON step 8, so step 8 is not closed until they land or are deliberately re-scoped out of it. Headless is 1411/1411 across 19 suites with Importer
Declarations at 307. In a running world: an injury imported end to end through Bibliosoph's own declaration,
landing a `coffee-pub-bibliosoph.injury` page with a null `treatmentdc`, appended into an existing journal
and updated in place on re-import; folder matching case-insensitive with verbatim creation; and the
same-name-different-folder warning firing. `testing/importer-journal.md` is deleted, per its own rule.

**Steps 9-11 remain and are the next block**, not release blockers. Neither are the geography items -- they
are pre-existing gaps the rewrite was going to absorb, not regressions it introduced.

There were three profile forms when this was written and there are now two. `rendered` was deleted: Area
was the case that justified it, and Area turned out to be `mapped` plus a derivation, so the third form was
a second way to say something the first two already said.

**Verify:** a field added to a declaration appears in the template, the guide, the prompt and the export
with no other edit. That single check is the whole point of the model.

### Derive the prompts' SCHEMA LOCK

The generation prompts hand-write a SCHEMA LOCK section stating the field list in prose -- a third reader of
the declaration's contract, alongside the template and the guide, and the one where drift is most expensive:
a field the prompt never mentions is a field the generator never emits.

It does not derive as things stand, and the reason is a model gap rather than missing wiring. `guidance` is
one sentence, which is right for a template comment and a guide line and too small for a prompt. What a
SCHEMA LOCK carries beyond a field list is anti-patterns, relationships between fields, and worked negative
examples -- none of which reduce to per-field guidance. Field groups already have a `preamble` for exactly
this. A profile-level `preamble` now exists (built 2026-10-08 for Artificer's recipes), which is the
affordance this needed; what remains is deriving Blacksmith's own SCHEMA LOCKs from declarations.

Sequenced after a real generation run, because the only measure of a prompt is what a generator produces from
it, and an affordance with no user is what got `rendered` deleted. Full reasoning in
`architecture-importer.md`, "A prompt is a third reader".

**Verify:** a profile's derived prompt carries its anti-patterns and cross-field prose, and a generator
produces a valid payload from the derived prompt alone.

### Item imports ship invented image paths, and fixing it costs parity (opened 2026-09-07)

`itemIcon` (`manager-declaration-transforms.js`) returns a supplied path unchanged, so a generator that
invents a plausible path produces an item with a broken image and an import that reports success. It is the
same defect that was fixed for declared journal fields with `resolveImage`, and it is latent here rather than
introduced.

**Verifying it in `itemIcon` alone does not work, and was tried.** `construction-parity` asserts that derived
construction EQUALS the parser each Item profile replaced, and that parser passes the path through untouched.
The moment the transform verifies, the two disagree on every value that fails verification: nine parity
assertions broke at once, on 2026-09-07, and the change was reverted the same day. Parity is the evidence the
whole Item migration changed nothing, and spending it on an unrequested improvement is a bad trade.

Doing it properly means changing the parser and the transform TOGETHER, and deciding what the fixtures should
assert -- a fixture carrying a path that no longer exists in the current Foundry is then a fixture failure
rather than a behaviour difference, which is arguably what it should have been all along.

**Verify:** an item payload naming a nonexistent icon imports with a real one or a declared default, and
`construction-parity` still passes because the parser and the transform agree about what verification means.

### The importer is absent from the README and from every user guide (opened 2026-09-08)

`README.md` does not mention JSON import anywhere. The "What it does" list carries eight capabilities and
this is not one of them, despite being a substantial GM feature: import for journals, items, actors and
roll tables, derived authoring templates, and generated AI prompts. A GM reading the product page has no
way to learn it exists.

Deferred past this release by the author, along with the user guides it belongs beside -- see TODO-GLOBAL,
"Write Blacksmith's user guides AFTER the satellites migrate", which already records that `userguide-gm.md`
owes a JSON import section.

The two are one piece of work rather than two: a README bullet says the feature exists, and the guide says
how to use it. Worth writing them together so the bullet can point at the guide.

**What the guide owes, gathered while the importer was rebuilt:** that Validate and Import are separate
steps and why; what a template and a prompt each are for; that a re-import UPDATES rather than duplicates;
and that a page lands in the WORLD first and the compendium second. That last one is not obvious and cost
a sibling module real confusion -- their pages looked missing because the picker reads the compendium.

**Verify:** a GM who has never used the importer can find it from the README and run one import from the
guide alone.

### Five suite groups assert construction without validating the same shape

`construction-parity`, `construction-errors`, `roundtrip-fixtures`, `field-group-value-gate`,
`actor-construction` and `rolltable-parity` all call `buildDocumentData` and never `validateEntry`. In a
real import the two run in series, so a payload that builds correctly but would be REJECTED by validation
proves a parity or behaviour claim about a path no author can reach. That is not hypothetical: it is
exactly how the `nullable` null bug survived -- its construction was asserted green while validation
refused the value.

`shipped-fixtures-validate` has been fixed, because its payloads are real artefacts we ship. These five use
hand-written probe entries and need a judgement each rather than a sweep -- **`construction-errors`
deliberately builds invalid entries**, so adding validation there would assert the opposite of what the
group means. Work through them one at a time and ask, per group, whether the entry it builds could survive
an import.

**Verify:** for each group kept as-is, a comment saying why validation does not belong there.

### Blacksmith is consumer zero, and it must be checkable

Blacksmith's own kinds must register through the same public path an external module uses -- no internal
back door, no capability off the public surface, no internal import a consumer cannot reach.
`tools/check-importer-parity.mjs` fails the build if a Blacksmith kind reaches past it. A principle nobody
can run stops being true within two releases.

### The structured error envelope is always empty

`issueFromError` reads `error.code`, `error.path` and `error.details` (`registry-json-import.js:114`) and
every kind throws a plain `Error`, so `code` is permanently `VALIDATE_FAILED` or `CREATE_FAILED` and the
rest are blank. Build the typed issue helper as part of the engine -- under declarations most errors are
derivable, since a field that fails its declared type knows its own path.

**Verify:** import a roll table fixture with `results` deleted; the row names a code and the offending path.

### Validation is parallel and import is sequential

`Promise.all` at `registry-json-import.js:181` against the `for` loop at `:191`, so a validator touching
shared resolver state can behave differently under Validate than under Import. Make validation sequential
unless there is a measured reason not to.

### Librarian is the forcing function

They are replacing ~600 lines of duplicated import dialog across codex and quest and asked to build against
a branch. **Do not give them the callback contract** -- `onImportEntry` has never been used externally, and
Librarian would institutionalise the pattern this effort exists to end. Fixtures they supplied are in
`coffee-pub-librarian/testing/`. Two discrepancies still to settle with them: `exportVersion` is `2` in
their message and `"1.1"` in the fixture, and the fixture pins carry `questIndex`/`questCategory`, which are
not in the stable core they named.

### Move Area Narrative onto declared prompt catalogs (opened 2026-10-08)

`promptCatalogs` works for declared journal profiles and was confirmed live: the compendium and world checkboxes
show on the recipe prompt and the catalog reaches the prompt. Area Narrative still builds its own catalog
(`applyAreaCatalogSections` in `registry-json-import-journals.js`), so the declared route is a second path calling the
same list functions. Moving Area onto it makes Blacksmith the first consumer of its own mechanism, and removes the
`'area'` hardcoding from the checkbox groups. Design record in `plans/plan-prompt-catalogs.md`. Verified by Area's
prompt being unchanged, line for line, before and after.

### A journal profile with no selector registers and is unreachable (opened 2026-10-08)

The comment in `registry-declarations.js` (~:590) says a profile declaring no selector "cannot be routed to at all"
and describes it as a failure, but the check below it only runs when selectors exist, so a profile with none registers
without complaint. Artificer's `recipe` profile did exactly this: its template had no `journaltype`, and a recipe
pasted into the Unified Import window failed with `Missing 'journaltype'`. Decide whether registration should reject a
journal-kind profile with no selector, or warn, or stay silent for modules that only call `buildDocumentData`. Related:
a hand-written `journaltype` routes to a profile that never declared one. Documented in `api-importer.md` ("The
selector") in the meantime. Verified by registering a selector-less journal profile and getting the decided outcome.

### Import/export and module-owned document subtypes

The import half is settled by the declaration model. The export half is not, and its constraints -- owner
precondition, type-registration precondition, invalid-document refusal -- become enforceable only once
export inverts the same declaration. Step 10 above.

### Actor import: currency `value: 0` is silently skipped

`setActorCurrency` guards `if (!currency?.type || !currency?.value) continue`, so a legitimate
`{ "type": "gp", "value": 0 }` is dropped (`manager-compendiums.js`). Guard on presence
(`currency.value == null`) and coerce to Number so `"0"` and `0` behave alike.

### Encounter journal: monster list resolved twice per import

A `journaltype: "encounter"` import resolves every name in `prepencounter` twice
(`utility-common.js`, `createHTMLList` ~:174). Largely masked by the index cache, so cosmetic -- worth
fixing so the debug log stops misleading. Breakpoint `createHTMLList` to find the second caller.

### Item import expansion

Plan: `documentation/plans/plan-item-import-expansion.md`.

---

## Statistics

Data-integrity constraints and the midi asymmetry: **`documentation/plans/plan-statistics-integrity.md`**.
Save delivery: **`documentation/plans/plan-save-delivery.md`**.

### Protect the live campaign data before changing anything further

Real, irreplaceable campaign data is in the live world. The backup is done. What remains blocks the
**damage-semantics change**, which must not land until the version stamp is being written: an export exists
(`window-stats-party.js:243`) with a matching import, and the stamp is what lets an old export be read
correctly after the semantics change.

### The system is midi-first in load-bearing places

midi-qol is not a dependency, but several statistics are written **only** by midi handlers, so two tables
get different numbers from the same fight and nothing errors on either. Errors run in both directions, which
makes cross-table comparison meaningless. Audit is in the plan; the fix is per-statistic.

### Save-based offense: fix the accuracy bug

midi sets `workflow.hitTargets` to every target for an activity with no attack roll, and we read it as "was
hit" (`utility-midi-resolution.js:285`, `stats-sources.js:416`). A Fireball on five goblins records five
hits and zero misses even when all five save.

**UNBLOCKED 2026-09-06. Phase 1 was read in a live combat and reports correctly.** A two-target save spell
with both targets failing produced, from `postCheckSaves`:

    delivery: 'save'   targets: 2   failedSaves: 2   hadCachedAttack: false

So `delivery` and the save outcomes arrive intact and phase 2 has the input it was waiting on.

**What the same run also showed, and it is the sharper half:** the statistics recorded **nothing at all**
for that cast -- no attempts, no damage, measured with `utilities/stats-snapshot.js` before and after. The
core lane never caches a save activity (no attack roll means `attackTotal` stays null and the card is
deferred forever), so its damage takes the `unlinked` path, and `postCheckSaves` records nothing by design.
A caster is therefore not merely counted as flawless, they are largely **absent** from combat statistics.

Phase 2 counts from `landedTargets` instead of `hitTargets`. It changes recorded numbers, so it wants the
same before-and-after measurement discipline the midi lane work used: snapshot, one cast, snapshot.

### A round view and a combat view (opened 2026-08-27)

The end-of-round card's **View Details** opens `StatsWindow.show()` with no arguments
(`blacksmith.js:750`, `cards-stats.js:30`) -- the lifetime window. Either the label is wrong or the view is
missing. Settle what is stored first: a per-round record for every combat grows without bound, and this
system is the one most in need of not growing. A round view that needs a new store is a bigger decision than
the button that prompted it.

### Adapters still write tracker state through live references

`CombatStats._ensureParticipantStats` and `_ensureCombatTotals` return live references into `currentStats`
and `combatStats`, and handlers in `stats-sources.js` write through them -- so mutation is authored in two
files and ordered by whichever handler runs. The shape it wants: the adapter returns an event, the tracker
applies it. **A behaviour change, not a move**, on the socket path, so it needs its own verification pass:
multi-round combat with midi on, with `enableMidiIntegration` off, and with a player rolling.
`stats-player.js` (2,606 lines) wants its own audit and is deliberately not bundled in.

### `manager-roll-outcomes.js` duplicates the stats socket forwarder

Both it and `stats-sources.js` define `_forwardToGM` over the same SocketLib socket. The forwarding
equivalent of the four detection sites named in `plans/plan-rolls-classification.md`.

### Party Stats Export is fragile and possibly unreachable

The export uses a hand-rolled blob+anchor download that revokes the object URL too early
(`window-stats-party.js` ~:478-497), and it is not clear it is invokable from the UI at all. Confirm
reachability first, then replace with `foundry.utils.saveDataToFile`.

### Combat Stats review and refactor

`stats-combat.js` wants a pass for unused code, duplicates, performance and UI.

---

## Combat

### Two drag-to-reorder implementations, and they do not agree (opened 2026-08-27)

The combat bar uses a pointer trio with injected dropzones (`manager-combatbar.js:4856-5010`); the tracker
uses HTML5 drag with injected `li.drop-target` rows (`ui-combat-tools.js`). Core Foundry's tracker has no
drag of its own -- both are ours. They compute different numbers: dropping at the top gives `first + 2` in
the tracker and `right + 1` on the bar. One shared "initiative for this slot" helper is the worthwhile half;
merging the two interactions probably is not.

While there: the tracker's drop handler returns silently in three places and the third
(`draggedIndex === -1`) is reachable, since `game.combat` is `ui.combat.viewed` and need not be the combat
whose rows are on screen. A silent return is indistinguishable from the feature being broken.

### Hide Dead and Skip Dead: the canvas half

Plan: **`documentation/plans/plan-hide-the-dead.md`** -- the mechanism (dim, do not hide), two rejected
alternatives with reasons, and the verified finding that the dead do not block movement in dnd5e. Note the
plan predates `manager-defeated.js`, which now gives "what counts as dead" one answer in code.

### Migrate combat hooks to lib-wrapper

Replace `combatStart`, `updateCombat`, `endCombat` and `deleteCombat` hooks with lib-wrapper wrappers on the
Combat prototype (`stats-combat.js`, `timer-combat.js`, `manager-libwrapper.js`).

---

## Canvas, pins and notes

### The canvas surfaces have no contract (opened 2026-08-27)

Plan: **`documentation/plans/plan-canvas-surfaces.md`**. Two surfaces exist -- `BlacksmithLayer` for
scene-space PIXI, the DOM overlay over `#board` for screen-space -- and neither is documented.
`getCanvasLayer()` hands out the raw container and says nothing, so Cartographer (its only tenant) invents
its own z-ordering and cleanup, and a second tenant has no way not to collide. Four defects listed in the
plan, including `_draw()` initialising the pin renderer and `deactivate()` clearing pins while leaving
Cartographer's drawings.

### The pin context menu offers no note actions (opened 2026-08-27)

`api.pins.registerContextMenuItem` (`api-pins.js:314`) feeds the menu's `module` zone, the renderer already
builds that zone, and **nothing anywhere calls it** -- so it is always empty and every pin menu is pin
actions only. Consumer-zero failure: Notes are ours and should be the first caller. Settle what Delete Pin
means for a note pin while building it; today it deletes the pin and leaves the note, silently.

### Pins should respect sight, or deliberately not

Pin visibility is permission-only -- `blacksmithVisibility`, `blacksmithAccess`, ownership -- with no sight
test anywhere in the renderer, so a player-visible pin shows through unexplored map. If that is wrong, copy
`Note#isVisible` (`client/canvas/placeables/note.mjs:85-92`) into the update that already runs on every pan.
If a GM marking a pin visible is meant to be final, close this and say so in the architecture doc.

### Walk the pins user guide

`userguides/userguide-pins.md` was written from the code and the on-screen labels, not walked in a running
world. Most likely to be wrong: the journal placement steps (what exactly happens after Pin Page, and whether
a click or a drop places it), what a player sees in the Pins tool and Manage Pins (the GM-only controls were
read off permission checks), and the order of the right-click menu entries as rendered.

### Pins: relink for the pin types that do not have it yet

Relink exists (see `architecture-pins.md`, Relinking a broken pin). Journal pins, Merchant shop pins and
Librarian codex and quest pins use it. Left: Blacksmith's note pins, whose note keeps an anchor that names the pin
and would have to be moved by Notes; and Librarian objective pins, which hold an index into their quest's task list
that means nothing against another quest, so relinking one needs a way to choose the objective as well. The
Compendiums API does not index a journal's pages, so a page in a compendium is found by opening journals named
alike, which misses a page whose journal has a different name.

### Pins: double-click landing in drag mode

For editable pins mousedown enters the drag system and any movement past `DRAG_THRESHOLD` swallows the
double-click. Single-click selection shipped (see `architecture-pins.md`, Selection); this half did not change
and has not been re-examined since the click handling was rewritten.

### Pins: automated tests, and a measurement before any culling

The link machinery has a suite (`testing/suites/suite-pins.js`: taxonomy declarations and merging,
resolving a link, relink search and ranking, relinking and its event). The rest of the API (create, update,
placement, permissions) and the renderer still have none. Separately, classification-based pre-filtering shipped
(`pins-renderer.js:2135`) but the performance hypothesis behind it was never measured. **No reported
symptom: do not build culling without a measurement.**

### Find something on the canvas by name (opened 2026-08-27)

Type a name and be taken to it, or browse what is on the scene and pick from a list. Selecting a result pans
via `canvas.animatePan`, which the combat bar's Pan to Token already does. **Settle what "name" means
first** -- token name, actor name, or the name a player sees -- since searching a name the searcher cannot
see is a leak if this is ever offered to players.

### GM Notes: expand beyond items

Core extension is implemented. Remaining: optional first-party Actor read-card placement, and
module-owned Journal and JournalPage sheets mounting the shared component.

### Token shadows on drop, as an option in the Dropped Tokens section (opened 2026-08-27)

Give a dropped token a drop shadow, switched on beside the overrides that already exist -- rotation lock,
token ring, scale, image fit mode -- under the **Dropped Tokens** heading (`settings.js:5018`), world scope
like its neighbours.

**Understand the mechanism before writing the setting, because it is not the same kind of thing as its
neighbours.** All four existing overrides write to `tokenData` at `preCreateToken`
(`manager-canvas.js:87-130`, re-applied at `:155` and `:216`) and persist as token document properties. A
shadow is not a document property in Foundry -- it is a render-time effect -- so it cannot be applied the
same way, and the setting cannot simply join the list.

That makes the first question the real one: is this **per token**, written as a flag on drop and rendered by
us for tokens that carry it, or a **scene-wide render option** that has nothing to do with dropping at all?
Only the first belongs in the Dropped Tokens section; the second is a display setting that happens to have
been noticed while dropping.

**Prefer a sprite beneath the token over a PIXI filter.** `manager-token-indicators.js` already runs
per-token overlays on `canvas.interface` with `eventMode = 'none'`, and Quick View's hatch proves the
token-conforming pattern -- scaled to `token.w/h`, rotation-aware. A drop-shadow filter is per-object
expensive and would have to coexist with the dynamic ring shader, which the existing `disableTokenRing`
setting says this table already turns off.

**Verify:** drop a token with the option on and off; confirm the shadow appears beneath the token and not
above it, follows the token on move and rotate, renders identically on a player client, and does not appear
on tokens dropped while the option was off.

### Token blood: remaining work

Plan: **`documentation/plans/plan-token-blood.md`**, which now carries the remaining list -- the live
verification pass, optional authored splatter art, rewiring the combat bar onto `utility-health.js`, and the
next round of ideas. Ties into Hide Dead: settle that definition first so both use one.

### Creature-type token naming: polish

Shipped and documented in `architecture-token-naming.md`. Remaining: verify per-key dropdowns in Foundry;
refresh the key/alias index when tables are created or deleted (it is built once at load); grow alias
coverage with use; later, allow a compendium of RollTables as the source, which needs UUID refs.

---

## Windows, menubar and toolbars

### The Health window sizes badly when detached into its own window (opened 2026-09-09)

**Found by the author while testing v14's pop-out**, immediately after the tool-window detach fix landed.
Detaching works now; the Health window just does not size correctly once it is in a native browser window.
Every other tool window tested fine, so this is specific to how this one sizes itself rather than to the
detach path.

The likely reason it is the odd one out: `window-health.js` declares `height: 'auto'` and adapts its
height to its content. Attached, `'auto'` resolves against a floating frame inside the Foundry viewport;
detached, the frame **is** the browser window, so "fit the content" and "fill the window" are no longer
the same instruction and the usual `setPosition` arithmetic has nothing sensible to fit to. That is a
hypothesis from reading the options, **not a diagnosis** -- nobody has measured it detached yet.

Worth checking at the same time, because they share the cause if the hypothesis holds: any other window
using `height: 'auto'` plus content-driven resizing. This is also the first thing in the suite to depend
on how our window bases behave inside a detached document, so whatever is learned here belongs in
`architecture-blacksmith.md` rather than only in the fix.

Not urgent -- the window works attached, which is how it is used.

### Shared tool-window CSS still carries light-on-dark colour literals (opened 2026-09-06)

`styles/window-list.css` was fixed when Squire's import screen took the base's default `toolTheme`
(LIGHT) and rendered a window of invisible item names. **The same shape is still in
`styles/window-form-controls.css`** -- near-white text like `rgba(224, 224, 224, 0.9)` and
white-on-transparent surfaces, in a component consumed inside themed tool windows, with only four
tool-token uses at the very bottom of the file.
Not a mechanical swap like the list was: roughly a third of its colours are semantic
(success/danger/warning greens, reds and ambers) and deciding whether those need light-theme variants
is a design call, not a find-and-replace. A success green that reads on dark is often illegible on
cream, and a token swap there trades invisible text for unreadable text. `window-common.css` and
`window-template.css` are worth the same look.

**The CSS is the symptom. The cause is that the DEFAULT theme is the one shared components are least
tested against.** Every consumer sets a theme for its own reasons -- Squire's builds window is DARK
because it is a wall of artwork, its import window is DARK because it opens from the builds window --
so LIGHT is simultaneously what a new window gets for free and the path nobody exercises. Converting
every literal fixes today's instances and not the next one. The two real fixes are a check that
renders each shared component against all three themes, or making the default the theme that is
actually exercised. Squire audited its five windows and is exposed by coincidence rather than design:
the two using form controls both declare DARK, and the three on the default happen to use no controls.
Verify: open a tool window declaring `toolTheme: LIGHT` containing form controls, and read every label,
input and status pill without selecting the text.

### `api.dialog` cannot make a dialog resizable (reported by Squire 2026-09-06)

`openDialog` builds `window: { title }` at `api-dialog.js:286` and passes nothing else, so every other
ApplicationV2 window option -- `resizable`, `minimizable` -- is unreachable for a consumer. Squire hit
it with a twenty-row mapping table that wanted resizing, and moved the screen to a tool window instead,
so nothing is blocked today. Worth deciding before a second consumer hits the same wall.
The design question is passthrough versus whitelist: forwarding a whole `window` object lets a caller
overwrite `title`, while naming the two options we mean keeps the surface honest about what it supports.
Verify: a caller passing `resizable: true` gets a dialog with a resize handle, and one passing nothing
is byte-identical to today.

### Activity tab: a readable event feed beside the chat log (player request)

Players asked for a Baldur's Gate 3 style activity log. Foundry's chat log mixes rolls, cards, whispers,
OOC chat and module output into one stream, so following what actually HAPPENED in a fight means reading
past everything else. The wanted shape is one short line per event -- `Youth Tra'an was hit for 19 Force
damage.`, `The Dark Urge killed Youth Qun'irel.`, `The party gained 75 experience.` -- names and damage
types coloured, no card chrome.

Mechanism exists: `ui-sidebar-combat.js` already adds a custom sidebar tab (`cpb-chat-combat`) on v13,
gated by `sidebarCombatChatEnabled`. Reuse that pattern rather than inventing a second one.

**Decide the source before writing any UI, because it decides everything else.**

- *Derived from events* (`api.rolls.on('attackResolved' | 'damageResolved' | ...)`) reads clean and needs
  no parsing, but hooks are ephemeral: the tab is empty after every reload, and it can only show what we
  emit. We emit no death and no XP event today, so two of the four lines in the request have no source.
- *Derived from chat messages* survives reload and covers everything, but means re-deriving meaning from
  rendered cards -- the thing `plan-rolls-classification.md` exists to stop doing.

A third option worth pricing: emit the missing events (death via `DefeatedManager`, XP) and persist a
capped ring of entries, so the feed is event-sourced AND survives a reload.

**Visibility is not optional.** Entries must respect the outcome's `visibility` per user -- a blind GM roll
must not appear in a player's feed -- and `damageResolved` fires on the GM client only, so anything
player-facing needs the socket forward the attack lane already does.

Scope question for the author: this may belong in a sibling rather than the hub. The argument for here is
that it is pure consumption of `blacksmith.rolls.*` and would make Blacksmith consumer zero of its own
API, and the sidebar-tab pattern is already here.

Verify: an attack, a kill and an XP award each produce one correctly coloured line; a blind roll produces
none for a player; the tab survives a reload with whatever the chosen source guarantees.

### The window framework does not own the frame

Plan: **`documentation/plans/plan-window-framework.md`**. Not started. Of 15 `BlacksmithWindowBaseV2`
subclasses, 4 render `window-template.hbs`; two header systems exist and the button vocabulary is used by 3
of 15. **Critical rather than tidy:** on 2026-08-16 the roll window rendered *Regent's* header, because
`Handlebars.partials` is global, both modules registered `partial-unified-header`, and both registrations
await a fetch -- so the winner was a race. Our side is namespaced; the conditions are not gone. Every window
shipped against the current contract is another copy to migrate. **Audit Minstrel and Artificer first**, not
last: a frame validated only on simple windows fails on them after everything has moved.

### A declaration cannot take its `values` from another module's API (opened 2026-08-31)

Raised by Artificer while adopting `api.geography.HABITATS`. A field group's `values` must be a
literal array -- enforced at registration (`registry-declarations.js:177-178`, "values must be an array")
and consumed as one at `manager-declarations.js:350`, `:743` and `:863`. A consumer whose vocabulary
comes from an API cannot supply one: the declaration is built at module scope, the API needs `game`, so
the literal captures the consumer's own fallback and the field then rejects legitimate content --
registering cleanly with the wrong vocabulary.

**This is a missing capability, not a missing check.** A thunk is rejected loudly at registration, and
`api.importer.registerDeclaration` passes through to the same validation, so a cross-module consumer gets
the same throw. Nothing is silently unvalidated. Do not "fix" this by adding a guard -- the guard is
already there and correct. What is missing is a way to express a vocabulary that is not known until a
world exists.

Fix: accept a callable and resolve it at use time, at those three consumption sites, keeping the
registration guard for everything that is neither array nor function. Note that an INTRA-repo consumer
needs none of this -- `scripts/utility-geography-vocabulary.js` is a leaf with no `const.js` dependency,
so a Blacksmith declaration can static-import `HABITAT_KEYS` and stay headless. This is only for
consumers who must come through the API.

**Verify:** a field group declaring `values: () => api.geography.HABITAT_KEYS` validates against the
live vocabulary, a payload outside it fails naming the field, and `values: 42` still throws at
registration.

### The authoring SURFACE does not read the registry (raised 2026-09-02) -- Phase 2

**This is a consumer-zero violation, not a missing feature.** Blacksmith's three journal profiles -- `area`,
`location`, `encounter` -- are ordinary declarations, registered exactly as a satellite's is. They get
Realm/Region/Site, a folder field, image pickers and the Encounter/Conversations/Rewards dropdowns from
KIND-level getters (`registry-json-import-journals.js:1438-1444`), and `registry-json-import.js:390` reads
`promptFields` from the kind and from nowhere else. A registering module gets a guidance textarea.

So Blacksmith enhances its own declared profiles through a side channel no declaration can reach, which is
precisely what "Blacksmith is consumer zero" forbids. Called out by the author, and Bibliosoph supplied the cases: all three of
their content types need the same thing, which is the test of whether it is general rather than theirs.

**It is the second instance of one pattern**, and naming the pattern matters more than either instance:
each subsystem honoured the declaration while the AUTHORING SURFACE stayed wired to Blacksmith's own
hardcoded structures. Construction, validation, routing and (as of today) the template dropdown all read the
registry. The prompt UI does not. A satellite can describe its data perfectly and cannot ask the author a
single question about it.

The shape that would fix it is the one `templateOptions` just took: declaration-level `promptFields`, unioned
with the kind's. The natural form costs little because it reuses what a declaration already has -- a field
that declares `values` can request that the author be asked for it once, with the answer constraining the
whole generation rather than being authored per record. Bibliosoph's three cases are `category` (it decides
the container, so without it a generation scatters across journals and the GM re-files by hand), `severity`
(every numeric constraint they publish is severity-scoped, so fixing it up front collapses conditional
guidance into fixed numbers), and a count.

**Deferred deliberately.** The importer is frozen until the injury import is proven in a running world;
adding an authoring surface on top of an import path that has never landed a page would be building on
static verification. Recorded now so the kind-level getters are read as pre-declaration residue rather than
as the intended design, which is what they start to look like the longer they are the only path.

**Verify:** a satellite registering a declaration with a `values` field can have the author asked for it,
and the answer reaches the generated prompt -- with no edit to any kind.

### Two constraints a declaration cannot express (raised 2026-09-02)

Both found against Bibliosoph's injury page model, so both have a real consumer rather than being speculative.
Neither blocks the injury handover -- a profile declares the widest legal envelope and states the scoping in
`guidance` -- but that validates the outside while only documenting the inside.

- **A bound conditional on a sibling field.** `damage` is 0-5 when `severity` is minor, 6-10 when moderate,
  11-18 when major; `modifiers[].value` caps at +/-1, +/-2, +/-5 the same way. `min`/`max` are static per
  field. `requiresWhen` gates a field's PRESENCE on another field's value, never its RANGE.
- **A conditional emptiness.** `flavor` is ignored whenever `statuseffect` is not `none`. `mustBeEmpty` exists
  and is unconditional -- confirmed by reading the evaluator, not assumed.

Also raised there and worth keeping together: **profile-level guidance prose.** `guidance` is one sentence by
design, because it feeds the template comment, the guide line and the prompt line alike. Bibliosoph's schema
needs a paragraph -- that `damage` is a PERCENTAGE of max HP rather than flat, and why -- and Blacksmith's own
Area prompt already carries 96 lines of exactly that. Field groups already have a `preamble`; the same at
profile level is the shape. See "Derive the prompts' SCHEMA LOCK" above, and
`architecture-importer.md`, "A prompt is a third reader".

**Verify:** a declaration expressing a severity-scoped band rejects `damage: 12` on a minor injury and accepts
it on a major one.

### Geography and the journal importer: three changes owed by importer step 8 (opened 2026-08-31)

Scene geography shipped its data model, API and Scene Config tab; the importer half did not, and was held
because every call site sat inside the `area` and `location` builders the declaration rewrite was about to
re-found.

**That rewrite has now landed and these were not absorbed by it.** Verified against the code on 2026-09-02:
`saveCampaignGeography` still writes all four world settings unconditionally, `api.geography.get` is called
nowhere in `registry-json-import-journals.js`, and `locationUuid` is never written -- the `scenetitle` string
match is still the only join. The hold has expired, so these are now simply owed, and they are the reason
step 8 is not closed:

- **`saveCampaignGeography()` (`:694`) loses its unconditional write-back.** An import records geography
  onto the scene flag it was launched from; the four world settings are written only by the settings UI.
  Today every import overwrites them, which is why they describe wherever the last import pointed.
- **The Area/Location prompt prefills from the active scene**, via `api.geography.get(scene)`, falling
  back to the campaign defaults when there is no scene in context. `buildLocationPathHint()` (`:731`) and
  `applyAreaJournalGeography()` (`:750`) are the substitution points.
- **The Area importer populates `locationUuid`** when one run creates both a scene and a Location entry.
  That kills the `scenetitle` string match (`:597`) as the only join between the two.
- **A FOURTH statement of the geography field list, in a file type no sweep covered.**
  `prompts/prompt-location.txt` states realm/region/site/area three times each -- in the emitted JSON
  skeleton, in a placeholder template, and as authoritative per-field descriptions (`:45-52`). Three
  copies were consolidated onto `GEOGRAPHY_FIELD_LIST` on 2026-08-31; this is the one that was missed,
  because it is prose in a `.txt`. It cannot derive mechanically the way the other three did, but it is
  the same drift risk, and the prompt is what the AI is told the schema is. Fold it in when step 8
  derives the SCHEMA LOCK sections -- the geography half should come from the field list, not be
  re-typed alongside it.
- **Two template surfaces the line numbers above do not name**: `templates/journal-location.hbs:46-48`
  renders the Geography section from `strGeography`, and `templates/window-json-import-body.hbs:60`
  and `:133` iterate the import dialog's geography fields. Neither is a defect; both are the same
  feature's surface, and a sweep over `.js` alone does not see them.
- **Environment travels with that write, not into the journal.** Environment is a geography field like
  the other four, so a payload carrying `sceneenvironment` (Regent sends one; nothing here reads it)
  reaches `api.geography.set(scene, {environment})` alongside the rest. It is deliberately not a template
  field, a guide entry or a prompt line -- nothing in the journal path composes it, and declaring a field
  no composer reads offers an author something read by nothing. Pass the payload value through
  `normalizeHabitats` rather than trusting it: an inbound array is exactly the untrusted shape that
  function exists for.

One edge left open deliberately: an Area import launched with no scene in context records geography
nowhere. Defensible, but silent -- decide during step 8 whether it warrants a notice.

### A Scene Config button, for a module that wants its own window (opened 2026-08-31)

Asked for by Artificer, who want to own their submit: a tab cannot guard its own fields, because the sheet
owns the form. Deliberately **not** an extension of `registerSceneConfigTab` -- Foundry already fires
`getHeaderControls` with `hookResponse: true` (`client/applications/api/application.mjs:641-644`), so a
header control needs no DOM surgery and cannot lose a render race. The tab injector exists to survive
`_replaceHTML`; a button does not have that problem and should not inherit that machinery.

Shape: `api.registerSceneConfigButton(id, {label, icon, onClick, visible})`, wrapping the hook. Not urgent
-- Artificer will not build against it until after the environment migration, since habitats are the part
leaving their tab.

**Verify:** a registered button appears in the Scene Config header, opens the consumer's window, and
survives the sheet re-rendering; unregistering removes it.

### Window presentation is per device and should be per user

Favourites, sorting and window sizes are user settings, remembered across every device a person logs in
from. Notes favourites and the notes sort already are, as User flags. `BlacksmithWindowBase` writes position
and size to `localStorage` (`window-base.js`, `_positionKey`), so a second machine starts fresh.

### Macro windows: more than one, and holding more than macros (opened 2026-08-27)

Two asks against `window-macros.js`. **Multiple named sets** -- Soundboard, Combat, and so on, open at once:
blocked by `MacrosWindow.activeWindow` being one static slot, the fixed `DEFAULT_OPTIONS.id` that
ApplicationV2 keys its registry on, and one `userMacros` setting rather than one per window. Migrate the
existing list into a default set rather than stranding it. **Anything with a UUID** -- items, journals,
actors, tables, scenes -- a slot holds a document reference and does the sensible thing with it; the drop
handler, the run action and the empty-slot rendering are the three places that assume Macro.

### More control over the left menubar zone versus the hamburger (opened 2026-08-27)

Tools are placed by `zone` at registration and the hamburger is overflow the user cannot influence. A user
should decide which tools sit as icons without a module changing its registration. Per user, not per world.
Note the trap at `api-menubar.js:3057-3110`: the layout signature decides whether a rebuild happens at all,
so anything moving a tool between zones must change that signature or the move will not render.

### Display-only secondary bar items are styled as buttons

`.secondary-bar-item` styles every item as a button -- fill, border, radius, pointer cursor, hover lift --
so `info`, `progressbar` and `balancebar` each strip it locally. A hover lift on a number that cannot be
clicked is an affordance that lies. The four-part sequence, including state-driven colour and the sizing
basis that forces the combat bar to redeclare five variables per row, is in
**`documentation/plans/plan-readout-widgets.md`**. Worth doing now: real-time stats are about to make heavy
use of the readout vocabulary.

### Contributed actions by subject

Plan: **`documentation/plans/plan-contributed-actions.md`**. A module declares an action belongs to a
subject, a surface declares it displays that subject, Blacksmith matches them without knowing what either
means. Folds in three hand-wired sibling references that are this feature special-cased. Has a prerequisite:
confirm the `hasCustomTemplate` gate on the secondary-bar context-menu path works for hybrid bars.

### Menubar API: move built-in tool registration out

`api-menubar.js` is both the registration surface and a registrar of Blacksmith's own tools. **Much smaller
than it was** -- three registrations remain. Move them into a manager that calls `registerMenubarTool`.

### Toolbar phase 4: testing and validation

Phases 1-3 are done. Test registration and unregistration, and verify compatibility with existing modules.

### Journal Tools: rebuild, not refactor

Plan: **`documentation/plans/plan-journal-tools-refactor.md`**. Correctness, not clunk: findings 4-10 of the
2026-07-18 review stand, including first-occurrence replacement bugs, an li with two links having both
overwritten, keyword-luck section gating, no preview and no undo for entity linking, and unescaped
interpolation of journal HTML into results (`_renderSearchResults`). **Direction (author, 2026-07-19): the
real frame is automated cleanup of Foundry artifacts** -- entity linking and search/replace are the seed of
that tool, not the whole of it. Escaping (finding 9) is small and worth doing ahead of the refactor.

### Request Roll cannot be fully disabled

`requestRollShowInFoundryToolbar` only hides the Foundry-toolbar button; there is no master off-switch, and
the toggle implies more off than it delivers. Design the gate first against the §8 load-gate model, then
implement across the button surfaces and the API entry points.

---

## Rolls and cards

### Chat cards: finish the parts system

Plan: **`documentation/plans/plan-chat-cards.md`**, which now carries the full remaining list -- stats
simplification, the interactive cards, the skill-check and stats-card migrations awaiting live verification,
imported journal page styling, and the CSS consolidation that cannot happen until they are verified.
Verification owed is in `testing/chat-cards.md`.

### Glowing roll callouts on the canvas: hit, miss and damage

An on-canvas flash of the arithmetic when a roll resolves -- `20 + 5 + 5 + 1 = 31 Critical Hit!`,
`2 + 3 + 6 = 11 Piercing Damage!` -- not a window and not a card. Big glowing text over the canvas that
appears and fades. Styling follows the cinematic VS: `.cpb-cinematic-vs-flame` and the `cpb-vs-flare`
keyframes in `styles/window-roll-cinematic.css:346-372` -- four stacked shadows from tight-and-white to
wide-and-red, which is what reads as fire rather than a halo. Honour `prefers-reduced-motion`, as that
rule already does.

Subscribes to `blacksmith.rolls.attackResolved` and the damage lane via `api.rolls.on()`; it is a
consumer of the rolls API, not a new detection site.

**The payloads do not carry the arithmetic.** The attack outcome has `d20`, `total`, `isCritical` and
`success` but no term breakdown, so `20 + 5 + 5 + 1` cannot be rendered from it today -- the parts have
to come off the `Roll` and be added to the outcome. Decide there whether that is a new field on the
outcome or a formatted string, since every subscriber inherits it.

**Damage is the harder half and needs a decision before any UI.** `damageResolved` fires on damage
*applied* (`Actor#applyDamage`), not on the damage roll -- so it can say "11 piercing" from its `damages`
breakdown but cannot say `2 + 3 + 6`, and it fires once per target rather than once per roll. A callout
showing a rolled total needs the damage ROLL, which nothing currently emits.

Open questions the author owns: who sees a callout (roller only, everyone, GM-gated), what happens when
several resolve at once, and whether it respects the outcome's `visibility` -- a blind roll flashing its
total over the canvas would leak it.

Verify: an attack and a damage roll each produce one callout with correct arithmetic and label; a
critical reads as such; reduced-motion shows the static shadow stack; a blind roll shows nothing it
should not.

### Roll outcome classification: migrate the last two detection sites

Phases 1-3 shipped; phase 4 is in `plans/plan-rolls-classification.md`. Remaining legacy sites:
`utility-message-resolution.js` and `utility-midi-resolution.js`, both used by `classify()` with no hook
emission. **Blocks Bibliosoph's crit/fumble/reaction automation.** Follow-up: carry
`attackerTokenId`/`itemUuid` on `damageResolved` where resolvable.

### Rolls API: phase 2

`module.api.rolls` and `api-rolls.md` shipped. Remaining: internal migration, and optional stats-combat
dedupe consolidation.

### Roll system: respect the selected system

`processRoll()` ignores `diceRollToolSystem` and is hardcoded to the Blacksmith roll path
(`manager-rolls.js`). Implement the Foundry path when selected and document it in `api-rolls.md`.

### Request-side roll modes and explainer: live verification

Both shipped (`rollAdvantage` with `lockRollAdvantage`, and `explanation`). Bibliosoph's treatment rolls
currently state the required mode in the title and sniff the formula for `2d20kh`/`2d20kl`; both items exist
to let them delete that. Verification steps are in `testing/verification-queue.md`.

### Player-facing messages should be toasts, not Foundry notifications

Blocking a player's move warns through `ui.notifications.warn` -- Foundry's chrome in Foundry's voice --
while the movement-mode change two hundred lines earlier announces through `ToastAPI.show` with our icon.
One file, two vocabularies, and the one the player sees more often is the borrowed one.

### Toast system: phases 2 and 3

Phase 1 shipped and verified. **Phase 2** -- an `actions: [{label, onClick}]` button row for multi-choice
toasts -- is unblocked. **Phase 3** -- `api.toast.send({recipients})` riding `api.sockets` -- is gated on
the socket rewrite. Chat-noise migration candidates and the "stays in chat" list are in
`architecture-toast.md`; each migration is its own change with its own verification. The turn-notification
toast is **on hold by author decision**.

### Readout widgets: `segmentchip`

Not scheduled. Its justification was width and that has been met by other means. **What would change the
answer:** a readout with three or more parts whose proportions matter -- damage by type, party composition.

---

## Tags and flags

### Tags: the gaps Librarian's adoption exposed

Codex adoption shipped 2026-08-25 (342 entries); **quests have not migrated**. Do not build these
speculatively -- each waits for a consumer to say what shape it needs.

- **Tag changes are not announced to other clients.** All three hooks fire with `Hooks.callAll` locally
  (`manager-tags.js:464`, `:656`, `:683`) and nothing emits. The data reaches every client via
  `updateSetting`; the announcement does not, so a UI built on the hooks goes stale. **This is
  player-visible** -- a GM renaming a tag leaves every player's cloud showing the old vocabulary, which is
  the failure least likely to be reported. Workaround given to consumers: listen to `updateSetting`. A real
  fix means the GM announcing after `_applyMutation` so the payload survives the socket.
- **`moveRecord(contextKey, oldRecordId, newRecordId)`** is hand-rolled by one consumer. Librarian carries
  tags across a document replacement in three calls, correctly. **One shipped consumer is not the bar** -- a
  second is the trigger. Whatever is built must preserve their ordering: the delete comes last, so an
  interruption duplicates rather than orphans.
- **A bulk assignment write** is O(N) settings writes; Librarian's migration was 342. Wait for evidence it
  is too slow.
- **A bulk rename is not wanted on current evidence.** Recorded because the opposite is easy to assume from
  vocabulary size. Do not read a singleton count as a rename count -- that inference was made here once and
  Librarian corrected it.

### `TagWidget` `mode: 'filter'` is declared and inert

`activate()` returns immediately because the filter branch renders no `input[data-tag-value]`
(`widget-tags.js:88`), so the toggles are wired to nothing. Implement it or delete the branch and the
`filterItems` half of `prepareData` -- do not leave it. **It is not a record filter**: it toggles
`tagVisibility`, a per-user display preference, and should not be sold as one in `api-tags.md`.

### Unified Flags: finish the pins storage migration

Infrastructure is complete and journal pins are wired; docs are in `architecture-flags.md` and
`api-flags.md`. Remaining: `deleteTagGlobally`/`renameTagGlobally` must also update `flagAssignments` for
the pin context; `api-pins.js` tag methods delegate to `FlagsAPI` behind their existing signatures; after
one release drop `pin.tags[]` from the schema; migrate the `pinTagRegistry` setting to `flagRegistry`.

---

## World clock and time

### One time surface, exposed to the suite

Plan: **`documentation/plans/plan-time-api.md`**. Five table-facing wall-clock timers, each with its own
tick, persistence and pause semantics, and "fire the warning once" implemented twice independently. Three
surfaces, deliberately not one: `countdown`, `schedule`, `session`. **World time and wall time stay
separate** -- merging them would be the third time that mistake was made. Each step is finished when the
old interval is *deleted*, and consumers come before further migration.

### A calendar duration formatter (requested by Cartographer, 2026-10-18)

`formatMoment` formats a moment; nothing formats a **span**. Wanted on `api.worldClock` (or the calendar
API, whichever owns the calendar's units): seconds in, string out, built from the calendar's own
`secondsPerMinute` / `minutesPerHour` / `hoursPerDay` rather than 86400, with `{ largestUnits: 2 }` giving
"2 days, 4 hours". Cartographer uses it for travel ETAs. Medium priority (the author's ranking; Cartographer
calls it low) -- nothing of theirs is gated on it.

**Decided 2026-10-18: the time surface stays read-only.** No `setMode` / `pause` / `resume` for siblings;
the clock is the table's, not a module's. Revisit only on a real need.

### The interruptible rest

Plan: **`documentation/plans/plan-interruptible-rest.md`**. The one genuinely novel piece of what remains
of the world clock. Weather, calendar events and a morning briefing are siblings' work, not ours, and are
tracked in `TODO-GLOBAL.md`.

### A Scene Config notice for clock-driven darkness

A GM opening Scene Config on a clock-driven scene sees the Darkness Level slider at a value they did not set
with nothing saying why. Deferred because it means injecting into `renderSceneConfig`, and the last module
to do so lost its tab to a render race against `_replaceHTML`. Read the same scene flag the driver uses
(`DarknessManager.FLAG`) and survive the sheet re-rendering underneath. Shares a surface with the scene
geography work in `plans/plan-scene-geography.md` -- build one injector, not two.

---

## Design system and CSS

### Stylesheet cleanup: retrofit the neutral overlay tokens

Flagged by the author as a critical effort soon; this is the mechanical part. Four neutral overlay tokens
were added 2026-08-08 because the token set had no translucent neutral at all, and only the context menu
icons use them. **Verify:** after the pass, no hex literal in `styles/` matches a value defined in
`vars.css`.

### Design system: make it upstream of the component docs

Typography is partly tokenised; the `cpb-`/`blacksmith-` prefix split is resolved for the parts system; the
`.bh-` namespace is unused and its reservation is dropped. What remains is the token-adoption pass that
makes the design system govern the CSS rather than describe it.

### Application windows: give the standard window family its own namespace

Windows are two kinds, and only one has a name for itself. Tool windows are `blacksmith-tool-*`; the
standard five-zone window (`BlacksmithWindowBaseV2`) is spread across `blacksmith-window-*`, which does not
say which kind it is. Rename it as the **Application Window**, namespace `blacksmith-application-*`, so the
suite has two window types with two prefixes. The classes are a public CSS contract that satellites use
(`blacksmith-window-template-*`, `-section`, `-btn-*`, `-panel-card`), so it needs old names kept as aliases
for a release and a pass over every sibling. The action-bar buttons `blacksmith-window-btn-*` are shared with
Tool windows today and need a decision. Do it after the Tool controls phases land, so the Tool family is
complete first, and write a plan before touching a class. **Verify:** no `blacksmith-window-*` class is
referenced by Blacksmith or a sibling except through its alias.

### Dead CSS from the design-system audit

`--blacksmith-variant-timeline-*` duplicates `--blacksmith-variant-info-*` -- both are the same rgba.
**`styles/widget-tags.css` (154 lines) is unlanded, not dead -- do not delete it**; it appears in no import
chain because the widget has not landed.

---

## Performance

### Player frame rate: investigate before optimising anything

**Not started, deliberately.** In the 2026-08-19 session the GM ran at 30-45 fps with a max framerate cap
set, and two players reported slow graphics -- one at roughly 10 fps on an older MacBook Pro. Nothing here
is a confirmed defect in this module. Establish what is actually slow, on whose hardware, before changing
anything.

### Scene "burden" calculator

No way to quantify how expensive a scene is before players hit it, and the costly scenes are the
counter-intuitive ones. Three phases: score the current scene from its document and canvas state; calibrate
against known-good and known-bad scenes; then optionally advise on `canvasReady`. Nearest pattern is
`utility-performance.js` -- dynamically imported, surfaced via the hamburger, gated behind its setting.

### Settings and feature gating

The load-gate model is `architecture-blacksmith.md` §8. Open: combat and player stats stay in the bundle via
static imports even when tracking is off; the combat timer is correctly gated but still statically imported.
Both are dynamic-import candidates that would shrink the cold path.

### Audit `requiresReload` now that change handlers are live

Many settings carry `requiresReload: true` from the era when change handlers were dead. Per-setting
decision: drop it where the live handler fully applies the change.

---

## Cross-cutting surfaces

### A trigger engine: sources, actions, and the wiring between them (opened 2026-11-03)

Region behaviours (`api.regions`) can already fire a roll request, a callout, a sound and a tile; pins, notes and combat events could drive the same things, and each driver would otherwise rebuild every action. Wanted: an `api.actions` registry (an action is a label, a field declaration and a `run(context)`), with drivers adapting their own events into one context, and conditions limited to a short fixed list (who triggered it, pass or fail) rather than a language. Roll actions emit an outcome, so "on pass" and "on fail" are slots that hold other actions; Request a Roll already reports each result (`onRollComplete`, `blacksmith.requestRollComplete`).

Minstrel already has a rules engine of this shape (`scripts/manager-automation.js`: triggers OR, condition groups AND, clauses folded left to right, importance, `delayMs`, sanitize on read) but with one action and first-match-wins ranking, which suits ambience and not a trap. Reuse its vocabulary so a later merge stays possible; do not touch Minstrel yet. Minstrel would register Play Sound Scene as an action, so audio stays its lane. Open: run all matching actions or pick a winner; where the shared editor lives (the authoring form is the expensive part, and pins and notes have no Foundry-drawn form). Needs a plan in `documentation/plans/` before any code. Sequencing belongs here and not on each behaviour: Foundry runs a region's behaviours independently, so a Delay between two of them is impossible there; the engine's ordered action list carries a per-step delay (a client timer, lost if that client reloads mid-wait; Only once spends at the trigger, and a region reset cancels pending steps). Parked by the author until there is time to do it properly.

### A shared Icon Picker: one component, a field for sheets, and three windows migrated (opened 2026-11-03)

There is no reusable icon selector. Three windows each carry their own: Configure Pin has the full searchable, categorised Font Awesome library fed by `resources/pin-icons.json` (ported from Squire's note icon picker, with an icon mode and an image mode); Send Toast (`scripts/window-toast-send.js`) has a small hardcoded `TOAST_ICONS` grid; the Roll Builder (`scripts/window-rollbuilder.js`) has an icon text box and a swatch palette. Every other icon field, including Show Callout, Show Toast and Post to Chat on a region, is a plain text box where the author types a Font Awesome class.

Wanted: one Icon Picker built from the pin window's library, in two parts. (1) A popover or window with search, categories and the current icon highlighted, also callable by satellites as `api.iconPicker.pick({ current })`. (2) An `IconField`, a `StringField` subclass overriding `_toInput(config)` (the same trick as `longText` in `scripts/manager-region-behaviors.js`), showing the current icon with a Change button, for region behaviours and any other DataModel sheet. Blacksmith is consumer zero: migrate Configure Pin, Send Toast and the Roll Builder onto it and delete their private lists in the same change; the region behaviours adopt `IconField`. The pin window's image mode (a picture, not an icon) stays in the pin window. Needs a Design System entry under `documentation/designsystem/` and an architecture note. Moderate, not quick. Agreed with the author to start after the next build.

### Away: a player status for the whole table, replacing the Stage Manager marks

Plan: **`documentation/plans/plan-away-status.md`**. A flag on the player's own user, a visible indicator, a party toast when they step away, an optional message, an "Are you back?" prompt on activity, and `api.away` so request-a-roll can tell the GM to roll for an away player. Replaces the Stage Manager's Away and Do Not Disturb marks. **Phase 1 is built (2026-10-27) and not yet seen in a running world:** `scripts/manager-away.js`, architecture in `architecture/architecture-away.md`, the public calls in `api/api-away.md`, verification in `testing/away.md`. Phases 2 to 4 remain (the "Are you back?" prompt, request-a-roll and other consumers, detection); see the plan.

### Stage Manager: see and move a split party from one place

Plan: **`documentation/plans/plan-stage-manager.md`**. When the party splits the GM flips between chat and the
scenes tab for every move, and Foundry shows nowhere who is on which scene. A Tool window of stage cards with
player chips, drag to move (`Scene#pullUsers`), a stored player-to-scene map re-applied on connect, and
a chat button that toasts a stage, a lobby mode (Away is its own status, above). **Both slices are built (2026-10-26) and not yet seen in a running world:** `scripts/manager-stage.js`, `scripts/window-stage.js`,
architecture in `architecture/architecture-stage-manager.md`, verification in `testing/stage-manager.md`. Slice 2 (say to this stage, the lobby scene) is in the same files. Decided 2026-10-26: it lives in Blacksmith, and the first
slice is the panel, drag to move, and the stored player-to-scene map with a re-apply when a player loads.
Answered from the author's world: a player client does hold a scene that is not active, a pulled view does not
survive a reload (so the map and the re-pull are required), and combats run side by side across scenes, even two
in one scene. The panel carries no note about what stays global (audio, chat, the clock, pause); the architecture document states it. The combat
tooling that reads `game.combat` needs its own audit, tracked separately. **Verify:** each open question answered
in a running world, and both slices walked with two clients on two scenes.

### One participation list, owned by Blacksmith

Plan: **`documentation/plans/plan-participation-list.md`**. A camera, stream or bot account is not a person,
and at least four modules derive different behaviour from that one fact. The list has already been built
twice with different homes. Three things settle before code: the name, migration of `toastExcludedUsers`,
and whether Herald migrates back.

### Voting: who can vote, and who can be voted for

Two separate filters. **Who can vote** has a rule -- a logged-in non-GM owning at least one `character`,
snapshotted per vote -- and no configuration. **Who can be voted for** has no concept at all. The open
question is per-vote configuration in the Create Vote dialog versus a standing world setting. The standing
"not a person" case belongs to the participation list above, which voting should consult.

### A consumer cannot tell a degraded `ready` from a healthy one (opened 2026-08-31)

`BlacksmithAPI.waitForReady()` only ever resolves, and `bailOutOfReady` (`blacksmith.js:470-492`) calls
`markReadyForConsumers()` after a failure on purpose, so a consumer that fails loudly beats one that hangs
forever. That part is right. What is missing is the other half: nothing on the public surface says *which*
resolution a consumer got, so "Blacksmith is up" and "Blacksmith gave up and handed you a half-built API"
are the same await. A consumer that hard-cuts to our data instead of its own then reads absence as truth.

Raised by Artificer while scoping the scene-geography hard cut (`plans/plan-scene-geography.md`,
workstream 3), which needs a migration-complete signal built on this. Wider than that plan, so it is here.

**Shipped 2026-08-31 as `readyStatus` / `waitForReadyStatus()` / `isHealthy()` on `BlacksmithAPI`.**
`bailOutOfReady` records the failed stage before marking ready, so a consumer waking on the resolve sees
the degraded status rather than racing it. What remains here is the doc pass and a harness check that
forces a bail-out; the surface itself exists.

**"Fail loudly" is not loud for a consumer registering settings, which raises the bar here.** Raised by
Artificer 2026-08-31. `game.settings.register` runs once per key and refuses re-registration, so choices
derived from a degraded API are not a temporary degraded state that recovers -- they are a permanently
unusable dropdown that a reload does not fix. The degraded-ready design assumes a consumer that fails
visibly and retries; a consumer that registers settings gets a silently empty control outliving the
session. So the signal cannot merely report "ready finished"; a settings-registering consumer has to be
able to refuse to register at all.

**Verify:** force a bail-out (throw in one `ready` stage) and confirm a consumer awaiting readiness can
distinguish degraded from healthy without reading the console, and that a consumer building settings
choices from the API can tell before it calls `register`.

### Overall party reputation, for external consumers

Reputation is per-scene and nothing aggregates it. Squire wants an overall value, so this is **API surface,
not an internal helper** -- get the shape right rather than widening it later.

**Settle the sentinel first, because the aggregate cannot be honest without it.**
`getPartyReputation` returns `0` for a scene with no entry (`manager-reputation.js:99`, `:105-107`), and `0`
is also the centre of the -100..+100 scale, so "neutral" and "never set" are the same value and any mean
drags toward zero. Absence has to be representable -- a missing key, not a number. Storage moves onto the
scene flag in `plans/plan-scene-geography.md` (workstream 4), which is where the distinction becomes
possible; whether that lands first or the API is written against the current storage is the open call.
Also open: whether reputation is party-keyed (`{partyId: value}`) from the start -- cheap now, a second
migration later -- and whether "overall" means the mean of scenes with an entry or a campaign-level value
with scene reputation as local colour.

**Verify:** a scene never set reports unset rather than 0; a scene explicitly set to 0 reports neutral; the
aggregate excludes the unset ones.

### Compendium mapping wants a custom settings panel

The real fix, and why automatic mapping and the source checkboxes were removed rather than repaired: a row
of numbered dropdowns is the wrong control for an ordered list. One panel per type, drag-and-drop ordering,
add and remove, no slot count. Two things to carry over: the ordinary settings page keeps working for anyone
who does not open the panel, and the panel needs the full unfiltered `getAllPacks(type)`.

### Asset sources: let a module supply the image library

Image and sound choices in settings should be able to come from Coffee Pub Vault when it is installed and
selected, and a user should be able to point them at their own library instead. Plan:
`documentation/plans/plan-assets.md`.

### Consider `api.inventory.transferContainer()`

Deliberately left out: one-to-many creates plus many source deletes breaks the singular return shape, makes
quantity splitting meaningless, and turns rollback into N deletes plus N restores. That reasoning still
holds; recorded so it is not re-litigated without new evidence.

### Move media under a single `assets/` folder

`images/` (466 files), `sounds/` (135) and `themes/request-roll/{images,sounds}` (16) into `assets/`.
**Deferred 2026-08-13, and it needs a migration tool rather than a `git mv`**: 95 code references are
greppable, but world settings, journals, tiles and playlists already hold paths at the old locations, and
only a tool that walks those documents can move the files without breaking a live world. Writing the tool is
the bulk of the work; it belongs in `utilities/` and should report what it changed.

---

## Foundry v14

`documentation/plans/plan-migration-v14.md` is the migration guidance for the whole suite. This is the narrower
list: v14 breakage observed in a running world. `module.json` declares `maximum: 14`, so these are ours.

### Prove the Scene Config tab injector in a POPPED-OUT sheet on v14

**Mostly done -- measured live on 14.367, 2026-09-09.** The sheet restructure is real (`lighting` and
`ambience` gone, `environment`/`levels`/`visibility`/`misc` new) but both anchors survived, and the
injector produces exactly one nav entry and one panel on first render, after a forced re-render, and
after switching tabs away and back -- so v14's async `_insertElement` does not defeat the duplicate guard.
The nav entry is an `<a>`, matching core's own; the old `useButton` worry recorded in the testing doc was
inverted. Clicking activates the panel, and the Time of Day checkbox round-trips a save to the document.

**What remains is the pop-out, and only that.** The injector builds nodes with `document.createElement`
against the *host* document; a detached window is a different `document`, which is the classic failure and
the one thing nothing above exercises. It **cannot be driven from a script** -- `detachWindow()` leaves
`app.element` null with no second page appearing, consistent with the browser blocking a `window.open`
with no user activation. Needs a human clicking the pop-out control; same class of gap as drag-and-drop
into a popped-out window. By-hand steps in `testing/v14-darkness.md`.

**Settled 2026-09-03, do not re-investigate.** The `canvasReady`-never-fires-on-load bug was
`DarknessManager`'s alone: all ten registrations were audited and every other one already reaches its load
work by another route. See `architecture-blacksmith.md` §9A.

"The darkness control does not change darkness in v14" was
wrong: a schema probe on a live v14.364 server confirmed `environment.darknessLevel` and
`environment.darknessLock` are both unchanged, the `animateDarkness` update option is still honoured, the
lock still strips `darknessLevel` pre-update, and v14's new `Level` document carries no environment of its
own -- so Scene Levels does not supersede scene-wide darkness. The real cause was a scene that had never
been opted in, plus a `canvasReady` handler that never ran on load. **Foundry's published
`SceneEnvironmentData` typedef is wrong** and names the lock `darknessLevelLock` in the v13 and v14 docs
alike; settle a field name against `CONFIG.Scene.documentClass.schema`, never the docs site.

---

## Documentation

Per-doc audit findings: **`documentation/plans/plan-doc-audit.md`**.

### Rewrite `architecture-socketmanager.md`

**#1 post-reset effort (author, 2026-07-17)**, ahead of the design-system work: sockets and hooks are the
two systems siblings actually break against, and the hook doc has already been rewritten. 67 of 83 symbols
are phantom and four have only ever existed in that file, in any commit. Most dangerous: it invents a
security model, where reality is `_isLocalRecipient()` filtering **on receipt** and both transports
broadcasting to every client. **Do not delete it** -- the socket layer has no other contributor doc and its
migration-plan section is real. Write a sockets harness suite before the rewrite so it has a regression net.

### Fix `architecture-blacksmith.md` §3.1

The map a new contributor reads first, and it contradicts itself: §3.1 claims `hookCanvas()` registers four
hooks (it registers none) while §9A says so correctly, and it lists the lifecycle phases in the wrong order
with the phase numbers right. Also names four phantoms. §9A's `removeCallback` trap is stale -- delete it.

### The rest of the audit

`architecture-rolls.md` diagrams and API reference still encode the old four-function flow.
`architecture-toolbarmanager.md` is 20 phantoms and ~60% superseded plan. `architecture-tags.md` needs a
rewrite but **fix the code split first**. `architecture-stats.md` is ~66% decision memo. `architecture-xp.md`
and `architecture-pins.md` are keep-with-fixes. `architecture-token-naming.md` is the model doc.

### Publish the importer docs

`api/api-importer.md` and `architecture/architecture-importer.md` are the only held pair, and a published
doc already links the held one -- a live broken wiki link. **Gate:** the import work lands and passes live
testing, then both are audited against the finished code and added to `PUBLISH`.

### Grow the harness as APIs are touched

**The rule that keeps it honest:** a harness asserting a stale contract is worse than none, because it
manufactures confidence. Update the suite as *part of* the change that alters an API. Next suites, in order:
`hookManager` and `sockets`, then `tags` and `toast`. **Not covered anywhere: cross-client behaviour** --
every check runs on one client, so socket targeting and receipt-side filtering cannot be asserted
headlessly. Candidates to absorb: `utilities/api-toolbar-test.js` and `utilities/toolbar-targeting-test.js`.

---

## Technical debt

### jQuery detection pattern

v13 removed jQuery from the core UI stack, so `html` parameters are native DOM. 74 detection instances
across 5 categories; the audit report is `documentation/jquery-detection-audit.md`. Remove those where the
source is guaranteed native (a `querySelector()` result), and fix at the source rather than defending.

### SocketManager is becoming a god class

It both manages sockets and holds business logic, and it imports six UI subsystems at
`manager-sockets.js:14-19`. It should only manage registration and cleanup, the way `HookManager` does.
Bundle with the socket doc rewrite above.

### Embedded other-module constants

`_Migration/panel-notes.js` embeds Squire's constants (`NOTE_PIN_ICON`, `squire-notes-pin-placement`).
Understand why, then move them to Squire, consume through an API, or document the coupling deliberately.

### Expand rulebook selection, phase 2

Phase 1 is compendium-driven. Decide whether curated presets are wanted on top of it.

---

## Backlog - unscheduled ideas

Not committed to, and carrying no design. Anything here that gains a design gains a plan first.

- **Targeted By** - some way to see who is targeting what.
- **Token outfits** - extend token artwork workflows. Historically tied to image replacement; revisit if a
  supported image pipeline exists in core or a companion module.
- **Multiple image directories** for token image replacement, with priority order. Same deferral.
- **Rest and recovery** - long and short rests with configurable food and water consumption and spell slot
  recovery.
- **No initiative mode** - GM manually controls turn order instead of rolling.
- **Export compendium as HTML** - for sharing, printing or archiving.
- **Auto-roll injury based on rules** - HP thresholds, criticals, massive damage. **Belongs to Bibliosoph,
  not here**; the rolls API they subscribe to has shipped. Moves to their list when wired.
- **CODEX-AI integration** - likely outside core Blacksmith. Clarify ownership before any implementation.
