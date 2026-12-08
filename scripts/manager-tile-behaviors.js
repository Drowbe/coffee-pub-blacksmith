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
import { grantItem } from './api-inventory.js';
import { sendToastToUsers } from './api-toast.js';
import { toastFields, toastConfig, chatFields, postTextCard, userAndGMs } from './utility-behavior-text.js';

const L = (key) => `${MODULE.ID}.${key}`;

async function gatherItems({ token, actor, settings, notifyGM }) {
    const gained = [];
    for (const itemUuid of settings.items) {
        const item = await fromUuid(itemUuid);
        const result = item
            ? await grantItem({ targetActorUuid: actor.uuid, itemUuid, quantity: settings.quantity })
            : null;
        if (result?.ok) gained.push(settings.quantity > 1 ? `${item.name} x${settings.quantity}` : item.name);
        else notifyGM(`Could not give ${item?.name ?? itemUuid} to ${token.name}${result?.code ? ` (${result.code})` : ''}.`);
    }
    // Nothing given at all: stop here, so the tile is not used up on a failure.
    if (!gained.length) {
        if (!settings.items.size) notifyGM('Gather Items has no items to give.');
        return false;
    }
    return { summary: `gathered ${gained.join(', ')}`, values: { items: gained.join(', ') } };
}

/** The tile a visibility behaviour acts on: the one it names, or the one it is on. */
const targetTile = async (tile, settings) => settings.tile ? fromUuid(settings.tile) : tile;

async function setVisibility({ tile, settings, state, notifyGM }) {
    const target = await targetTile(tile, settings);
    if (!target) {
        notifyGM('Show or Hide Tile: its tile is no longer on the scene.');
        return;
    }
    // What it was before the first use, so a reset can put it back.
    state.hidden ??= target.hidden;
    const hidden = settings.action === 'show' ? false : settings.action === 'hide' ? true : !target.hidden;
    if (target.hidden !== hidden) await target.update({ hidden });
}

async function resetVisibility({ tile, settings, state }) {
    if (state.hidden === undefined) return false;
    const target = await targetTile(tile, settings);
    if (target && target.hidden !== state.hidden) await target.update({ hidden: state.hidden });
    return !!target;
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
        fields: (fields) => ({
            items: new fields.SetField(new fields.DocumentUUIDField({ type: 'Item' }), {
                label: L('tileGatherItems-Items-Label'), hint: L('tileGatherItems-Items-Hint')
            }),
            quantity: new fields.NumberField({
                required: true, nullable: false, integer: true, min: 1, initial: 1,
                label: L('tileGatherItems-Quantity-Label'), hint: L('tileGatherItems-Quantity-Hint')
            })
        }),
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
            tile: new fields.DocumentUUIDField({
                type: 'Tile', required: false, nullable: true, initial: null,
                label: L('tileVisibility-Tile-Label'), hint: L('tileVisibility-Tile-Hint')
            }),
            action: new fields.StringField({
                required: true, blank: false, initial: 'hide',
                choices: { show: 'Show it', hide: 'Hide it', toggle: 'Flip it' },
                label: L('tileVisibility-Action-Label'), hint: L('tileVisibility-Action-Hint')
            })
        }),
        run: setVisibility,
        reset: resetVisibility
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
            return { announced: true };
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
            return { announced: posted };
        }
    });
}
