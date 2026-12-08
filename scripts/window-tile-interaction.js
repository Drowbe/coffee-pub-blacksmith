// ==================================================================
// ===== WINDOW-TILE-INTERACTION.JS =================================
// ==================================================================
// The GM's editor for one tile's interaction. The fields are drawn from data fields, so a behaviour another
// module registers gets a form without this window knowing anything about it.

import { MODULE } from './const.js';
import { postConsoleAndNotification } from './api-core.js';
import { BlacksmithWindowBaseV2 } from './window-base.js';
import { ToastManager } from './api-toast.js';
import { TileInteractionsAPI, TileInteractionsRegistry, TILE_INTERACTION_DEFAULTS } from './api-tile-interactions.js';
import { rollChoices, rollField } from './utility-roll-choices.js';
import { CUE_ANIMATIONS } from './utility-tile-cues.js';

const L = (key) => `${MODULE.ID}.${key}`;
const TRIGGER_KEYS = ['who', 'reach', 'cue', 'animation', 'solidOnly', 'once'];
const ROLL_KEYS = ['roll', 'dice', 'dc', 'failUses'];

/** The interaction's own settings, as a model, so they draw and clean like any behaviour's. */
let _Model = null;
function interactionModel(source) {
    _Model ??= class extends foundry.abstract.DataModel {
        static defineSchema() {
            const fields = foundry.data.fields;
            return {
                who: new fields.StringField({
                    required: true, blank: false, initial: TILE_INTERACTION_DEFAULTS.who,
                    choices: { anyone: 'Anyone', players: 'Players', npcs: 'NPCs', gm: 'GM only' },
                    label: L('tileInteraction-Who-Label'), hint: L('tileInteraction-Who-Hint')
                }),
                reach: new fields.NumberField({
                    required: false, nullable: true, integer: true, min: 1, initial: TILE_INTERACTION_DEFAULTS.reach,
                    label: L('tileInteraction-Reach-Label'), hint: L('tileInteraction-Reach-Hint')
                }),
                cue: new fields.StringField({
                    required: true, blank: false, initial: TILE_INTERACTION_DEFAULTS.cue,
                    choices: { hover: 'On hover', always: 'Always', none: 'Never (a secret)' },
                    label: L('tileInteraction-Cue-Label'), hint: L('tileInteraction-Cue-Hint')
                }),
                animation: new fields.StringField({
                    required: true, blank: false, initial: TILE_INTERACTION_DEFAULTS.animation, choices: CUE_ANIMATIONS,
                    label: L('tileInteraction-Animation-Label'), hint: L('tileInteraction-Animation-Hint')
                }),
                solidOnly: new fields.BooleanField({
                    initial: TILE_INTERACTION_DEFAULTS.solidOnly,
                    label: L('tileInteraction-SolidOnly-Label'), hint: L('tileInteraction-SolidOnly-Hint')
                }),
                once: new fields.BooleanField({
                    initial: TILE_INTERACTION_DEFAULTS.once,
                    label: L('tileInteraction-Once-Label'), hint: L('tileInteraction-Once-Hint')
                }),
                roll: rollField(fields, {
                    required: true, blank: false, initial: TILE_INTERACTION_DEFAULTS.roll,
                    choices: () => ({ none: { label: 'No roll' }, ...rollChoices() }),
                    label: L('tileInteraction-Roll-Label'), hint: L('tileInteraction-Roll-Hint')
                }),
                dice: new fields.StringField({
                    required: false, blank: true, initial: '',
                    label: L('tileInteraction-Dice-Label'), hint: L('tileInteraction-Dice-Hint')
                }),
                dc: new fields.NumberField({
                    required: false, nullable: true, integer: true, min: 1, initial: null,
                    label: L('tileInteraction-DC-Label'), hint: L('tileInteraction-DC-Hint')
                }),
                failUses: new fields.BooleanField({
                    initial: TILE_INTERACTION_DEFAULTS.failUses,
                    label: L('tileInteraction-FailUses-Label'), hint: L('tileInteraction-FailUses-Hint')
                })
            };
        }
    };
    const picked = Object.fromEntries([...TRIGGER_KEYS, ...ROLL_KEYS].filter((key) => key in source).map((key) => [key, source[key]]));
    return new _Model(picked, { strict: false });
}

/** Which outcome runs a behaviour, if any. It is the interaction's, not the behaviour's own settings. */
const whenField = () => new foundry.data.fields.StringField({
    required: true, blank: false, initial: 'success',
    choices: { success: 'On success', failure: 'On failure', always: 'Always', never: 'Never (Disabled)' },
    label: L('tileInteraction-When-Label'), hint: L('tileInteraction-When-Hint')
});

const say = (subtitle) => ToastManager.show({ title: 'Tile interactions', subtitle, icon: 'fa-solid fa-hand-pointer', duration: 5 });

/** Reset a tile and say what that did: the editor's button and the HUD's. */
export async function resetTileInteraction(tile) {
    const { reenabled, restored } = await TileInteractionsAPI.reset(tile);
    say(reenabled || restored ? 'Reset. It can be used again.' : 'Nothing to reset.');
}

/** Switch a tile's interaction off, or back on, leaving what it has done as it is. */
export async function setTileDisabled(tile, disabled) {
    const data = TileInteractionsAPI.get(tile);
    if (!data) return false;
    await TileInteractionsAPI.set(tile, { ...data, disabled });
    say(disabled ? 'Disabled. Nobody can use it.' : 'Enabled.');
    return true;
}

/** Run `work` on every tile of a scene that has an interaction, then say how many it changed. */
async function overScene(scene, verb, work) {
    let count = 0;
    let failed = 0;
    for (const tile of scene.tiles) {
        const data = TileInteractionsAPI.get(tile);
        if (!data) continue;
        try {
            if (await work(tile, data)) count += 1;
        } catch (error) {
            failed += 1;
            postConsoleAndNotification(MODULE.NAME, `Tile interactions: could not change tile ${tile.id}`, error, false, false);
        }
    }
    const done = count ? `${verb} ${count} ${count === 1 ? 'tile' : 'tiles'} on this scene.` : 'Nothing to change.';
    say(failed ? `${done} ${failed} failed; see the console.` : done);
}

export const resetSceneInteractions = (scene) => overScene(scene, 'Reset', async (tile) => {
    const { reenabled, restored } = await TileInteractionsAPI.reset(tile);
    return reenabled || restored;
});

export const disableSceneInteractions = (scene) => overScene(scene, 'Disabled', async (tile, data) => {
    if (data.disabled) return false;
    await TileInteractionsAPI.set(tile, { ...data, disabled: true });
    return true;
});

export class TileInteractionWindow extends BlacksmithWindowBaseV2 {

    static ROOT_CLASS = 'blacksmith-window-template-root';

    static DEFAULT_OPTIONS = foundry.utils.mergeObject({}, {
        classes: ['blacksmith-tile-interaction-window'],
        position: { width: 520, height: 700 },
        window: { title: 'Tile Interactions', resizable: true, minimizable: true, icon: 'fa-solid fa-hand-pointer' },
        windowSizeConstraints: { minWidth: 420, minHeight: 400 }
    });

    static PARTS = {
        body: { template: `modules/${MODULE.ID}/templates/window-template.hbs` }
    };

    static ACTION_HANDLERS = {
        'tile-behavior-add': (_event, _target, win) => win?._add(),
        'tile-behavior-remove': (_event, target, win) => win?._remove(target.dataset.id),
        'tile-interaction-reset': (_event, _target, win) => win?._reset(),
        'tile-interaction-disable': (_event, _target, win) => win?._toggleDisabled(),
        'tile-interaction-save': (_event, _target, win) => win?._save()
    };

    constructor(tile, options = {}) {
        super({ id: `blacksmith-tile-interaction-${tile.id}`, ...options });
        this.tile = tile;
        this.draft = TileInteractionsAPI.get(tile) ?? { ...TILE_INTERACTION_DEFAULTS, behaviors: [] };
    }

    async getData() {
        const esc = foundry.utils.escapeHTML;
        const types = TileInteractionsAPI.getBehaviorTypes();
        const section = (icon, title, body, extra = '') => `
            <div class="blacksmith-window-section">
                <div class="blacksmith-window-section-header"><i class="${esc(icon)}"></i><span>${esc(title)}</span>${extra}</div>
                ${body}
            </div>`;
        const behaviors = this.draft.behaviors.map((behavior) => {
            const type = types.find((entry) => entry.type === behavior.type);
            const remove = `<button type="button" class="blacksmith-window-btn-secondary blacksmith-tile-interaction-remove" data-action="tile-behavior-remove" data-id="${esc(behavior.id)}" data-tooltip="Remove this behavior" aria-label="Remove this behavior"><i class="fa-solid fa-trash"></i></button>`;
            return section(
                type?.icon ?? 'fa-solid fa-circle-question',
                type?.label ?? behavior.type,
                type
                    ? `<div data-slot="behavior" data-id="${esc(behavior.id)}"></div>`
                    : '<p>The module that provides this behavior is not active. Its settings are kept.</p>',
                remove
            );
        }).join('');
        const add = `
            <div class="blacksmith-tile-interaction-add">
                <select class="blacksmith-input" name="addType">${types.map((type) => `<option value="${esc(type.type)}">${esc(type.label)}</option>`).join('')}</select>
                <button type="button" class="blacksmith-window-btn-secondary" data-action="tile-behavior-add"><i class="fa-solid fa-plus"></i> Add</button>
            </div>`;

        return {
            appId: this.id,
            showOptionBar: false,
            showHeader: true,
            headerIcon: 'fa-solid fa-hand-pointer',
            windowTitle: 'Tile Interactions',
            subtitle: this.draft.disabled ? 'Disabled. Nobody can use it.'
                : this.draft.once && this.draft.used ? 'Used. Reset it to use it again.' : 'What happens when this tile is double-clicked',
            showTools: false,
            showActionBar: true,
            bodyContent: `
                <form class="standard-form blacksmith-tile-interaction-form" autocomplete="off" onsubmit="return false">
                    ${section('fa-solid fa-hand-pointer', 'Trigger', '<div data-slot="trigger"></div>')}
                    ${section('fa-solid fa-dice-d20', 'Roll', '<div data-slot="roll"></div>')}
                    ${behaviors}
                    ${section('fa-solid fa-plus', 'Add a behavior', add)}
                </form>`,
            actionBarLeft: `<button type="button" class="blacksmith-window-btn-secondary" data-action="tile-interaction-reset"><i class="fa-solid fa-rotate-left"></i> Reset</button>
                <button type="button" class="blacksmith-window-btn-secondary" data-action="tile-interaction-disable"><i class="fa-solid ${this.draft.disabled ? 'fa-circle-check' : 'fa-ban'}"></i> ${this.draft.disabled ? 'Enable' : 'Disable'}</button>`,
            actionBarRight: '<button type="button" class="blacksmith-window-btn-primary" data-action="tile-interaction-save"><i class="fa-solid fa-floppy-disk"></i> Save</button>'
        };
    }

    /** The form controls are elements, not markup: a document or file picker loses its value as a string. */
    async _onRender(context, options) {
        await super._onRender?.(context, options);
        const root = this.element;
        const fill = (slot, model, keys, prefix) => {
            for (const key of keys) {
                slot?.append(model.schema.fields[key].toFormGroup({ localize: true }, { name: `${prefix}${key}`, value: model._source[key] }));
            }
        };
        const main = interactionModel(this.draft);
        fill(root.querySelector('[data-slot="trigger"]'), main, TRIGGER_KEYS, 'main.');
        fill(root.querySelector('[data-slot="roll"]'), main, ROLL_KEYS, 'main.');
        for (const behavior of this.draft.behaviors) {
            const model = TileInteractionsRegistry.settings(behavior.type, behavior.settings);
            if (!model) continue;
            const slot = root.querySelector(`[data-slot="behavior"][data-id="${behavior.id}"]`);
            slot?.append(whenField().toFormGroup({ localize: true }, { name: `when.${behavior.id}`, value: behavior.when }));
            fill(slot, model, Object.keys(model.schema.fields), `behaviors.${behavior.id}.`);
        }
    }

    /** Take what is typed into the draft, so adding or removing a behaviour does not lose it. */
    _collect() {
        const form = this.element?.querySelector('form');
        if (!form) return;
        const Extended = foundry.applications.ux.FormDataExtended;
        const data = foundry.utils.expandObject(new Extended(form).object);
        Object.assign(this.draft, interactionModel(data.main ?? {}).toObject());
        for (const behavior of this.draft.behaviors) {
            behavior.when = data.when?.[behavior.id] ?? behavior.when;
            const typed = data.behaviors?.[behavior.id];
            const model = typed ? TileInteractionsRegistry.settings(behavior.type, typed) : null;
            if (model) behavior.settings = model.toObject();
        }
    }

    _add() {
        const type = this.element?.querySelector('[name="addType"]')?.value;
        if (!type) return;
        this._collect();
        this.draft.behaviors.push({ id: foundry.utils.randomID(), type, when: 'success', settings: {}, state: {} });
        return this.render();
    }

    _remove(id) {
        this._collect();
        this.draft.behaviors = this.draft.behaviors.filter((behavior) => behavior.id !== id);
        return this.render();
    }

    async _reset() {
        this._collect();
        await resetTileInteraction(this.tile);
        this.draft.used = false;
        this.draft.disabled = false;
        for (const behavior of this.draft.behaviors) behavior.state = {};
        return this.render();
    }

    async _toggleDisabled() {
        this._collect();
        const disabled = !TileInteractionsAPI.get(this.tile)?.disabled;
        if (!await setTileDisabled(this.tile, disabled)) return say('Save it first.');
        this.draft.disabled = disabled;
        return this.render();
    }

    async _save() {
        this._collect();
        // The tile may have been used while this was open: that part is the tile's, not the form's.
        const current = TileInteractionsAPI.get(this.tile);
        this.draft.used = !!current?.used;
        this.draft.disabled = !!current?.disabled;
        for (const behavior of this.draft.behaviors) {
            behavior.state = current?.behaviors.find((entry) => entry.id === behavior.id)?.state ?? {};
        }
        await TileInteractionsAPI.set(this.tile, this.draft);
        say(this.draft.behaviors.length ? 'Saved.' : 'Removed: it has no behaviors.');
        return this.close();
    }
}

/** Open the editor for a tile, raising the open one if there is one. GM only. */
export function openTileInteractionWindow(tile) {
    if (!game.user?.isGM || !tile?.id) return null;
    const open = foundry.applications.instances.get(`blacksmith-tile-interaction-${tile.id}`);
    if (open) {
        open.bringToFront();
        return open;
    }
    const editor = new TileInteractionWindow(tile);
    editor.render(true);
    return editor;
}
