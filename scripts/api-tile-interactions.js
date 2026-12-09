// ==================================================================
// ===== API-TILE-INTERACTIONS.JS ===================================
// ==================================================================
//
// What happens when somebody uses a tile: the registry of behaviours, and the record kept on the tile.
// `api.tileInteractions`. Blacksmith's own behaviours register through it (manager-tile-behaviors.js);
// the clicking, the roll and the cue are manager-tile-interactions.js.
//
// The record is a flag on the tile, so moving, copying and exporting the tile carry it. Nothing here is a
// Foundry document type, so a behaviour can be registered at any time and needs nothing in module.json, and a
// tile whose behaviour's module is switched off keeps its settings.
//
// See documentation/api/api-tile-interactions.md.

import { MODULE } from './const.js';
import { postConsoleAndNotification } from './api-core.js';

const FLAG = 'interaction';
const NAME = /^[a-z][a-zA-Z0-9]*$/;

/** type -> { moduleId, label, icon, fields, run, reset, tidy, Model } */
const _types = new Map();

/** What can set a tile off. */
export const TILE_TRIGGERS = Object.freeze({
    dblclick: 'Double-click', click: 'Single click', hover: 'Hover',
    moveOnto: 'Move onto', moveOff: 'Move off', moveNear: 'Move near'
});

/** A record's values where it states none: how the tile looks, and whether it is spent or switched off. */
export const TILE_INTERACTION_DEFAULTS = Object.freeze({
    cue: 'hover', animation: 'pulse', solidOnly: true, used: false, disabled: false
});

/**
 * A chain's values where it states none: one trigger, what it asks and does, and what that leaves behind.
 * `reach: null` means from anywhere on the scene. `after` is 'again', 'chain' or 'tile'.
 */
export const TILE_CHAIN_DEFAULTS = Object.freeze({
    name: '', trigger: 'dblclick', who: 'anyone', reach: 1, proximity: 2,
    roll: 'none', dice: '', dc: null, after: 'chain', failUses: false, used: false
});

function normalize(data) {
    return {
        ...TILE_INTERACTION_DEFAULTS,
        ...data,
        chains: (data?.chains ?? []).map((chain) => ({
            ...TILE_CHAIN_DEFAULTS,
            ...chain,
            id: chain.id || foundry.utils.randomID(),
            behaviors: (chain.behaviors ?? []).map((behavior) => ({
                id: behavior.id || foundry.utils.randomID(),
                type: behavior.type,
                when: behavior.when || 'success',
                settings: behavior.settings ?? {},
                state: behavior.state ?? {}
            }))
        }))
    };
}

const hasBehaviors = (data) => !!data?.chains?.some((chain) => chain.behaviors?.length);

/** Let each behaviour adjust its settings to the tile they are about to be saved on. */
function tidied(tile, record) {
    for (const chain of record.chains) {
        chain.behaviors = chain.behaviors.map((behavior) => {
            const tidy = _types.get(behavior.type)?.tidy;
            return tidy ? { ...behavior, settings: tidy(behavior.settings, tile) } : behavior;
        });
    }
    return record;
}

export const TileInteractionsRegistry = {

    /** The registered entry for a type, or null. */
    entry: (type) => _types.get(type) ?? null,

    /**
     * A type's settings as a data model: defaults filled in, sets and the like made real.
     * @returns {object|null} Null when the type is not registered or its settings cannot be read
     */
    settings(type, source = {}) {
        const entry = _types.get(type);
        if (!entry) return null;
        try {
            entry.Model ??= class extends foundry.abstract.DataModel {
                static defineSchema() { return entry.fields(foundry.data.fields); }
            };
            return new entry.Model(foundry.utils.deepClone(source), { strict: false });
        } catch (error) {
            postConsoleAndNotification(MODULE.NAME, `Tile interactions: could not read settings for ${type}`, error, false, false);
            return null;
        }
    }
};

export const TileInteractionsAPI = {

    /**
     * Register a behaviour a GM can put on a tile.
     * @param {object} spec
     * @param {string} spec.moduleId - Your module id; it namespaces the type
     * @param {string} spec.name - Lower camel case (`openShop`). The type is `<moduleId>.<name>`
     * @param {string} spec.label - Its name in the editor. A localization key is localized
     * @param {string} [spec.icon='fa-solid fa-hand-pointer']
     * @param {(fields: object) => Record<string, object>} spec.fields - Returns the schema; receives `foundry.data.fields`
     * @param {(context: object) => Promise<false|{values?: object}|void>} spec.run - Does the thing, on the active
     *   GM's client. Return false to stop the behaviours after it, and leave the tile unused if nothing ran before
     * @param {(context: object) => Promise<boolean|void>} [spec.reset] - Puts back what `run` changed
     * @param {(settings: object, tile: TileDocument) => object} [spec.tidy] - The plain settings as they are about
     *   to be saved on that tile; return what to store
     * @returns {string} The type
     */
    registerBehavior(spec) {
        const { moduleId, name, label, fields, run, reset, tidy, icon } = spec ?? {};
        if (!moduleId || !game.modules.get(moduleId)) throw new TypeError('tileInteractions: moduleId must be an installed module id');
        if (typeof name !== 'string' || !NAME.test(name)) throw new TypeError('tileInteractions: name must be lower camel case, like openShop');
        if (!label || typeof label !== 'string') throw new TypeError('tileInteractions: a label (string) is required');
        if (typeof fields !== 'function') throw new TypeError('tileInteractions: fields must be a function returning the schema');
        if (typeof run !== 'function') throw new TypeError('tileInteractions: run must be a function');
        if (reset != null && typeof reset !== 'function') throw new TypeError('tileInteractions: reset must be a function');
        if (tidy != null && typeof tidy !== 'function') throw new TypeError('tileInteractions: tidy must be a function');

        const type = `${moduleId}.${name}`;
        if (_types.has(type)) throw new Error(`tileInteractions: ${type} is already registered`);
        _types.set(type, { moduleId, label, icon: icon || 'fa-solid fa-hand-pointer', fields, run, reset: reset ?? null, tidy: tidy ?? null, Model: null });
        return type;
    },

    /** Every registered behaviour, sorted by label. */
    getBehaviorTypes() {
        return [..._types.entries()]
            .map(([type, entry]) => ({ type, moduleId: entry.moduleId, label: game.i18n.localize(entry.label), icon: entry.icon }))
            .sort((a, b) => a.label.localeCompare(b.label));
    },

    /** A tile's interaction, as a copy, or null when it has none. */
    get(tile) {
        const stored = tile?.getFlag?.(MODULE.ID, FLAG);
        return hasBehaviors(stored) ? normalize(foundry.utils.deepClone(stored)) : null;
    },

    /**
     * Write a tile's interaction. One with no behaviours in any chain removes it. GM only.
     * @param {TileDocument} tile
     * @param {object|null} data - `{ cue, animation, solidOnly, used, disabled, chains: [{ name, trigger, who, reach,
     *   proximity, roll, dice, dc, after, failUses, used, behaviors: [{ type, when, settings }] }] }`
     */
    async set(tile, data) {
        if (!game.user?.isGM) throw new Error('tileInteractions: only a GM can change a tile');
        if (!hasBehaviors(data)) return tile.unsetFlag(MODULE.ID, FLAG);
        return tile.setFlag(MODULE.ID, FLAG, tidied(tile, normalize(data)));
    },

    /**
     * Make a tile unused and enabled again, and let its behaviours put back what they changed. GM only.
     * @returns {Promise<{ reenabled: boolean, restored: number }>}
     */
    async reset(tile) {
        if (!game.user?.isGM) throw new Error('tileInteractions: only a GM can reset a tile');
        const data = this.get(tile);
        if (!data) return { reenabled: false, restored: 0 };

        const reenabled = data.used || data.disabled || data.chains.some((chain) => chain.used);
        let restored = 0;
        for (const behavior of data.chains.flatMap((chain) => chain.behaviors)) {
            const entry = _types.get(behavior.type);
            // A behaviour whose module is off keeps its state, to be put back when it returns.
            if (!entry) continue;
            if (entry.reset) {
                const settings = TileInteractionsRegistry.settings(behavior.type, behavior.settings);
                if (await entry.reset({ tile, settings, state: behavior.state })) restored += 1;
            }
            behavior.state = {};
        }
        data.used = false;
        data.disabled = false;
        for (const chain of data.chains) chain.used = false;
        await this.set(tile, data);
        return { reenabled, restored };
    }
};
