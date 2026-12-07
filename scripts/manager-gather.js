// ==================================================================
// ===== MANAGER-GATHER.JS ==========================================
// ==================================================================
//
// The Gather Item region behaviour: double-click a tile and its items land in your character's inventory.
// The behaviour's fields are registered in manager-region-behaviors.js; this is what happens when it is used.
//
//   - Foundry gives a player no gesture on a tile (tiles are interactive on the GM's Tiles layer only), so the
//     double-click is read off the canvas element and hit-tested against the tiles that have this behaviour.
//   - The region is the reach: the gathering token must be inside it.
//   - The player's client only asks. The GM's client re-checks everything and does every write, so two players
//     cannot both take the same thing.
//
// See documentation/api/api-regions.md.

import { MODULE } from './const.js';
import { playSound, postConsoleAndNotification } from './api-core.js';
import { GMRequestAPI } from './api-gm-request.js';
import { grantItem } from './api-inventory.js';
import { sendToastToUsers, ToastManager } from './api-toast.js';
import { QuickRollsManager } from './manager-quick-rolls.js';

export const GATHER_TYPE = `${MODULE.ID}.gatherItem`;
const OP = `${MODULE.ID}.gatherItem`;

/** How long an unanswered roll request blocks a second one for the same token. */
const PENDING_MS = 60000;
const _pending = new Map();
const _busy = new Set();

/**
 * What a behaviour's roll fields ask for: `skill:prc`, `save:dex`, `quick:<id>` or `dice`.
 * @returns {{ type: string, value: string, quick: object|null }|null} Null when a Quick Roll is gone from the library
 */
export function resolveRoll(roll, dice) {
    if (roll.startsWith('quick:')) {
        const quick = QuickRollsManager.get(roll.slice('quick:'.length));
        return quick ? { type: quick.challenger.type, value: quick.challenger.value, quick } : null;
    }
    const [type, value] = roll === 'dice' ? ['dice', dice] : roll.split(':');
    return { type, value, quick: null };
}

const gmIds = () => game.users.filter((user) => user.isGM && user.active).map((user) => user.id);

/** Tell the GMs why a gather could not happen: it is a setup problem, not the player's. */
function tellGM(region, problem) {
    sendToastToUsers({ title: region?.name || 'Gather Item', subtitle: problem, icon: 'fa-solid fa-triangle-exclamation', duration: 10 }, gmIds());
}

function tell(userId, title, subtitle, icon = 'fa-solid fa-hand') {
    sendToastToUsers({ title, subtitle, icon, duration: 6 }, [userId]);
}

// ===== THE GM'S SIDE =====

/** Give the items, then do what the behaviour says happens to the tile and to itself. */
async function award(behavior, token, userId) {
    if (_busy.has(behavior.uuid)) return;
    _busy.add(behavior.uuid);
    try {
        const system = behavior.system;
        const region = behavior.parent;
        const tile = await fromUuid(system.tile);
        // Asked again here: a roll takes time, and someone else may have got there first.
        if (behavior.disabled || !tile || tile.hidden) {
            tell(userId, 'Nothing left', 'Someone else got there first.');
            return;
        }

        const gained = [];
        for (const itemUuid of system.items) {
            const item = await fromUuid(itemUuid);
            const result = item
                ? await grantItem({ targetActorUuid: token.actor.uuid, itemUuid, quantity: system.quantity })
                : null;
            if (result?.ok) gained.push(system.quantity > 1 ? `${item.name} x${system.quantity}` : item.name);
            else tellGM(region, `Could not give ${item?.name ?? itemUuid} to ${token.name}${result?.code ? ` (${result.code})` : ''}.`);
        }
        if (!gained.length) return;

        if (system.sound) await playSound(system.sound, system.volume, false, true);
        if (system.hideTile) {
            // What the tile was before the first gather, so a region reset can put it back.
            if (behavior.getFlag(MODULE.ID, 'tileHidden') === undefined) await behavior.setFlag(MODULE.ID, 'tileHidden', tile.hidden);
            await tile.update({ hidden: true });
        }
        if (system.once) await game.modules.get(MODULE.ID).api.regions.spend(behavior);

        const recipients = [...new Set([userId, ...gmIds()])];
        sendToastToUsers({ title: `${token.name} gathered`, subtitle: gained.join(', '), icon: 'fa-solid fa-hand', duration: 6 }, recipients);
    } finally {
        _busy.delete(behavior.uuid);
    }
}

/** Post the roll request, and award only if it meets the DC. A failure can be tried again. */
async function rollFor(behavior, token, userId) {
    const system = behavior.system;
    const region = behavior.parent;
    const roll = resolveRoll(system.roll, system.dice);
    const dc = system.dc ?? roll?.quick?.dc ?? null;
    if (!roll?.value) return tellGM(region, 'Its roll is missing (a deleted Quick Roll, or an empty dice formula).');
    if (dc === null) return tellGM(region, 'It asks for a roll but has no DC.');

    const key = `${behavior.uuid}|${token.id}`;
    if (Date.now() - (_pending.get(key) ?? 0) < PENDING_MS) {
        return tell(userId, 'Waiting on your roll', 'The request is in chat.', 'fa-solid fa-dice-d20');
    }
    _pending.set(key, Date.now());

    let settled = false;
    await game.modules.get(MODULE.ID).api.openRequestRollDialog({
        silent: true,
        title: roll.quick?.rollTitle || region.name,
        initialType: roll.type,
        initialValue: roll.value,
        isCinematic: !!roll.quick?.isCinematic,
        dc,
        actors: [{ tokenId: token.id, actorId: token.actor.id, name: token.name }],
        onRollComplete: ({ result }) => {
            if (settled || !Number.isFinite(result?.total)) return;
            settled = true;
            _pending.delete(key);
            if (result.total < dc) return tell(userId, 'No luck', `${token.name} came up empty.`, 'fa-solid fa-xmark');
            award(behavior, token, userId).catch((error) => postConsoleAndNotification(MODULE.NAME, 'Gather Item: award failed', error, false, false));
        }
    });
}

/** The op. Everything in the payload came from a client, so all of it is checked again. */
async function handleGather({ behaviorUuid, tokenUuid } = {}, user) {
    const behavior = await fromUuid(behaviorUuid);
    const token = await fromUuid(tokenUuid);
    if (behavior?.type !== GATHER_TYPE || behavior.disabled) return { ok: false };
    if (!token?.actor?.testUserPermission(user, 'OWNER') || !behavior.parent.tokens.has(token)) return { ok: false };
    const tile = behavior.system.tile ? await fromUuid(behavior.system.tile) : null;
    if (!tile || tile.hidden) return { ok: false };
    if (!behavior.system.items.size) {
        tellGM(behavior.parent, 'It has no items to give.');
        return { ok: false };
    }

    if (behavior.system.roll === 'none') await award(behavior, token, user.id);
    else await rollFor(behavior, token, user.id);
    return { ok: true };
}

// ===== THE PLAYER'S SIDE =====

/** The live Gather Item behaviour whose tile is under a point on the viewed scene, or null. */
function behaviorAt(point) {
    for (const region of canvas.scene.regions) {
        for (const behavior of region.behaviors) {
            if (behavior.type !== GATHER_TYPE || behavior.disabled || !behavior.system.tile) continue;
            const tile = fromUuidSync(behavior.system.tile);
            if (!tile || tile.hidden || tile.parent !== canvas.scene) continue;
            const mesh = tile.object?.mesh;
            if (mesh?.visible && mesh.containsCanvasPoint(point)) return behavior;
        }
    }
    return null;
}

// With core's "Left-Click to Release Objects" on, the first click of the double-click lands on bare map and
// drops the selection before `dblclick` fires. So the selection is noted as the button goes down.
let _selection = { tokens: [], at: 0 };

function onPointerDown(event) {
    if (event.button !== 0 || !canvas?.ready || event.target !== canvas.app.view) return;
    const tokens = canvas.tokens.controlled.map((token) => token.document);
    if (tokens.length) _selection = { tokens, at: Date.now() };
}

const selectedTokens = () => canvas.tokens.controlled.length
    ? canvas.tokens.controlled.map((token) => token.document)
    : (Date.now() - _selection.at < 1000 ? _selection.tokens.filter((token) => token.parent === canvas.scene) : []);

/**
 * The token that gathers, or why there is none. A selected one first. Otherwise a player's own (their character
 * ahead of the rest), and for a GM the one player character in reach, since a GM owns everything on the map.
 * @returns {{ token: TokenDocument|null, problem?: string }}
 */
function reachingToken(region) {
    const reaches = (token) => token.actor?.isOwner && region.tokens.has(token);
    const selected = selectedTokens();
    const chosen = selected.find(reaches);
    if (chosen) return { token: chosen };

    const others = canvas.tokens.placeables.map((token) => token.document).filter(reaches);
    if (!game.user.isGM) {
        const own = others.find((token) => token.actor === game.user.character) ?? others[0];
        return own ? { token: own } : { token: null, problem: 'Move your character closer.' };
    }
    if (selected.length) return { token: null, problem: `${selected[0].name} is not inside the region.` };
    const characters = others.filter((token) => token.actor.hasPlayerOwner);
    if (characters.length === 1) return { token: characters[0] };
    return {
        token: null,
        problem: characters.length ? 'Several characters are in reach. Select one.' : 'No character is in the region. Select a token inside it.'
    };
}

async function onDoubleClick(event) {
    if (event.button !== 0 || !canvas?.ready || event.target !== canvas.app.view) return;
    // A token under the pointer keeps its own double-click, and the Tiles layer is for editing tiles.
    if (canvas.tokens.hover || canvas.activeLayer === canvas.tiles) return;
    const behavior = behaviorAt(canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }));
    if (!behavior) return;

    const { token, problem } = reachingToken(behavior.parent);
    if (!token) {
        ToastManager.show({ title: 'Out of reach', subtitle: problem, icon: 'fa-solid fa-hand', duration: 5 });
        return;
    }
    const answer = await GMRequestAPI.request(OP, { behaviorUuid: behavior.uuid, tokenUuid: token.uuid });
    if (answer?.code === GMRequestAPI.CODES.NO_ACTIVE_GM) {
        ToastManager.show({ title: 'No GM connected', subtitle: 'This needs a GM in the world.', icon: 'fa-solid fa-hand', duration: 5 });
    }
}

export class GatherManager {
    /** Called once from `ready`, after the GM request envelope is installed. */
    static initialize() {
        GMRequestAPI.registerOp({ op: OP, handler: handleGather, module: MODULE.ID });
        // Capture, so this runs before the canvas acts on the same press.
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('dblclick', (event) => {
            onDoubleClick(event).catch((error) => postConsoleAndNotification(MODULE.NAME, 'Gather Item: double-click failed', error, false, false));
        });
    }
}
