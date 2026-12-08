// ==================================================================
// ===== MANAGER-TILE-BEHAVIORS.JS ==================================
// ==================================================================
// Blacksmith's own tile behaviours, registered through `api.tileInteractions` the way a satellite would.
//
//   Gather Items      Put items into the inventory of the character using the tile.
//   Play Sound        Play a sound for the table.
//   Show or Hide Tile Show, hide or flip this tile or another.
//   Show Toast        A toast for whoever used the tile, or the table.
//   Post to Chat      Read-aloud text as a chat card.

import { MODULE } from './const.js';
import { playSound } from './api-core.js';
import { itemFields, giveItems } from './utility-behavior-items.js';
import { sendToastToUsers } from './api-toast.js';
import { toastFields, toastConfig, chatFields, postTextCard, userAndGMs } from './utility-behavior-text.js';

const L = (key) => `${MODULE.ID}.${key}`;

async function gatherItems({ token, settings, notifyGM }) {
    const given = await giveItems(settings, token, notifyGM);
    // Nothing given at all: stop here, so the tile is not used up on a failure.
    if (!given.length) return false;
    return { values: { items: given.join(', ') } };
}

// "This tile" is a setting of its own and is recorded as a null UUID, so a copy of the tile means the copy.
const targetTile = async (tile, uuid) => uuid ? fromUuid(uuid) : tile;

async function setVisibility({ tile, settings, state, notifyGM }) {
    const chosen = [...(settings.self ? [null] : []), ...settings.tiles];
    if (!chosen.length) notifyGM('Show or Hide Tile has no tile to act on.');
    // What each was before the first use, so a reset can put it back.
    state.before ??= [];
    for (const uuid of chosen) {
        const target = await targetTile(tile, uuid);
        if (!target) {
            notifyGM('Show or Hide Tile: one of its tiles is no longer on the scene.');
            continue;
        }
        if (!state.before.some((entry) => entry.uuid === uuid)) state.before.push({ uuid, hidden: target.hidden });
        const hidden = settings.action === 'show' ? false : settings.action === 'hide' ? true : !target.hidden;
        if (target.hidden !== hidden) await target.update({ hidden });
    }
}

async function resetVisibility({ tile, state }) {
    let restored = false;
    for (const { uuid, hidden } of state.before ?? []) {
        const target = await targetTile(tile, uuid);
        if (!target) continue;
        if (target.hidden !== hidden) await target.update({ hidden });
        restored = true;
    }
    return restored;
}

/** The tile's own UUID among the others is "This tile": kept as one, a copy would go on acting on the original. */
function tidyVisibility(settings, tile) {
    const others = [...(settings.tiles ?? [])];
    if (!others.includes(tile.uuid)) return settings;
    return { ...settings, self: true, tiles: others.filter((uuid) => uuid !== tile.uuid) };
}

/** Register Blacksmith's tile behaviours. Called once `module.api` exists. */
export function registerTileBehaviors() {
    const interactions = game.modules.get(MODULE.ID)?.api?.tileInteractions;
    if (!interactions) return;

    interactions.registerBehavior({
        moduleId: MODULE.ID,
        name: 'gatherItems',
        label: 'Gather Items',
        icon: 'fa-solid fa-sack',
        fields: itemFields,
        run: gatherItems
    });

    interactions.registerBehavior({
        moduleId: MODULE.ID,
        name: 'playSound',
        label: 'Play Sound',
        icon: 'fa-solid fa-volume-high',
        fields: (fields) => ({
            sound: new fields.FilePathField({
                required: false, categories: ['AUDIO'],
                label: L('tilePlaySound-Sound-Label'), hint: L('tilePlaySound-Sound-Hint')
            }),
            volume: new fields.AlphaField({
                initial: 0.8,
                label: L('tilePlaySound-Volume-Label'), hint: L('tilePlaySound-Volume-Hint')
            })
        }),
        run: async ({ settings }) => {
            if (settings.sound) await playSound(settings.sound, settings.volume, false, true);
        }
    });

    interactions.registerBehavior({
        moduleId: MODULE.ID,
        name: 'tileVisibility',
        label: 'Show or Hide Tile',
        icon: 'fa-solid fa-eye',
        fields: (fields) => ({
            self: new fields.BooleanField({
                initial: true,
                label: L('tileVisibility-Self-Label'), hint: L('tileVisibility-Self-Hint')
            }),
            tiles: new fields.SetField(new fields.DocumentUUIDField({ type: 'Tile' }), {
                label: L('tileVisibility-Tiles-Label'), hint: L('tileVisibility-Tiles-Hint')
            }),
            action: new fields.StringField({
                required: true, blank: false, initial: 'hide',
                choices: { show: 'Show it', hide: 'Hide it', toggle: 'Flip it' },
                label: L('tileVisibility-Action-Label'), hint: L('tileVisibility-Action-Hint')
            })
        }),
        run: setVisibility,
        reset: resetVisibility,
        tidy: tidyVisibility
    });

    interactions.registerBehavior({
        moduleId: MODULE.ID,
        name: 'showToast',
        label: 'Show Toast',
        icon: 'fa-solid fa-bullhorn',
        fields: (fields) => ({
            ...toastFields(fields, { title: L('tileShowToast-Title-Hint'), subtitle: L('tileShowToast-Subtitle-Hint') }),
            shownTo: new fields.StringField({
                required: true, blank: false, initial: 'user',
                choices: { everyone: 'Everyone at the table', user: 'Only the player who used it' },
                label: L('regionShowToast-ShownTo-Label'), hint: L('tileShowToast-ShownTo-Hint')
            })
        }),
        run: async ({ tile, token, user, settings, fill }) => {
            const recipients = settings.shownTo === 'everyone'
                ? game.users.filter((other) => other.active).map((other) => other.id)
                : [user.id];
            const filled = { ...settings.toObject(), title: fill(settings.title), subtitle: fill(settings.subtitle) };
            await sendToastToUsers(toastConfig(filled, tile.name || token.name), recipients);
        }
    });

    interactions.registerBehavior({
        moduleId: MODULE.ID,
        name: 'postToChat',
        label: 'Post to Chat',
        icon: 'fa-solid fa-message',
        fields: (fields) => ({
            ...chatFields(fields, { title: L('tilePostToChat-Title-Hint'), text: L('tilePostToChat-Text-Hint') }),
            postedTo: new fields.StringField({
                required: true, blank: false, initial: 'everyone',
                choices: { everyone: 'Everyone at the table', user: 'Only the player who used it (and the GM)' },
                label: L('regionPostToChat-PostedTo-Label'), hint: L('tilePostToChat-PostedTo-Hint')
            })
        }),
        run: async ({ tile, token, user, settings, fill, notifyGM }) => {
            const filled = { ...settings.toObject(), title: fill(settings.title), text: fill(settings.text) };
            const posted = await postTextCard(filled, {
                type: 'tile-text',
                fallbackTitle: tile.name || token.name,
                whisper: settings.postedTo === 'user' ? userAndGMs(user.id) : undefined
            });
            if (!posted) notifyGM('Post to Chat has no text.');
        }
    });
}
