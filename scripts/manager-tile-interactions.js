// ==================================================================
// ===== MANAGER-TILE-INTERACTIONS.JS ===============================
// ==================================================================
//
// Setting a tile off: the pointer and movement triggers, the cue, the roll, running the behaviours, and the
// GM's controls.
// The record and the registry are api-tile-interactions.js.
//
//   - Foundry gives a player no gesture on a tile (tiles are interactive on the GM's Tiles layer only), so the
//     pointer is read off the canvas element and hit-tested against the tiles that have an interaction.
//   - The player's client only asks. The GM's client re-checks everything and does every write, so two players
//     cannot both take the same thing. Reach is worked out from documents, because the GM may be elsewhere.
//   - Movement is watched by the GM's client alone, from `moveToken`.
//   - A required roll opens the roll window on that player's screen, with no chat card.
//   - The cue (utility-tile-cues.js) is drawn above the map, where fog does not cover it, so it is only drawn
//     where the tile is seen.
//
// See documentation/architecture/architecture-tile-interactions.md.

import { MODULE } from './const.js';
import { postConsoleAndNotification } from './api-core.js';
import { GMRequestAPI } from './api-gm-request.js';
import { sendToastToUsers, ToastManager } from './api-toast.js';
import { HookManager } from './manager-hooks.js';
import { TileInteractionsAPI, TileInteractionsRegistry } from './api-tile-interactions.js';
import { openTileInteractionWindow, resetTileInteraction, resetSceneInteractions, setTileDisabled, disableSceneInteractions } from './window-tile-interaction.js';
import { UIContextMenu } from './ui-context-menu.js';
import { resolveRoll } from './utility-roll-choices.js';
import { TileCue } from './utility-tile-cues.js';

const USE_OP = `${MODULE.ID}.useTile`;
const ROLL_OP = `${MODULE.ID}.useTileRoll`;

/** How long the GM's client waits on an open roll window. */
const ROLL_TIMEOUT_MS = 300000;
/** The opacity from which a pixel of tile art counts as there, when transparent areas are ignored. */
const SOLID_ALPHA = 0.1;
/** Roll windows open on this client. Kept here, where the window is, so a reload forgets them with it. */
const _rolling = new Set();
const rollKey = (tileUuid, tokenUuid) => `${tileUuid}|${tokenUuid}`;
const POINTER_TRIGGERS = ['dblclick', 'click', 'hover'];
/** In the order they happen when one move does several. */
const MOVE_TRIGGERS = ['moveNear', 'moveOnto', 'moveOff'];
/** How soon the same tile can be set off again by the same gesture, in milliseconds. */
const COOLDOWN_MS = { click: 800, hover: 3000 };

const log = (message, error) => postConsoleAndNotification(MODULE.NAME, `Tile interactions: ${message}`, error, false, false);
const gmIds = () => game.users.filter((user) => user.isGM && user.active).map((user) => user.id);

function toast(userIds, title, subtitle, icon = 'fa-solid fa-hand-pointer', duration = 6) {
    sendToastToUsers({ title, subtitle, icon, duration }, [...new Set(userIds)]);
}

/** A setup problem, which is the GM's to hear about and not the player's. */
const tellGM = (problem) => toast(gmIds(), 'Tile interactions', problem, 'fa-solid fa-triangle-exclamation', 10);

/** A chain that still has something to do. */
const isLive = (chain) => !chain.used && chain.behaviors.some((behavior) => behavior.when !== 'never');

/** The tile's interaction, if it can be used right now: not switched off, hidden or spent, with a live chain. */
function usable(tile) {
    const data = TileInteractionsAPI.get(tile);
    if (!data || data.disabled || data.used || tile.hidden) return null;
    return data.chains.some(isLive) ? data : null;
}

// ===== WHO =====

/** Whether this user could set a chain off with some token. NPC and GM-only ones are the GM's alone. */
const allowsUser = (chain, user) => user.isGM || !['gm', 'npcs'].includes(chain.who);

/** Whether this token is of the kind that may. A player's token is one a player owns. */
function allowsToken(chain, token) {
    if (chain.who === 'players') return !!token.actor?.hasPlayerOwner;
    if (chain.who === 'npcs') return !token.actor?.hasPlayerOwner;
    return true;
}

/** The live chains waiting for this trigger that this user could set off, in tab order. */
const chainsFor = (data, trigger, user) => data.chains.filter((chain) => isLive(chain) && chain.trigger === trigger && allowsUser(chain, user));

// ===== REACH =====

/** A tile's box on the map. Foundry 14 places a tile by its anchor, 13 by its corner. Rotation is ignored. */
function tileBox(tile) {
    const anchored = game.release.generation >= 14;
    const left = anchored ? tile.x - (tile.texture.anchorX * tile.width) : tile.x;
    const top = anchored ? tile.y - (tile.texture.anchorY * tile.height) : tile.y;
    return { left, top, right: left + tile.width, bottom: top + tile.height };
}

/** The box a token covers at a position. Its width and height are in grid squares. */
function tokenBox(position, scene) {
    const size = scene.grid.size;
    const right = position.x + (position.width * (scene.grid.sizeX ?? size));
    const bottom = position.y + (position.height * (scene.grid.sizeY ?? size));
    return { left: position.x, top: position.y, right, bottom };
}

/** The clear ground between two boxes, in pixels. */
const gap = (a, b) => Math.max(0, a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);

/** Reach 1 is touching or beside the tile: less than that many squares of clear ground between the two. */
function inReach(token, tile, reach) {
    if (token.parent !== tile.parent) return false;
    if (reach === null) return true;
    return gap(tokenBox(token, token.parent), tileBox(tile)) < reach * token.parent.grid.size;
}

// ===== MOVEMENT =====

const holds = (box, x, y) => x > box.left && x < box.right && y > box.top && y < box.bottom;
const centre = (box) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];

/** The positions along a move, close enough together that a token cannot step over a tile unseen. */
function pathOf(token, movement) {
    const size = { width: token.width, height: token.height };
    const points = [movement.origin, ...movement.passed.waypoints].map((point) => ({ ...size, ...point }));
    const step = token.parent.grid.size / 4;
    const path = [points[0]];
    for (let i = 1; i < points.length; i++) {
        const from = points[i - 1];
        const to = points[i];
        const parts = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step));
        for (let part = 1; part <= parts; part++) {
            path.push({ ...to, x: from.x + ((to.x - from.x) * part / parts), y: from.y + ((to.y - from.y) * part / parts) });
        }
    }
    return path;
}

/** Which movement triggers a path sets off for a tile, `proximity` squares counting as near. On is the middle of one inside the other. */
function movesAcross(tile, proximity, scene, path) {
    const box = tileBox(tile);
    const where = (position) => {
        // On another floor of a layered scene it is neither on nor near.
        if (tile.levels?.size && position.level && !tile.levels.has(position.level)) return { on: false, near: false };
        const token = tokenBox(position, scene);
        return {
            on: holds(box, ...centre(token)) || holds(token, ...centre(box)),
            near: gap(token, box) < proximity * scene.grid.size
        };
    };
    const happened = new Set();
    let last = where(path[0]);
    for (const position of path.slice(1)) {
        const now = where(position);
        if (now.near && !last.near) happened.add('moveNear');
        if (now.on && !last.on) happened.add('moveOnto');
        if (!now.on && last.on) happened.add('moveOff');
        last = now;
    }
    return happened;
}

/** On the active GM's client: set off whatever the move passed. An undo and a hidden token set off nothing. */
function onTokenMoved(token, movement, _operation, user) {
    if (!game.users.activeGM?.isSelf || movement.method === 'undo' || token.hidden || !token.actor) return;
    const scene = token.parent;
    let path = null;
    for (const tile of scene.tiles) {
        const data = usable(tile);
        if (!data) continue;
        const waiting = MOVE_TRIGGERS.flatMap((trigger) => chainsFor(data, trigger, user)).filter((chain) => allowsToken(chain, token));
        if (!waiting.length) continue;
        path ??= pathOf(token, movement);
        const crossed = waiting.filter((chain) => movesAcross(tile, chain.proximity, scene, path).has(chain.trigger));
        fireAll(tile, token, user, crossed).catch((error) => log('movement trigger failed', error));
    }
}

/** Wildcards a behaviour cannot overwrite. Any other it hands back is added to what is there. */
const FIXED_VALUES = ['character', 'player', 'tile', 'roll', 'dc'];

/** Replace `{name}` with its value. One that is not a wildcard stays as typed. */
const fillWith = (values) => (text) => String(text ?? '')
    .replace(/\{(\w+)\}/g, (typed, name) => Object.hasOwn(values, name) ? values[name] : typed);

const _queue = new Map();

/** One run at a time on a tile, in the order asked, so each sees what the last one did. */
function inTurn(key, work) {
    const next = (_queue.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
    _queue.set(key, next);
    return next.finally(() => {
        if (_queue.get(key) === next) _queue.delete(key);
    });
}

/** Set chains off one after another, so a second roll window waits for the first to be answered. */
async function fireAll(tile, token, user, chains) {
    for (const [index, chain] of chains.entries()) {
        // An earlier one in this run ended or hid the tile: that is not "someone else got there first".
        if (index && !usable(tile)) return;
        if (chain.roll === 'none') await perform(tile, token, user, chain);
        else await rollThenPerform(tile, token, user, chain);
    }
}

/**
 * Run a chain's behaviours for this outcome in list order, then record what that leaves behind.
 * @param {{ total: number, dc: number }|null} roll - Null when none was asked, which counts as success
 */
const perform = (tile, token, user, { id: chainId, trigger }, roll = null) => inTurn(tile.uuid, async () => {
    // Asked again here: a roll takes time, and someone else may have got there first.
    const chain = usable(tile)?.chains.find((entry) => entry.id === chainId && isLive(entry));
    if (!chain) {
        // Said only to someone who clicked or rolled: a token walking past is not waiting to hear.
        if (roll || trigger === 'click' || trigger === 'dblclick') {
            toast([user.id], 'Nothing left', TileInteractionsAPI.get(tile)?.disabled ? 'It has been switched off.' : 'Someone else got there first.');
        }
        return;
    }

    const outcome = roll && roll.total < roll.dc ? 'failure' : 'success';
    const due = chain.behaviors.filter((behavior) => behavior.when === 'always' || behavior.when === outcome);
    const values = {
        character: token.name, player: user.name, tile: tile.name || '', items: '',
        roll: roll ? String(roll.total) : '', dc: roll ? String(roll.dc) : ''
    };
    const fill = fillWith(values);
    let ran = 0;
    let stopped = false;
    for (const behavior of due) {
        const entry = TileInteractionsRegistry.entry(behavior.type);
        const settings = entry ? TileInteractionsRegistry.settings(behavior.type, behavior.settings) : null;
        if (!settings) {
            tellGM(`${behavior.type} is not available, so it was skipped.`);
            continue;
        }
        let result;
        try {
            result = await entry.run({ tile, token, actor: token.actor, user, event: chain.trigger, settings, state: behavior.state, outcome, values, fill, notifyGM: tellGM });
        } catch (error) {
            log(`${behavior.type} threw`, error);
            tellGM(`${behavior.type} failed. See the console.`);
            stopped = true;
            break;
        }
        if (result === false) {
            stopped = true;
            break;
        }
        ran += 1;
        for (const [name, value] of Object.entries(result?.values ?? {})) {
            if (!FIXED_VALUES.includes(name)) values[name] = values[name] ? `${values[name]}, ${value}` : String(value);
        }
    }

    // A failed roll counts only if the chain says so. A success counts when something happened, or when a passed
    // roll had nothing to run (a trap disarmed).
    const done = outcome === 'failure' ? chain.failUses : ran > 0 || (!!roll && !stopped && !due.length);
    const chainUsed = done && chain.after === 'chain';
    const tileUsed = done && chain.after === 'tile';
    if (!ran && !chainUsed && !tileUsed) return;

    // A behaviour may have removed the tile.
    const current = tile.parent?.tiles.has(tile.id) ? TileInteractionsAPI.get(tile) : null;
    if (!current) return;
    const chains = current.chains.map((entry) => entry.id === chain.id ? { ...entry, behaviors: chain.behaviors, used: chainUsed } : entry);
    await TileInteractionsAPI.set(tile, { ...current, chains, used: current.used || tileUsed });
});

/** Ask the player for the roll. What it comes to decides which behaviours run. */
async function rollThenPerform(tile, token, user, chain) {
    const roll = resolveRoll(chain.roll, chain.dice);
    const dc = chain.dc ?? roll?.quick?.dc ?? null;
    if (!roll?.value) return tellGM('Its roll is missing (a deleted Quick Roll, or an empty dice formula).');
    if (dc === null) return tellGM('It asks for a roll but has no DC.');

    const answer = await GMRequestAPI.askUser(user.id, ROLL_OP, {
        tileUuid: tile.uuid, tokenUuid: token.uuid, type: roll.type, value: roll.value, dc, title: roll.quick?.rollTitle || null
    }, { timeout: ROLL_TIMEOUT_MS });
    if (!answer?.ok) {
        if (answer?.code !== GMRequestAPI.CODES.TIMEOUT) tellGM(`Could not get a roll for ${token.name} (${answer?.code ?? 'no answer'}).`);
        return;
    }
    // Closed without rolling: nothing is decided.
    if (!Number.isFinite(answer.total)) return;
    await perform(tile, token, user, chain, { total: answer.total, dc });
}

/** The op. Everything in the payload came from a client, so all of it is checked again. */
async function handleUse({ tileUuid, tokenUuid, event } = {}, user) {
    const tile = await fromUuid(tileUuid);
    const token = await fromUuid(tokenUuid);
    if (tile?.documentName !== 'Tile' || token?.documentName !== 'Token') return { ok: false };
    const data = usable(tile);
    if (!data || !POINTER_TRIGGERS.includes(event) || !token.actor?.testUserPermission(user, 'OWNER')) return { ok: false };
    const chains = chainsFor(data, event, user).filter((chain) => allowsToken(chain, token) && inReach(token, tile, chain.reach));
    if (!chains.length) return { ok: false };

    // Not awaited: a roll takes as long as the player does, and the request does not wait.
    fireAll(tile, token, user, chains).catch((error) => log('use failed', error));
    return { ok: true };
}

// ===== THE PLAYER'S SIDE =====

/** The user op: open the roll window here and hand back the total, or null if it was closed. */
async function handleRoll({ tileUuid, tokenUuid, type, value, dc, title } = {}) {
    const token = await fromUuid(tokenUuid);
    if (!token?.actor) return { ok: false };
    // Asked twice before the first window opened: the second decides nothing.
    const key = rollKey(tileUuid, tokenUuid);
    if (_rolling.has(key)) return { ok: true, total: null };
    _rolling.add(key);
    try {
        const result = await game.modules.get(MODULE.ID).api.rolls.promptRoll({ actor: token.actor, tokenId: token.id, type, value, dc, title });
        return { ok: true, total: result?.roll?.total ?? null };
    } finally {
        _rolling.delete(key);
    }
}

/** Whether this user can currently see a tile on the viewed scene. */
function canSee(tile) {
    const mesh = tile.object?.mesh;
    if (!mesh?.visible || tile.hidden) return false;
    if (game.user.isGM || !canvas.scene.tokenVision) return true;
    const bounds = mesh.canvasBounds;
    const centre = { x: bounds.x + (bounds.width / 2), y: bounds.y + (bounds.height / 2), elevation: tile.elevation };
    return canvas.visibility.testVisibility(centre, { tolerance: Math.min(bounds.width, bounds.height) / 4 });
}

// Which tiles on the viewed scene this user can set off, and by what. Re-read twice a second, not every frame.
let _list = { at: 0, entries: [] };
function usableTiles() {
    if (performance.now() - _list.at > 500) {
        const entries = [];
        for (const tile of canvas.scene.tiles) {
            const data = usable(tile);
            if (!data) continue;
            const listens = new Set(data.chains.filter((chain) => isLive(chain) && allowsUser(chain, game.user)).map((chain) => chain.trigger));
            if (listens.size) entries.push({ tile, data, listens });
        }
        _list = { at: performance.now(), entries };
    }
    return _list.entries;
}

const topmost = (a, b) => (b.elevation - a.elevation) || (b.sort - a.sort);

/** The topmost usable tile under a point that `wanted` accepts, or null. A threshold of 0 counts the whole rectangle. */
function tileAt(point, wanted) {
    return usableTiles()
        .filter((found) => wanted(found) && canSee(found.tile)
            && found.tile.object.mesh.containsCanvasPoint(point, found.data.solidOnly ? SOLID_ALPHA : 0))
        .sort((a, b) => topmost(a.tile, b.tile))[0] ?? null;
}

/** The tile under this pointer event. A token under the pointer keeps its own gestures. */
function tileUnder(event, wanted) {
    if (!canvas?.ready || event.target !== canvas.app.view) return null;
    if (canvas.activeLayer !== canvas.tokens || canvas.tokens.hover) return null;
    return tileAt(canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }), wanted);
}

// With core's "Left-Click to Release Objects" on, the first click of the double-click lands on bare map and
// drops the selection before `dblclick` fires. So the selection is noted as the button goes down.
let _selection = { tokens: [], at: 0 };

// Where each button went down, to tell a click from a drag: left drags a selection box, right pans the map.
let _leftDown = null;
let _rightDown = null;

const dragged = (down, event) => !down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5;

function onPointerDown(event) {
    if (!canvas?.ready || event.target !== canvas.app.view) return;
    if (event.button === 2) _rightDown = { x: event.clientX, y: event.clientY };
    if (event.button !== 0) return;
    _leftDown = { x: event.clientX, y: event.clientY };
    const tokens = canvas.tokens.controlled.map((token) => token.document);
    if (tokens.length) _selection = { tokens, at: Date.now() };
}

const selectedTokens = () => canvas.tokens.controlled.length
    ? canvas.tokens.controlled.map((token) => token.document)
    : (Date.now() - _selection.at < 1000 ? _selection.tokens.filter((token) => token.parent === canvas.scene) : []);

/**
 * The token that uses the tile, or why there is none. A selected one first. Otherwise a player's own (their
 * character ahead of the rest), and for a GM the one likely token in reach, since a GM owns everything: a
 * player's, or on an NPC tile an NPC.
 * @returns {{ token: TokenDocument|null, title?: string, problem?: string }}
 */
function reachingToken(tile, chain) {
    const reaches = (token) => token.actor?.isOwner && allowsToken(chain, token) && inReach(token, tile, chain.reach);
    const selected = selectedTokens();
    const chosen = selected.find(reaches);
    if (chosen) return { token: chosen };

    const others = canvas.tokens.placeables.map((token) => token.document).filter(reaches);
    if (!game.user.isGM) {
        const own = others.find((token) => token.actor === game.user.character) ?? others[0];
        return own ? { token: own } : { token: null, problem: 'Move your character closer.' };
    }
    if (selected.length) {
        const right = selected.find((token) => allowsToken(chain, token));
        return right
            ? { token: null, problem: `${right.name} is not close enough.` }
            : { token: null, title: 'Cannot use it', problem: `${selected[0].name} is not who this tile is for.` };
    }
    const likely = chain.who === 'npcs' ? others : others.filter((token) => token.actor.hasPlayerOwner);
    if (likely.length === 1) return { token: likely[0] };
    return { token: null, problem: likely.length ? 'Several tokens are in reach. Select one.' : 'Nobody is close enough. Select a token that is.' };
}

const _fired = new Map();

/** A pointer trigger on this client: pick the token and ask the GM. A hover never complains. */
async function use({ tile, data }, event) {
    const quiet = event === 'hover';
    // A GM's pointer crosses the map all session: hovering counts only with a token selected.
    if (quiet && game.user.isGM && !selectedTokens().length) return;
    const key = `${event}|${tile.uuid}`;
    if (performance.now() - (_fired.get(key) ?? -Infinity) < (COOLDOWN_MS[event] ?? 0)) return;
    _fired.set(key, performance.now());

    const say = (title, subtitle, icon = 'fa-solid fa-hand-pointer') => {
        if (!quiet) ToastManager.show({ title, subtitle, icon, duration: 5 });
    };
    // The first chain with a token to serve it; failing all, why the first could not.
    const tried = chainsFor(data, event, game.user).map((chain) => reachingToken(tile, chain));
    const { token, title, problem } = tried.find((found) => found.token) ?? tried[0] ?? {};
    if (!token) return say(title ?? 'Out of reach', problem);
    if (_rolling.has(rollKey(tile.uuid, token.uuid))) return say('Already rolling', 'The roll window is open.', 'fa-solid fa-dice-d20');

    const answer = await GMRequestAPI.request(USE_OP, { tileUuid: tile.uuid, tokenUuid: token.uuid, event });
    if (answer?.ok) return;
    // A refusal is never silent: the pointer said this could be used.
    if (answer?.code === GMRequestAPI.CODES.NO_ACTIVE_GM) say('No GM connected', 'This needs a GM in the world.');
    else say('Cannot use it', 'You cannot use this right now.');
}

/** The `click` and `dblclick` events. */
async function onClick(event) {
    if (event.button !== 0 || dragged(_leftDown, event)) return;
    const found = tileUnder(event, ({ listens }) => listens.has(event.type));
    if (found) await use(found, event.type);
}

// ===== THE CUE =====

let _hovered = null;
let _pointerSet = false;
let _moveQueued = null;
const _cues = new Map();

/** Light the tile under the pointer, with a hand if it can be clicked, and give the canvas its own cursor after. */
function applyPointer(found) {
    _hovered = found?.tile.id ?? null;
    if (!canvas?.app?.view) return;
    if (found && (found.listens.has('click') || found.listens.has('dblclick'))) {
        canvas.app.view.style.cursor = 'var(--cursor-pointer)';
        _pointerSet = true;
    } else if (_pointerSet) {
        const events = canvas.app.renderer.events;
        canvas.app.view.style.cursor = events.cursorStyles[events.currentCursor] ?? '';
        _pointerSet = false;
    }
}

// The tile the pointer is on, so a hover trigger goes off on arriving and not on every move.
let _over = null;

function onPointerRest(event) {
    applyPointer(tileUnder(event, ({ data }) => data.cue !== 'none'));
    const found = tileUnder(event, ({ listens }) => listens.has('hover'));
    const id = found?.tile.id ?? null;
    if (id === _over) return;
    _over = id;
    if (found) use(found, 'hover').catch((error) => log('hover failed', error));
}

// Once a frame, and after the canvas has set its own cursor for the same move.
function onPointerMove(event) {
    const queued = _moveQueued !== null;
    _moveQueued = event;
    if (queued) return;
    requestAnimationFrame(() => {
        const latest = _moveQueued;
        _moveQueued = null;
        onPointerRest(latest);
    });
}

function clearCues(keep = new Set()) {
    for (const [id, cue] of _cues) {
        if (keep.has(id)) continue;
        cue.destroy();
        _cues.delete(id);
    }
}

/** Each tile's animation: all the time for one set to Always, otherwise only under the pointer. */
function drawCues() {
    if (!canvas?.ready) return;
    const shown = new Set();
    const time = performance.now() / 1000;
    for (const { tile, data } of usableTiles()) {
        const hovered = tile.id === _hovered;
        if (!hovered && data.cue !== 'always') continue;
        if (!canSee(tile)) continue;
        const mesh = tile.object.mesh;
        if (!mesh.texture || mesh.texture.valid === false) continue;

        let cue = _cues.get(tile.id);
        if (!cue || cue.destroyed) {
            cue = new TileCue(canvas.interface);
            _cues.set(tile.id, cue);
        }
        cue.update(mesh, { animation: data.animation, hovered, time });
        shown.add(tile.id);
    }
    clearCues(shown);
}

let _ticking = false;
function startCues() {
    _list = { at: 0, entries: [] };
    if (_ticking || !canvas?.app?.ticker) return;
    canvas.app.ticker.add(drawCues);
    _ticking = true;
}

// ===== THE GM'S CONTROLS =====

/** The topmost tile with an interaction under a point: used, hidden and disabled ones too. */
function configuredTileAt(point) {
    return canvas.scene.tiles.contents
        .filter((tile) => {
            const data = TileInteractionsAPI.get(tile);
            const mesh = tile.object?.mesh;
            return data && mesh?.visible && mesh.containsCanvasPoint(point, data.solidOnly ? SOLID_ALPHA : 0);
        })
        .sort(topmost)[0] ?? null;
}

/** Right-click a tile on the Token layer, where Foundry offers no tile HUD. A token keeps its own right-click. */
function onPointerUp(event) {
    if (event.button !== 2) return;
    const down = _rightDown;
    _rightDown = null;
    if (dragged(down, event)) return;
    if (!game.user?.isGM || !canvas?.ready || event.target !== canvas.app.view) return;
    if (canvas.activeLayer !== canvas.tokens || canvas.tokens.hover) return;
    const tile = configuredTileAt(canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }));
    if (!tile) return;

    const run = (work) => () => work().catch((error) => log('menu action failed', error));
    const { disabled } = TileInteractionsAPI.get(tile);
    const { hidden } = tile;
    UIContextMenu.show({
        id: 'blacksmith-tile-interaction-menu',
        x: event.clientX,
        y: event.clientY,
        zones: [
            { name: 'Reset', icon: 'fa-solid fa-rotate-left', callback: run(() => resetTileInteraction(tile)) },
            { name: disabled ? 'Enable' : 'Disable', icon: disabled ? 'fa-solid fa-circle-check' : 'fa-solid fa-ban', callback: run(() => setTileDisabled(tile, !disabled)) },
            { name: hidden ? 'Show tile' : 'Hide tile', icon: hidden ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash', callback: run(() => tile.update({ hidden: !hidden })) },
            { name: 'Edit interactions', icon: 'fa-solid fa-hand-pointer', callback: () => openTileInteractionWindow(tile) },
            { separator: true },
            { name: 'Reset all on this scene', icon: 'fa-solid fa-arrows-rotate', callback: run(() => resetSceneInteractions(tile.parent)) },
            { name: 'Disable all on this scene', icon: 'fa-solid fa-ban', callback: run(() => disableSceneInteractions(tile.parent)) }
        ]
    });
}

const rootOf = (html) => html instanceof HTMLElement ? html : html?.[0];

/** A button on the tile's config window, beside Update. */
function injectConfigButton(app, html) {
    const tile = app.document;
    const submit = rootOf(html)?.querySelector('button[type="submit"]');
    if (!game.user?.isGM || !tile?.id || !submit || submit.parentElement.querySelector('.blacksmith-tile-interaction-open')) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'blacksmith-tile-interaction-open';
    button.innerHTML = '<i class="fa-solid fa-hand-pointer"></i> Interactions';
    button.addEventListener('click', (event) => {
        event.preventDefault();
        openTileInteractionWindow(tile);
    });
    submit.before(button);
}

/** One button for the tile's right-click HUD. */
function hudButton({ className, tooltip, icon, onClick }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `control-icon ${className}`;
    button.dataset.tooltip = tooltip;
    button.setAttribute('aria-label', tooltip);
    button.innerHTML = `<i class="${icon}" inert></i>`;
    button.addEventListener('click', (event) => {
        event.preventDefault();
        onClick();
    });
    return button;
}

/** On the HUD: the editor, lit when the tile has an interaction, and for one that does, Reset and Disable. */
function injectHudButtons(app, html) {
    const tile = app.document ?? app.object?.document;
    const column = rootOf(html)?.querySelector('.col.right');
    if (!game.user?.isGM || !tile || !column || column.querySelector('.blacksmith-tile-interaction-open')) return;

    const configured = !!TileInteractionsAPI.get(tile);
    column.append(hudButton({
        className: `blacksmith-tile-interaction-open${configured ? ' active' : ''}`,
        tooltip: 'Tile interactions',
        icon: 'fa-solid fa-hand-pointer',
        onClick: () => openTileInteractionWindow(tile)
    }));
    if (!configured) return;
    column.append(hudButton({
        className: 'blacksmith-tile-interaction-hud-reset',
        tooltip: 'Reset tile interactions',
        icon: 'fa-solid fa-rotate-left',
        onClick: () => resetTileInteraction(tile)
            .then(() => showDisabled(false))
            .catch((error) => log('reset failed', error))
    }));

    const toggle = hudButton({
        className: 'blacksmith-tile-interaction-hud-disable',
        tooltip: '',
        icon: 'fa-solid fa-ban',
        onClick: () => {
            const disabled = !TileInteractionsAPI.get(tile)?.disabled;
            setTileDisabled(tile, disabled).then(() => showDisabled(disabled)).catch((error) => log('disable failed', error));
        }
    });
    // Lit while disabled. Set by hand, as the HUD does not redraw for a flag.
    function showDisabled(disabled) {
        toggle.classList.toggle('active', disabled);
        toggle.dataset.tooltip = disabled ? 'Enable tile interactions' : 'Disable tile interactions';
        toggle.setAttribute('aria-label', toggle.dataset.tooltip);
    }
    showDisabled(!!TileInteractionsAPI.get(tile).disabled);
    column.append(toggle);
}

/** A pasted or duplicated tile starts unused. */
function startUnused(tile) {
    const data = TileInteractionsAPI.get(tile);
    if (!data) return;
    // One copied after it hid or showed itself starts as it was before that.
    const behaviors = data.chains.flatMap((chain) => chain.behaviors);
    const before = behaviors
        .flatMap((behavior) => behavior.type === `${MODULE.ID}.tileVisibility` ? behavior.state.before ?? [] : [])
        .find((entry) => entry.uuid === null);
    if (before) tile.updateSource({ hidden: before.hidden });

    data.used = false;
    for (const chain of data.chains) chain.used = false;
    for (const behavior of behaviors) behavior.state = {};
    tile.updateSource({ [`flags.${MODULE.ID}.interaction`]: data });
}

const hook = (name, description, callback) => HookManager.registerHook({
    name, description: `Tile interactions: ${description}`, context: 'tile-interactions', priority: 3, callback
});

export class TileInteractionManager {
    /** Called once from `ready`, after the GM request envelope is installed. */
    static initialize() {
        GMRequestAPI.registerOp({ op: USE_OP, handler: handleUse, module: MODULE.ID });
        GMRequestAPI.registerUserOp({ op: ROLL_OP, handler: handleRoll, module: MODULE.ID });

        // Capture, so this runs before the canvas acts on the same press.
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('pointerup', onPointerUp, true);
        window.addEventListener('pointermove', onPointerMove);
        for (const type of ['click', 'dblclick']) {
            window.addEventListener(type, (event) => {
                onClick(event).catch((error) => log(`${type} failed`, error));
            });
        }

        hook('renderTileConfig', 'add the editor button to the tile config', injectConfigButton);
        hook('renderTileHUD', 'add the editor and reset buttons to the tile HUD', injectHudButtons);
        hook('preCreateTile', 'a copied tile starts unused', startUnused);
        hook('moveToken', 'set off movement triggers', onTokenMoved);
        hook('canvasReady', 'start drawing cues', startCues);
        hook('canvasTearDown', 'drop the cues with the scene', () => {
            clearCues();
            _list = { at: 0, entries: [] };
            _hovered = null;
            _over = null;
        });
        if (canvas?.ready) startCues();
    }
}
