# Tile Interactions Plan

**Status:** Planned. Not started.

**Audience:** us.

Objects on the map that a player can use: a chest, a puzzle piece, a lever. The interaction lives on the tile, so
moving or copying the tile takes it along. It replaces the unreleased Gather Item region behaviour
(`scripts/manager-gather.js`), whose region did not follow the tile and gave no sign the tile could be clicked.

## Shape

An interaction is four parts, stored in a flag on the tile.

| Part | Settings |
|---|---|
| Trigger | Double-click. Reach in grid squares from the tile's edge. Cue: none, on hover, or always |
| Gate | Optional roll and DC, in the roll window with no chat card |
| Behaviours | An ordered list, added one at a time as on a region |
| After | Only once, with a Reset |

The cue defaults to on hover (hand pointer and highlight). Always adds a shimmer. None is for secrets: no pointer,
no highlight.

## Behaviours

Each is one entry in a registry: type, label, icon, fields, `run`, and optionally `reset`. `run` receives the tile,
token, actor, user and its own settings, and runs on the GM's client. Adding a behaviour is adding an entry; the
trigger, the gate, the tab and the storage do not change. Fields are Foundry data fields, so the tab draws itself.

First set:

- **Give Items:** items and quantity.
- **Play Sound:** sound and volume.
- **Show or Hide Tile:** this tile or another.

The registry is internal at first, shaped like `api.regions.registerBehavior` so it can become public without
changing the built-ins.

## Rules

- The player's client only asks. The GM's client checks reach, ownership and state, and does every write.
- A token under the pointer keeps its own double-click, and the GM's Tiles layer keeps editing.
- A pasted or duplicated tile starts unused.
- The cue never shows where the tile itself would not (hidden, fog, another level).
- Editing is an Interaction tab on the tile's config window. Reset is on that tab and on the tile HUD.

## Order of work

1. Prove the two unknowns in Foundry: the pointer (the canvas sets its own cursor on pointer moves) and a
   shimmer that respects visibility.
2. Registry, Give Items, the tile tab, trigger and gate, carried over from `manager-gather.js`.
3. Play Sound, Show or Hide Tile, the cue options, the HUD reset.
4. Remove the Gather Item region behaviour: its registration, `module.json` entry, `lang/en.json` keys, its row
   in `api-regions.md` and steps 40-45 of `testing/regions.md`. Write `architecture-tile-interactions.md` and
   delete this plan.

## Open

Whether another module may add behaviours (a market stall that opens a shop, for one). It decides whether the
registry ships as public API in the first version.
