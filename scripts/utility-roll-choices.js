// ==================================================================
// ===== UTILITY-ROLL-CHOICES.JS ====================================
// ==================================================================
// "Which roll?" as a form field, shared by the Request a Roll region behaviour and tile interactions.

import { QuickRollsManager } from './manager-quick-rolls.js';

/**
 * The tool's own catalog, as one grouped dropdown, alphabetical in its groups and by group: every skill,
 * ability check and saving throw the system defines, the Quick Rolls library, and a dice formula. A value is
 * `type:id` -- `skill:prc`, `save:dex`, `quick:<id>` -- so the pick says both what kind of roll and which.
 *
 * Built each time the form is drawn, so a roll added to the library appears without a reload, and labels are
 * localized. A contested quick roll is left out: it needs two sides, and these callers have one token.
 */
export function rollChoices() {
    const dnd = CONFIG.DND5E ?? {};
    const entries = [];
    const add = (group, value, label) => entries.push({ group, value, label: String(label) });
    const label = (data) => game.i18n.localize(data?.label ?? '');

    for (const [id, data] of Object.entries(dnd.skills ?? {})) add('Skill', `skill:${id}`, label(data));
    for (const [id, data] of Object.entries(dnd.abilities ?? {})) add('Ability Check', `ability:${id}`, label(data));
    for (const [id, data] of Object.entries(dnd.abilities ?? {})) add('Saving Throw', `save:${id}`, label(data));
    add('Saving Throw', 'save:death', 'Death');
    add('Dice', 'dice', 'Dice formula');
    for (const roll of QuickRollsManager.all()) {
        if (roll.mode !== 'contested') add('Quick Roll', `quick:${roll.id}`, roll.label);
    }

    const byText = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' });
    entries.sort((x, y) => byText(x.group, y.group) || byText(x.label, y.label));
    return Object.fromEntries(entries.map(({ group, value, label }) => [value, { group, label }]));
}

/**
 * A dropdown of rolls. A quick roll is a library entry that can be deleted, and a stale id must not make the
 * whole record invalid on load. Its absence is handled when the roll is asked for.
 */
export const rollField = (fields, options) => new (class extends fields.StringField {
    _isValidChoice(value) { return value.startsWith('quick:') || super._isValidChoice(value); }
})(options);

/**
 * What a roll field and its dice formula ask for.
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
