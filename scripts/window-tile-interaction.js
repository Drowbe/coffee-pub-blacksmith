// ==================================================================
// ===== WINDOW-TILE-INTERACTION.JS =================================
// ==================================================================
// The GM's editor for one tile's interaction: how the tile looks, then a tab for each trigger, read top to
// bottom as when, check, then, afterwards. The fields are drawn from data fields, so a behaviour another module
// registers gets a form without this window knowing anything about it.

import { MODULE } from './const.js';
import { postConsoleAndNotification } from './api-core.js';
import { BlacksmithWindowBaseV2 } from './window-base.js';
import { ToastManager } from './api-toast.js';
import { TileInteractionsAPI, TileInteractionsRegistry, TILE_INTERACTION_DEFAULTS, TILE_CHAIN_DEFAULTS, TILE_TRIGGERS } from './api-tile-interactions.js';
import { rollChoices, rollField } from './utility-roll-choices.js';
import { CUE_ANIMATIONS } from './utility-tile-cues.js';
import { UIContextMenu } from './ui-context-menu.js';
import { DialogAPI } from './api-dialog.js';

const L = (key) => `${MODULE.ID}.${key}`;
const TILE_KEYS = ['cue', 'animation', 'solidOnly'];
const CHAIN_KEYS = ['name', 'trigger', 'who', 'reach', 'proximity', 'roll', 'dice', 'dc', 'after', 'failUses'];
const POINTER_TRIGGERS = ['dblclick', 'click', 'hover'];
const TRIGGER_ICONS = {
    dblclick: 'fa-solid fa-computer-mouse', click: 'fa-solid fa-arrow-pointer', hover: 'fa-solid fa-hand-pointer',
    moveOnto: 'fa-solid fa-shoe-prints', moveOff: 'fa-solid fa-person-walking-arrow-right', moveNear: 'fa-solid fa-location-crosshairs'
};

// The editor's own fields, as models, so they draw and clean like any behaviour's. Built on first use.
let _models = null;
function models() {
    if (_models) return _models;
    const fields = foundry.data.fields;
    const text = (key) => ({ label: L(`tileInteraction-${key}-Label`), hint: L(`tileInteraction-${key}-Hint`) });
    const choice = (initial, choices, key) => new fields.StringField({ required: true, blank: false, initial, choices, ...text(key) });
    const flag = (initial, key) => new fields.BooleanField({ initial, ...text(key) });
    const count = (initial, key, options = {}) => new fields.NumberField({ integer: true, min: 1, initial, ...options, ...text(key) });
    const line = (key) => new fields.StringField({ required: false, blank: true, initial: '', ...text(key) });
    const model = (schema) => class extends foundry.abstract.DataModel {
        static defineSchema() { return schema(); }
    };

    _models = {
        tile: model(() => ({
            cue: choice(TILE_INTERACTION_DEFAULTS.cue, { hover: 'On hover', always: 'Always', none: 'Never (a secret)' }, 'Cue'),
            animation: choice(TILE_INTERACTION_DEFAULTS.animation, CUE_ANIMATIONS, 'Animation'),
            solidOnly: flag(TILE_INTERACTION_DEFAULTS.solidOnly, 'SolidOnly')
        })),
        chain: model(() => ({
            name: line('Name'),
            trigger: choice(TILE_CHAIN_DEFAULTS.trigger, TILE_TRIGGERS, 'Trigger'),
            who: choice(TILE_CHAIN_DEFAULTS.who, { anyone: 'Anyone', players: 'Players', npcs: 'NPCs', gm: 'GM only' }, 'Who'),
            reach: count(TILE_CHAIN_DEFAULTS.reach, 'Reach', { required: false, nullable: true }),
            proximity: count(TILE_CHAIN_DEFAULTS.proximity, 'Proximity', { required: true, nullable: false }),
            roll: rollField(fields, {
                required: true, blank: false, initial: TILE_CHAIN_DEFAULTS.roll,
                choices: () => ({ none: { label: 'No roll' }, ...rollChoices() }),
                ...text('Roll')
            }),
            dice: line('Dice'),
            dc: count(null, 'DC', { required: false, nullable: true }),
            after: choice(TILE_CHAIN_DEFAULTS.after, { again: 'It can happen again', chain: 'This trigger stops', tile: 'The whole tile stops' }, 'After'),
            failUses: flag(TILE_CHAIN_DEFAULTS.failUses, 'FailUses')
        }))
    };
    return _models;
}

/** One of the editor's models holding what `source` says, for the keys it has. */
function read(kind, keys, source) {
    const picked = Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
    return new (models()[kind])(picked, { strict: false });
}

/** Which outcome runs a behaviour, if any. It is the interaction's, not the behaviour's own settings. */
const whenField = () => new foundry.data.fields.StringField({
    required: true, blank: false, initial: 'success',
    choices: { success: 'On success', failure: 'On failure', always: 'Always', never: 'Never (Disabled)' },
    label: L('tileInteraction-When-Label'), hint: L('tileInteraction-When-Hint')
});

const newChain = (trigger) => ({ ...TILE_CHAIN_DEFAULTS, trigger, id: foundry.utils.randomID(), behaviors: [] });

/** A tab's name: its own, else its trigger's, numbered when an earlier unnamed tab has the same one. */
function tabLabel(chain, chains) {
    if (chain.name) return chain.name;
    const label = TILE_TRIGGERS[chain.trigger] ?? 'Trigger';
    const earlier = chains.slice(0, chains.indexOf(chain)).filter((entry) => !entry.name && entry.trigger === chain.trigger).length;
    return earlier ? `${label} ${earlier + 1}` : label;
}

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
        'tile-tab': (_event, target, win) => win?._select(target.dataset.value),
        'tile-tab-add': (event, _target, win) => win?._chooseTrigger(event),
        'tile-tab-delete': (_event, _target, win) => win?._deleteChain(),
        'tile-behavior-add': (_event, _target, win) => win?._add(),
        'tile-behavior-remove': (_event, target, win) => win?._remove(target.dataset.id),
        'tile-behavior-up': (_event, target, win) => win?._move(target.dataset.id, -1),
        'tile-behavior-down': (_event, target, win) => win?._move(target.dataset.id, 1),
        'tile-interaction-reset': (_event, _target, win) => win?._reset(),
        'tile-interaction-disable': (_event, _target, win) => win?._toggleDisabled(),
        'tile-interaction-save': (_event, _target, win) => win?._save()
    };

    constructor(tile, options = {}) {
        super({ id: `blacksmith-tile-interaction-${tile.id}`, ...options });
        this.tile = tile;
        this.draft = TileInteractionsAPI.get(tile) ?? { ...TILE_INTERACTION_DEFAULTS, chains: [] };
        this.activeId = this.draft.chains[0]?.id ?? null;
    }

    get chain() {
        return this.draft.chains.find((chain) => chain.id === this.activeId) ?? this.draft.chains[0] ?? null;
    }

    async getData() {
        const esc = foundry.utils.escapeHTML;
        const types = TileInteractionsAPI.getBehaviorTypes();
        const active = this.chain;
        const section = (icon, title, body, extra = '') => `
            <div class="blacksmith-window-section">
                <div class="blacksmith-window-section-header"><i class="${esc(icon)}"></i><span>${esc(title)}</span>${extra}</div>
                ${body}
            </div>`;
        const control = (action, id, icon, label, disabled = false) => `<button type="button" class="blacksmith-window-btn-secondary" data-action="${action}" data-id="${esc(id)}" data-tooltip="${label}" aria-label="${label}"${disabled ? ' disabled' : ''}><i class="${icon}"></i></button>`;

        const tabs = this.draft.chains.map((chain) => `
            <button type="button" class="blacksmith-tab${chain === active ? ' is-active' : ''}" data-action="tile-tab" data-value="${esc(chain.id)}">
                <i class="${TRIGGER_ICONS[chain.trigger] ?? 'fa-solid fa-bolt'}"></i><span>${esc(tabLabel(chain, this.draft.chains))}</span>${chain.used ? '<i class="fa-solid fa-check" data-tooltip="Used"></i>' : ''}
            </button>`).join('');

        const behaviors = (active?.behaviors ?? []).map((behavior, index) => {
            const type = types.find((entry) => entry.type === behavior.type);
            const controls = `<span class="blacksmith-tile-interaction-controls">${
                control('tile-behavior-up', behavior.id, 'fa-solid fa-arrow-up', 'Move earlier', index === 0)}${
                control('tile-behavior-down', behavior.id, 'fa-solid fa-arrow-down', 'Move later', index === active.behaviors.length - 1)}${
                control('tile-behavior-remove', behavior.id, 'fa-solid fa-trash', 'Remove this behavior')}</span>`;
            return section(
                type?.icon ?? 'fa-solid fa-circle-question',
                `Then ${index + 1}: ${type?.label ?? behavior.type}`,
                type
                    ? `<div data-slot="behavior" data-id="${esc(behavior.id)}"></div>`
                    : '<p>The module that provides this behavior is not active. Its settings are kept.</p>',
                controls
            );
        }).join('');
        const add = `
            <div class="blacksmith-tile-interaction-add">
                <select class="blacksmith-input" name="addType">${types.map((type) => `<option value="${esc(type.type)}">${esc(type.label)}</option>`).join('')}</select>
                <button type="button" class="blacksmith-window-btn-secondary" data-action="tile-behavior-add"><i class="fa-solid fa-plus"></i> Add</button>
            </div>`;

        const panel = active ? `
            ${section('fa-solid fa-bolt', 'When', '<div data-slot="when"></div>')}
            ${section('fa-solid fa-dice-d20', 'Check', '<div data-slot="check"></div>')}
            ${behaviors}
            ${section('fa-solid fa-plus', active.behaviors.length ? 'Then also' : 'Then', add)}
            ${section('fa-solid fa-flag-checkered', 'Afterwards', '<div data-slot="after"></div>')}`
            : '<p class="blacksmith-tile-interaction-empty">Nothing happens yet. Add a trigger to say when something should.</p>';

        const used = this.draft.used || this.draft.chains.some((chain) => chain.used);
        return {
            appId: this.id,
            showOptionBar: false,
            showHeader: true,
            headerIcon: 'fa-solid fa-hand-pointer',
            windowTitle: 'Tile Interactions',
            subtitle: this.draft.disabled ? 'Disabled. Nobody can use it.'
                : used ? 'Used. Reset it to start over.' : 'When this happens, do that',
            showTools: false,
            showActionBar: true,
            bodyContent: `
                <form class="standard-form blacksmith-tile-interaction-form" autocomplete="off" onsubmit="return false">
                    ${section('fa-solid fa-image', 'The tile', '<div data-slot="tile"></div>')}
                    <nav class="blacksmith-tabs is-attached">
                        ${tabs}
                        <button type="button" class="blacksmith-tab" data-action="tile-tab-add"><i class="fa-solid fa-plus"></i><span>Add trigger</span></button>
                        ${active ? '<button type="button" class="blacksmith-window-btn-secondary blacksmith-tile-interaction-delete" data-action="tile-tab-delete"><i class="fa-solid fa-trash"></i> Delete this trigger</button>' : ''}
                    </nav>
                    <div class="blacksmith-tab-panel">${panel}</div>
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
        const chain = this.chain;
        const fill = (slot, model, keys, prefix) => {
            for (const key of keys) {
                slot?.append(model.schema.fields[key].toFormGroup({ localize: true }, { name: `${prefix}${key}`, value: model._source[key] }));
            }
        };
        const slot = (name) => root.querySelector(`[data-slot="${name}"]`);

        fill(slot('tile'), read('tile', TILE_KEYS, this.draft), TILE_KEYS, 'main.');

        if (chain) this._fillChain(chain, slot, fill);

        // The form is new on every render, so this cannot pile up.
        root.querySelector('form')?.addEventListener('change', (event) => {
            const name = event.target.name;
            if (['chain.trigger', 'chain.roll', 'chain.after'].includes(name)) {
                this._collect();
                this.render();
            } else if (name === 'chain.name') {
                const label = root.querySelector(`[data-action="tile-tab"][data-value="${chain.id}"] span`);
                if (label) label.textContent = tabLabel({ ...chain, name: event.target.value }, this.draft.chains.map((entry) => entry === chain ? { ...chain, name: event.target.value } : entry));
            }
        });
    }

    /** The controls of the open tab. Only those its trigger and roll use are shown; the rest keep their values. */
    _fillChain(chain, slot, fill) {
        const model = read('chain', CHAIN_KEYS, chain);
        const distance = POINTER_TRIGGERS.includes(chain.trigger) ? ['reach'] : chain.trigger === 'moveNear' ? ['proximity'] : [];
        fill(slot('when'), model, ['name', 'trigger', 'who', ...distance], 'chain.');
        fill(slot('check'), model, ['roll', ...(chain.roll === 'dice' ? ['dice'] : []), ...(chain.roll !== 'none' ? ['dc'] : [])], 'chain.');
        fill(slot('after'), model, ['after', ...(chain.roll !== 'none' && chain.after !== 'again' ? ['failUses'] : [])], 'chain.');

        for (const behavior of chain.behaviors) {
            const settings = TileInteractionsRegistry.settings(behavior.type, behavior.settings);
            if (!settings) continue;
            const target = this.element.querySelector(`[data-slot="behavior"][data-id="${behavior.id}"]`);
            target?.append(whenField().toFormGroup({ localize: true }, { name: `when.${behavior.id}`, value: behavior.when }));
            fill(target, settings, Object.keys(settings.schema.fields), `behaviors.${behavior.id}.`);
        }
    }

    /** Take what is typed into the draft, so changing tab or behaviours does not lose it. */
    _collect() {
        const form = this.element?.querySelector('form');
        if (!form) return;
        const Extended = foundry.applications.ux.FormDataExtended;
        const data = foundry.utils.expandObject(new Extended(form).object);
        const chain = this.chain;
        Object.assign(this.draft, read('tile', TILE_KEYS, { ...this.draft, ...data.main }).toObject());
        if (!chain) return;
        Object.assign(chain, read('chain', CHAIN_KEYS, { ...chain, ...data.chain }).toObject());
        for (const behavior of chain.behaviors) {
            behavior.when = data.when?.[behavior.id] ?? behavior.when;
            const typed = data.behaviors?.[behavior.id];
            const settings = typed ? TileInteractionsRegistry.settings(behavior.type, typed) : null;
            if (settings) behavior.settings = settings.toObject();
        }
    }

    /** Make a change to the draft, keeping what is typed. */
    _change(change) {
        this._collect();
        change();
        return this.render();
    }

    _select(id) {
        return this._change(() => { this.activeId = id; });
    }

    /** A new tab is made only once its trigger is chosen. */
    _chooseTrigger(event) {
        UIContextMenu.show({
            id: 'blacksmith-tile-interaction-trigger-menu',
            x: event.clientX,
            y: event.clientY,
            zones: Object.entries(TILE_TRIGGERS).map(([trigger, name]) => ({
                name, icon: TRIGGER_ICONS[trigger], callback: () => this._addChain(trigger)
            }))
        });
    }

    _addChain(trigger) {
        return this._change(() => {
            const chain = newChain(trigger);
            this.draft.chains.push(chain);
            this.activeId = chain.id;
        });
    }

    /** Asked first, always: it takes the trigger's behaviors with it. */
    async _deleteChain() {
        this._collect();
        const chain = this.chain;
        if (!chain) return;
        const count = chain.behaviors.length;
        const confirmed = await DialogAPI.confirm({
            title: 'Delete trigger',
            content: `<p>Delete <strong>${foundry.utils.escapeHTML(tabLabel(chain, this.draft.chains))}</strong>${count ? ` and its ${count === 1 ? 'behavior' : `${count} behaviors`}` : ''}?</p>`,
            confirmLabel: 'Delete',
            confirmIcon: 'fa-solid fa-trash',
            destructive: true
        });
        if (!confirmed) return;
        return this._change(() => {
            const index = this.draft.chains.indexOf(chain);
            if (index < 0) return;
            this.draft.chains.splice(index, 1);
            this.activeId = this.draft.chains[Math.max(0, index - 1)]?.id ?? null;
        });
    }

    _add() {
        const type = this.element?.querySelector('[name="addType"]')?.value;
        if (!type) return;
        return this._change(() => this.chain.behaviors.push({ id: foundry.utils.randomID(), type, when: 'success', settings: {}, state: {} }));
    }

    _move(id, by) {
        return this._change(() => {
            const list = this.chain.behaviors;
            const from = list.findIndex((behavior) => behavior.id === id);
            const to = from + by;
            if (from >= 0 && to >= 0 && to < list.length) [list[from], list[to]] = [list[to], list[from]];
        });
    }

    _remove(id) {
        return this._change(() => {
            this.chain.behaviors = this.chain.behaviors.filter((behavior) => behavior.id !== id);
        });
    }

    async _reset() {
        this._collect();
        await resetTileInteraction(this.tile);
        this.draft.used = false;
        this.draft.disabled = false;
        for (const chain of this.draft.chains) {
            chain.used = false;
            for (const behavior of chain.behaviors) behavior.state = {};
        }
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
        for (const chain of this.draft.chains) {
            const saved = current?.chains.find((entry) => entry.id === chain.id);
            chain.used = !!saved?.used;
            for (const behavior of chain.behaviors) {
                behavior.state = saved?.behaviors.find((entry) => entry.id === behavior.id)?.state ?? {};
            }
        }
        await TileInteractionsAPI.set(this.tile, this.draft);
        say(this.draft.chains.some((chain) => chain.behaviors.length) ? 'Saved.' : 'Removed: it has no behaviors.');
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
