# Tile Interactions Architecture

**Audience:** contributors to the Blacksmith codebase.

How a player uses a tile, and why it is built on the tile rather than on a region or a pin. The public surface is in [api-tile-interactions.md](../api/api-tile-interactions.md).

## Why the tile

A region does not follow a tile (a region attaches to a token only), so moving or copying an object meant moving or copying two things. A pin is DOM over the canvas, so it shows through fog and draws over tokens. A flag on the tile moves, copies and exports with it, and the art keeps Foundry's own lighting, fog and hiding.

## Files

| File | Holds |
|---|---|
| `scripts/api-tile-interactions.js` | The behaviour registry, the record on the tile, reset |
| `scripts/manager-tile-interactions.js` | Click, reach, roll, running behaviours, the cue, the GM's buttons |
| `scripts/manager-tile-behaviors.js` | Blacksmith's behaviours, registered through the public API |
| `scripts/window-tile-interaction.js` | The editor |
| `scripts/utility-roll-choices.js` | The roll dropdown, shared with the Request a Roll region behaviour |
| `scripts/utility-behavior-text.js` | Show Toast and Post to Chat, shared with the region behaviours |
| `scripts/utility-behavior-items.js` | Gather Items, shared with the region behaviour |
| `scripts/utility-tile-cues.js` | The cue animations: one shader on a mesh over the art |

## The record

`flags.coffee-pub-blacksmith.interaction` on the TileDocument: how the tile looks (`cue`, `animation`, `solidOnly`), `disabled`, `used` (the whole tile is spent) and `chains`. A chain is one trigger with its own who, distance, roll, `after`, `used` and `behaviors`, an array of `{ id, type, when, settings, state }`. The arrays are replaced whole on every write. `preCreateTile` clears every `used` and `state`, so a copy starts unused. "This tile" is therefore never stored as a UUID: Show or Hide Tile has a `self` setting, and its `tidy` turns the tile's own UUID into it on save.

## Chains and triggers

A GM thinks "when this, do that", so the trigger owns everything that follows from it, and nothing in one chain depends on which trigger set off another. A behaviour has no trigger of its own.

Pointer triggers start on the player's client, movement triggers on the active GM's from `moveToken`, which samples the path so a token cannot step over a tile unseen. Chains set off together run one after another (near, onto, off, then tab order), so a second roll window does not replace the first; one that ends or hides the tile ends the run. Writes on one tile also queue, across users.

`after` is what a chain leaves behind once it counts: nothing, itself spent, or the tile spent. It defaults to itself, so a hint cannot end the tile.

## A use

1. The player's client hit-tests the click or hover, picks the token, and asks the GM (`gmRequest` op).
2. The GM's client re-checks the tile, who may use it, the ownership and the reach.
3. With a roll, it asks that user (`askUser`), whose client opens `rolls.promptRoll` and returns the total. The GM compares it with the DC.
4. It runs the behaviours due for that outcome, in order, and writes `used` and the states. A failure counts only with `failUses`; a success counts when something ran, or when a passed roll had nothing to run.

Nothing is announced on its own: what the player is told is a behaviour. The built-in toasts are for refusals and setup problems.

The request returns before the roll, so it does not time out while the player decides. The GM's client keeps no record of a roll in progress: the player's client knows whether its window is open, and a reload forgets both together. An abandoned ask times out unheard.

## Platform facts it rests on

- Players get no pointer events on tiles, so `dblclick`, `pointermove` and `pointerdown` are read from the window and filtered to `canvas.app.view`. Hit-testing uses `mesh.containsCanvasPoint` with its own alpha threshold (0 for the whole rectangle), not the tile's `texture.alphaThreshold`, which Foundry sets to 0.75 for occlusion.
- Foundry's `setCursor` writes the canvas cursor only when its mode changes, so the hand pointer is re-applied on each move, one frame later, and the canvas's own style is put back on leaving.
- The tile HUD exists on the Tiles layer only, so on the Token layer the GM's right-click opens a `UIContextMenu`. It is taken on release, and only without a drag, because right-drag pans.
- Foundry 14 places a tile by its texture anchor, 13 by its top-left corner (`tileBox`).
- With core's Left-Click to Release Objects on, the first click of a double-click drops the token selection, so it is recorded on `pointerdown`.
- The cue is an additive mesh in `canvas.interface`, which fog does not mask. Its shader reads the art's alpha for the shape, with 16px of padding for the outline glow. It is drawn only where `canvas.visibility.testVisibility` passes, which returns false for a player on a scene without token vision, so that case is tested first.

## Limits

Reach and movement ignore tile rotation, elevation and transparency (movement does respect the floor of a layered scene). Reach is measured from the tile's rectangle whether or not transparent areas are ignored. The cue draws above a token standing on the tile.
