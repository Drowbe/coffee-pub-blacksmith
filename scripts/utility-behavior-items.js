// ==================================================================
// ===== UTILITY-BEHAVIOR-ITEMS.JS ==================================
// ==================================================================
// Gather Items, which a region and a tile both offer: the fields, and the giving.
// When it happens and what a success or an empty hand means are the caller's.

import { MODULE } from './const.js';
import { grantItem } from './api-inventory.js';

const L = (key) => `${MODULE.ID}.${key}`;

export const itemFields = (fields) => ({
    items: new fields.SetField(new fields.DocumentUUIDField({ type: 'Item' }), {
        label: L('gatherItems-Items-Label'), hint: L('gatherItems-Items-Hint')
    }),
    quantity: new fields.NumberField({
        required: true, nullable: false, integer: true, min: 1, initial: 1,
        label: L('gatherItems-Quantity-Label'), hint: L('gatherItems-Quantity-Hint')
    })
});

/**
 * Put the items into the token's inventory (`api.inventory`).
 * @param {{ items: Set<string>, quantity: number }} settings - From `itemFields`
 * @param {TokenDocument} token - Who gets them
 * @param {(message: string) => void} notifyGM - Told of anything that could not be given
 * @returns {Promise<string[]>} What was given, by name. Empty when nothing was
 */
export async function giveItems(settings, token, notifyGM) {
    if (!settings.items.size) notifyGM('Gather Items has no items to give.');
    const given = [];
    for (const itemUuid of settings.items) {
        const item = await fromUuid(itemUuid);
        const result = item
            ? await grantItem({ targetActorUuid: token.actor.uuid, itemUuid, quantity: settings.quantity })
            : null;
        if (result?.ok) given.push(settings.quantity > 1 ? `${item.name} x${settings.quantity}` : item.name);
        else notifyGM(`Could not give ${item?.name ?? itemUuid} to ${token.name}${result?.code ? ` (${result.code})` : ''}.`);
    }
    return given;
}
