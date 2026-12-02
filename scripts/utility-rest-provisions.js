// ==================================================================
// ===== UTILITY-REST-PROVISIONS – what counts as food and water ====
// ==================================================================
//
// The rest's master list of provisions is two world settings, Food Items and Water
// Items: comma-separated item names, searched in order by `RestManager._findProvision`.
// This file is the other end of them. It scans the party's inventories for things that
// look like food or drink, sorts what it finds against those lists, and writes the GM's
// verdict back.
//
// IT DECIDES NOTHING. Every row it finds is a suggestion for the GM to accept or refuse;
// the lists stay the only thing the rest reads, and they stay hand-editable in settings.
// The scan is a faster way to fill them, not a second source of truth.
//
// A REFUSAL IS REMEMBERED. An item the GM unchecks goes on `restProvisionIgnored`, so
// "Potion-flavoured Candy" is not offered as new on every scan. It still appears, in its
// own section and unchecked, carried or not, so the GM can change their mind.
//
// AUTOMATIC OR ASK FIRST. A listed name on `restProvisionAsk` is used only when the player
// chooses it (a rare herb they may rather keep, and forage instead); every other listed
// name is eaten without asking. Empty means all automatic, which is how the rest behaved
// before the distinction existed.
//
// Matching follows the rest's own rule: the trimmed, lower-cased name. Two items called
// "Rations" on two characters are one provision, and the list holds the name, not the item.

import { MODULE } from './const.js';
import { getSettingSafely, postConsoleAndNotification } from './api-core.js';
import { PartyAPI } from './api-party.js';
import { RestManager } from './manager-rest.js';

const FOOD_SETTING = 'restFoodItems';
const WATER_SETTING = 'restWaterItems';
const IGNORED_SETTING = 'restProvisionIgnored';
const ASK_SETTING = 'restProvisionAsk';

/** A stored name list (ignored, ask-first). Older entries are bare keys; newer ones keep the spelling. */
function readNames(key) {
    const value = getSettingSafely(MODULE.ID, key, []);
    return (Array.isArray(value) ? value : []).map((name) => String(name ?? '').trim()).filter(Boolean);
}

// Whole words, matched against the item's name split on anything that is not a letter.
// Plurals are listed rather than stemmed: "nut" must not match "nutmeg", and a stemmer
// would need its own exceptions to avoid it.
const DRINK_WORDS = new Set([
    'water', 'waterskin', 'waterskins', 'canteen', 'canteens', 'drink', 'drinks',
    'ale', 'ales', 'beer', 'beers', 'lager', 'stout', 'wine', 'wines', 'mead', 'cider',
    'milk', 'juice', 'tea', 'coffee', 'grog', 'rum', 'whiskey', 'whisky', 'brandy', 'spirits'
]);
const FOOD_WORDS = new Set([
    'ration', 'rations', 'food', 'meal', 'meals', 'bread', 'loaf', 'loaves', 'cheese', 'cheeses',
    'berry', 'berries', 'fruit', 'fruits', 'apple', 'apples', 'pear', 'pears', 'nut', 'nuts',
    'jerky', 'meat', 'meats', 'fish', 'sausage', 'sausages', 'ham', 'bacon', 'egg', 'eggs',
    'stew', 'soup', 'porridge', 'rice', 'grain', 'oats', 'biscuit', 'biscuits', 'hardtack',
    'cake', 'cakes', 'pie', 'pies', 'honey', 'mushroom', 'mushrooms', 'vegetable', 'vegetables',
    'potato', 'potatoes', 'carrot', 'carrots', 'turnip', 'turnips', 'onion', 'onions',
    'pemmican', 'candy', 'sweets', 'chocolate', 'cookie', 'cookies', 'snack', 'snacks', 'provisions'
]);

// Names that carry a food or drink word and are not one. A short list of the common
// offenders; anything else the GM refuses once and it is remembered.
const NOT_FOOD_WORDS = new Set(['holy', 'breathing', 'walking', 'oil', 'acid', 'poison']);

// Consumable subtypes that are never provisions, however they are named: a Potion of
// Water Breathing is a potion. `food` is the one subtype that is always a candidate.
const NOT_FOOD_SUBTYPES = new Set(['potion', 'poison', 'scroll', 'wand', 'rod', 'ammo']);

// Item types that can sit in a pack. Weapons are left out: a "Ham Hock Club" is a weapon.
const PHYSICAL_TYPES = new Set(['consumable', 'loot', 'container', 'equipment', 'tool']);

/** The trimmed, lower-cased name: the key the rest itself matches on. */
export function provisionKey(name) {
    return String(name ?? '').trim().toLowerCase();
}

function words(name) {
    return provisionKey(name).split(/[^a-z]+/).filter(Boolean);
}

/** A comma-separated setting as an ordered list of names, as the rest reads it. */
function readList(key, fallback) {
    return String(getSettingSafely(MODULE.ID, key, fallback) ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
}

/**
 * Whether an item looks like food or drink, and which.
 * @param {Item} item
 * @returns {'food'|'water'|null}
 */
export function classifyProvision(item) {
    if (!PHYSICAL_TYPES.has(item?.type)) return null;
    const subtype = item.system?.type?.value ?? null;
    if (item.type === 'consumable' && NOT_FOOD_SUBTYPES.has(subtype)) return null;

    const tokens = words(item.name);
    if (tokens.some((word) => NOT_FOOD_WORDS.has(word))) return null;
    const drink = tokens.some((word) => DRINK_WORDS.has(word));
    const food = tokens.some((word) => FOOD_WORDS.has(word));

    // dnd5e's own Food subtype covers drink too, so the name still says which.
    if (item.type === 'consumable' && subtype === 'food') return drink && !food ? 'water' : 'food';
    if (drink) return 'water';
    if (food) return 'food';
    return null;
}

/**
 * Whether the item's NAME says food or drink, as opposed to only dnd5e's Food subtype.
 * The subtype is applied generously by content (whole herb compendiums carry it), so the
 * scan offers a subtype-only match unticked and a named one ticked.
 * @param {Item} item
 * @returns {boolean}
 */
function namedAsProvision(item) {
    return words(item?.name).some((word) => DRINK_WORDS.has(word) || FOOD_WORDS.has(word));
}

/**
 * Scan the party's inventories and sort what looks like food or drink against the lists.
 *
 * The party is `api.party.resting()`, the same roster the rest window offers, so a
 * familiar's saddlebag counts.
 *
 * @returns {{
 *   current: Array<ProvisionRow>,
 *   found: Array<ProvisionRow>,
 *   ignored: Array<ProvisionRow>,
 *   scanned: number
 * }}
 *   `current` is every name on the two lists, in list order, whether or not anyone carries
 *   it. `found` is what the scan turned up that is on neither list and not refused.
 *   `ignored` is what the scan turned up that the GM refused before.
 *
 * @typedef {object} ProvisionRow
 * @property {string} key - Lower-cased name
 * @property {string} name - Display name: the list's spelling, else the first item's
 * @property {'food'|'water'} kind
 * @property {string|null} img
 * @property {Array<{uuid: string, name: string, count: number}>} carriers
 * @property {boolean} listable - False when the name holds a comma, which the list cannot
 * @property {boolean} suggested - The name says food or drink. False when only dnd5e's Food
 *   subtype matched, so the window offers the row unticked.
 * @property {boolean} auto - Eaten without asking. True for a listed name not on the ask-first
 *   list; false for anything not yet listed, so a find is asked about until the GM says otherwise.
 * @property {string|null} itemUuid - One carried copy, for the window to open. Null when nobody
 *   carries it.
 */
export function scanProvisions() {
    const actors = PartyAPI.resting();
    const food = readList(FOOD_SETTING, 'Rations');
    const water = readList(WATER_SETTING, 'Waterskin, Water (Pint)');
    const ignoredNames = readNames(IGNORED_SETTING);
    const ignoredKeys = new Set(ignoredNames.map(provisionKey));
    const askKeys = new Set(readNames(ASK_SETTING).map(provisionKey));

    const rows = new Map();
    const row = (name, kind, img = null) => {
        const key = provisionKey(name);
        if (!rows.has(key)) {
            rows.set(key, {
                key, name: name.trim(), kind, img, carriers: [], listable: !name.includes(','),
                suggested: true, auto: false, itemUuid: null
            });
        }
        const entry = rows.get(key);
        if (!entry.img && img) entry.img = img;
        return entry;
    };

    // The lists first, so a listed item keeps the list's spelling and kind.
    for (const name of food) row(name, 'food');
    for (const name of water) if (!rows.has(provisionKey(name))) row(name, 'water');
    const listed = new Set(rows.keys());
    for (const entry of rows.values()) entry.auto = !askKeys.has(entry.key);

    for (const actor of actors) {
        for (const item of actor.items ?? []) {
            const key = provisionKey(item.name);
            const kind = listed.has(key) ? rows.get(key).kind : classifyProvision(item);
            if (!kind) continue;
            const fresh = !rows.has(key);
            const entry = row(item.name, kind, item.img ?? null);
            if (fresh && !listed.has(key)) entry.suggested = namedAsProvision(item);
            entry.itemUuid ??= item.uuid ?? null;
            const count = RestManager._remaining(item);
            const carrier = entry.carriers.find((c) => c.uuid === actor.uuid);
            if (carrier) carrier.count += count;
            else entry.carriers.push({ uuid: actor.uuid, name: actor.name, count });
        }
    }

    // EVERY REFUSAL IS SHOWN, carried or not. Otherwise a name refused while somebody had it
    // could only come back by typing it into the settings once the party had sold the last
    // one. Not carried, there is no item to read a kind from, so the name decides.
    for (const name of ignoredNames) {
        const key = provisionKey(name);
        if (rows.has(key)) continue;
        const drink = words(name).some((word) => DRINK_WORDS.has(word));
        row(name, drink ? 'water' : 'food');
    }

    const all = [...rows.values()];
    const byName = (a, b) => a.name.localeCompare(b.name);
    // Ticked suggestions first, so thirty subtype-only herbs do not bury the cheese.
    const suggestedFirst = (a, b) => (b.suggested - a.suggested) || byName(a, b);
    return {
        current: all.filter((r) => listed.has(r.key)),
        found: all.filter((r) => !listed.has(r.key) && !ignoredKeys.has(r.key)).sort(suggestedFirst),
        ignored: all.filter((r) => !listed.has(r.key) && ignoredKeys.has(r.key)).sort(byName),
        scanned: actors.length
    };
}

/**
 * Add one item to one list: what a GM allowing a player's "but I have berries" does.
 *
 * Only that list is touched. `saveProvisions` would take a name off the OTHER list when
 * its kind differs, which is right for the Provisions tab, where the GM sees both lists,
 * and wrong here, where cheese allowed as food says nothing about whether it is water.
 *
 * @param {string} name
 * @param {'food'|'water'} kind
 * @returns {Promise<boolean>} whether the lists were written
 */
export async function acceptProvision(name, kind) {
    const clean = String(name ?? '').trim();
    // A comma would split the name in two on the next read.
    if (!clean || clean.includes(',')) return false;
    const key = provisionKey(clean);
    const [setting, fallback] = kind === 'water'
        ? [WATER_SETTING, 'Waterskin, Water (Pint)']
        : [FOOD_SETTING, 'Rations'];

    const list = readList(setting, fallback);
    const ignored = readNames(IGNORED_SETTING);
    const ask = readNames(ASK_SETTING);
    try {
        if (!list.some((entry) => provisionKey(entry) === key)) {
            await game.settings.set(MODULE.ID, setting, [...list, clean].join(', '));
            // ASK FIRST, because the player argued for it: something allowed once is now an
            // option on later nights, not a thing taken from their pack without asking.
            if (!ask.some((entry) => provisionKey(entry) === key)) {
                await game.settings.set(MODULE.ID, ASK_SETTING, [...ask, clean]);
            }
        }
        if (ignored.some((entry) => provisionKey(entry) === key)) {
            await game.settings.set(MODULE.ID, IGNORED_SETTING, ignored.filter((entry) => provisionKey(entry) !== key));
        }
    } catch (error) {
        postConsoleAndNotification(MODULE.NAME, `Rest: Could not add ${clean} to the provisions list`, error, false, false);
        return false;
    }
    return true;
}

/**
 * Write the GM's verdict back to the lists.
 *
 * ORDER IS KEPT. The rest eats the first listed provision a character has, so a GM who
 * put "Rations" first still has rations eaten first; anything new goes after what was
 * there. An item whose kind changed moves to the end of the other list.
 *
 * A refused item goes on the ignore list, and an accepted one comes off it, so an item
 * once refused and later accepted is not refused twice.
 *
 * A kept item is automatic or asks first (`auto`); a refused one is neither, since it is no
 * longer listed. Names are stored with their spelling, so the Ignored group can show a
 * refusal nobody carries any more.
 *
 * @param {Array<{key: string, name: string, kind: 'food'|'water', keep: boolean, auto: boolean}>} decisions
 */
export async function saveProvisions(decisions) {
    const decided = new Map(decisions.map((d) => [d.key, d]));
    const build = (key, fallback, kind) => {
        const kept = readList(key, fallback).filter((name) => {
            const d = decided.get(provisionKey(name));
            return !d || (d.keep && d.kind === kind);
        });
        const keptKeys = new Set(kept.map(provisionKey));
        for (const d of decisions) {
            if (d.keep && d.kind === kind && !keptKeys.has(d.key) && !d.name.includes(',')) kept.push(d.name);
        }
        return kept;
    };

    const food = build(FOOD_SETTING, 'Rations', 'food');
    const water = build(WATER_SETTING, 'Waterskin, Water (Pint)', 'water');

    // key -> stored name. An older bare key is replaced by the spelling when it is decided again.
    const named = (key) => new Map(readNames(key).map((name) => [provisionKey(name), name]));
    const ignored = named(IGNORED_SETTING);
    const ask = named(ASK_SETTING);
    for (const d of decisions) {
        if (d.keep) ignored.delete(d.key);
        else ignored.set(d.key, d.name);
        if (d.keep && !d.auto) ask.set(d.key, d.name);
        else ask.delete(d.key);
    }
    const sorted = (map) => [...map.values()].sort((a, b) => a.localeCompare(b));

    try {
        await game.settings.set(MODULE.ID, FOOD_SETTING, food.join(', '));
        await game.settings.set(MODULE.ID, WATER_SETTING, water.join(', '));
        await game.settings.set(MODULE.ID, IGNORED_SETTING, sorted(ignored));
        await game.settings.set(MODULE.ID, ASK_SETTING, sorted(ask));
    } catch (error) {
        postConsoleAndNotification(MODULE.NAME, 'Rest: Could not save the provisions list', error, false, true);
        return null;
    }
    return { food, water, ignored: ignored.size };
}
