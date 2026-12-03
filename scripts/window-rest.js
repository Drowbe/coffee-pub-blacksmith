// ==================================================================
// ===== WINDOW-REST – the GM's rest window =========================
// ==================================================================
//
// Where a rest starts. The GM chooses the kind of rest, who is taking it, and
// whether food and water are tracked for this one; pressing the button posts one
// pre-rest card per character and this window is done.
//
// IT STARTS A REST AND NOTHING ELSE. No rules run here: the card's Rest button calls
// `actor.longRest()` and dnd5e does every calculation, exactly as it does when a
// player rests from their own sheet. This window replaces the system's rest *dialog*,
// which is a question, not a mechanic.
//
// WHY IT EXISTS RATHER THAN THE SYSTEM'S. dnd5e's party rest posts a request card and
// offers no way to say "and track rations tonight", because rations are not its
// concern. Ours is the one place a GM sets up a night, so it is also the only place
// those choices can be made per rest rather than per world.
//
// A TOOL WINDOW, NOT AN EDITOR. `BlacksmithToolWindowBaseV2` is the compact
// presentation -- Foundry's native title bar, no five-zone header, and the complete
// shared shell supplied by the base: parchment, border, footer, field theming, across
// three themes. This is a palette a GM opens, answers and closes; the standard base is
// for editors and forms that earn a header of their own.
//
// SO THE BODY IS ALL THIS FILE OWNS. It returns `bodyContent` and the two footer
// zones and nothing else -- no header, no title, no frame. Anything here that painted
// its own surface would be a second frame inside the first, and `styles/window-rest.css`
// exists only for the roster row and a light grouping, written against the shell's own
// custom properties so all three themes stay right.
//
// In particular it does NOT use `.blacksmith-window-section`: that belongs to the
// five-zone window and paints a dark panel, which is a black box on the light
// parchment theme.

import { MODULE } from './const.js';
import { postConsoleAndNotification, getSettingSafely } from './api-core.js';
import { BlacksmithToolWindowBaseV2 } from './window-tool-base.js';
import { registerWindow } from './api-windows.js';
import { postBeforeCard } from './cards-rest.js';
import { PartyAPI } from './api-party.js';
import { scanProvisions, saveProvisions } from './utility-rest-provisions.js';
import { ToastAPI } from './api-toast.js';

const APP_ID = 'blacksmith-rest-window';

/**
 * Tell this client something. Blacksmith's toast, never Foundry's notification bar:
 * the suite speaks to players through its own surface.
 */
function notify(subtitle, { icon = 'fa-solid fa-triangle-exclamation' } = {}) {
    ToastAPI.show({ title: 'Rest', subtitle, icon, duration: 6, moduleId: 'blacksmith-core', stackKey: 'blacksmith-rest' });
}

export class RestWindow extends BlacksmithToolWindowBaseV2 {

    static DEFAULT_OPTIONS = foundry.utils.mergeObject(
        {},
        {
            id: APP_ID,
            classes: ['blacksmith-window-tool', 'blacksmith-rest-tool-window'],
            // A little wider than the 360 default: the roster rows carry a portrait, a
            // name and a hit point reading, and the readings should not wrap.
            position: { width: 380, height: 'auto' },
            // RESIZABLE, against the tool base's default. Most tool windows are fixed
            // palettes, but this one's height is set by the party: a six-character
            // roster and a twenty-character roster are different windows, and the
            // sections below the roster get pushed out of sight on a large one.
            window: { title: 'Rest', icon: 'fa-solid fa-campground', resizable: true },
            // Merged over the base's own constraints rather than replacing them, so
            // its width and viewport caps still apply. Only a floor is added: a
            // resizable window can otherwise be dragged down to a sliver with the
            // Begin Rest button off the bottom, and there is no way back but reopening.
            windowSizeConstraints: { minHeight: 260 }
        }
    );

    // PARTS and ROOT_CLASS are inherited. The tool base already points at
    // `window-tool-template.hbs` and owns the frame, so restating either here would be
    // this window disagreeing with its own shell.

    /** The single instance, so reopening does not stack windows. */
    static _ref = null;

    /**
     * Which rest the GM has chosen.
     *
     * Held on the instance rather than read from the DOM, so `getData` can render the
     * right button active on a re-render without the markup being the only record of
     * it. Changing it does NOT re-render -- see `_setRestType`.
     */
    _restType = 'long';

    /**
     * Which tab is showing: the rest itself, or the provisions list it eats from.
     *
     * Kept apart from `_restType` so a GM who looks at Provisions and comes back finds the
     * rest they had chosen, not a default.
     */
    _tab = 'rest';

    /**
     * The last provisions scan, so a re-render while the tab is open can redraw it. Replaced
     * on every visit to the tab; see `_setTab`.
     */
    _provisionScan = null;

    // Handlers receive the instance as their third argument, so they never resolve a
    // shared static reference. See window-base.js.
    static ACTION_HANDLERS = {
        'rest-begin': (_event, _target, win) => win?._begin(),
        'rest-cancel': (_event, _target, win) => win?.close(),
        'rest-type': (_event, target, win) => win?._setRestType(target?.dataset?.restType),
        'rest-tab': (_event, target, win) => win?._setTab(target?.dataset?.tab),
        'rest-provision-scan': (_event, _target, win) => win?._scanProvisions(),
        'rest-provision-save': (_event, _target, win) => win?._saveProvisions(),
        'rest-provision-kind': (_event, target, win) => win?._toggleProvisionKind(target),
        'rest-provision-auto': (_event, target, win) => win?._toggleProvisionAuto(target),
        'rest-provision-open': (_event, target, win) => win?._openProvisionItem(target),
        'rest-select-all': (_event, _target, win) => win?._setAllSelected(true),
        'rest-select-none': (_event, _target, win) => win?._setAllSelected(false)
    };

    /**
     * Who could be resting.
     *
     * The primary party when there is one, because that is the roster a GM has already
     * curated and the one dnd5e's own party rest uses. Falling back to every
     * player-owned character means a world that has not set a primary party still gets
     * a usable window rather than an empty one.
     *
     * @returns {Array<Actor>}
     */
    static getCandidates() {
        // `system.creatures` IS THE PARTY'S OWN ANSWER (`dnd5e.mjs:72635`): every member
        // that is a creature, which is precisely who dnd5e offers on its own party rest
        // (`dnd5e.mjs:2232`).
        //
        // Filtering on `type === 'character'` instead -- which is what this did -- drops
        // the NPC members. A familiar, a companion or a hired hand travelling with the
        // party rests with the party, and they were silently missing from the roster
        // while appearing in the system's own dialog.
        //
        // It also answers the other half: a GROUP is not a creature, so the party actor
        // never lists itself. dnd5e refuses to rest one, and offering it would be a row
        // that does nothing.
        // `api.party.resting()` owns both halves of that: the party's creatures, and the
        // player-owned fallback for a world with no primary party. It is shared because the
        // OTHER answer -- who can act on their own behalf -- differs, and two modules deriving
        // that difference separately is how they end up disagreeing about familiars.
        const roster = PartyAPI.resting();

        // A SELECTED TOKEN IS AN INSTRUCTION. A GM who has picked tokens out on the
        // canvas has already said who this rest is for, so anything they selected joins
        // the roster even when the party list does not know about it -- an NPC ally
        // resting with the group is exactly the case the primary party misses.
        //
        // Only creatures, the same test the party applies: a vehicle is refused by
        // `initiateRest` outright and a group cannot rest at all, so offering either
        // would be a control that does nothing.
        const seen = new Set(roster.map((a) => a.uuid));
        for (const actor of this.getSelectedActors()) {
            if (seen.has(actor.uuid)) continue;
            seen.add(actor.uuid);
            roster.push(actor);
        }

        return roster;
    }

    /**
     * The actors behind the currently selected tokens, minus the ones that cannot rest.
     *
     * `system.isCreature` is the same test the party uses, and it is the one that
     * covers every case at once: vehicles are refused by `initiateRest`, and a group
     * cannot rest at all. Testing `!isVehicle` -- which is what this did -- let a
     * selected party token into the roster as a row that would do nothing.
     *
     * @returns {Array<Actor>}
     */
    static getSelectedActors() {
        const actors = [];
        const seen = new Set();

        for (const token of canvas?.tokens?.controlled ?? []) {
            const actor = token?.actor;
            if (!actor?.system?.isCreature || seen.has(actor.uuid)) continue;
            seen.add(actor.uuid);
            actors.push(actor);
        }

        return actors;
    }

    async getData() {
        const esc = foundry.utils.escapeHTML;
        const candidates = RestWindow.getCandidates();
        const isLong = this._restType !== 'short';

        // Defaults come from the world settings, so the window opens saying what the
        // table has already decided and the GM only touches what is different tonight.
        // WHAT THIS GM LAST CHOSE WINS OVER THE TABLE'S DEFAULT. The world settings are
        // where a table states its rules; this window is where a GM departs from them
        // for a night, and having to make the same departure every time is the thing
        // worth removing. A GM who has never touched it still gets the table's answer.
        const remembered = getSettingSafely(MODULE.ID, 'restWindowOptions', {}) ?? {};
        const recall = (key, fallback) => (typeof remembered[key] === 'boolean' ? remembered[key] : fallback);

        const trackFood = recall('trackFood', getSettingSafely(MODULE.ID, 'restTrackFood', false));
        const trackWater = recall('trackWater', getSettingSafely(MODULE.ID, 'restTrackWater', false));
        // Both default ON, because the interesting thing to turn off is a rule the
        // table normally plays with.
        const forage = recall('forage', getSettingSafely(MODULE.ID, 'restForageEnabled', true));
        const exhaustion = recall('exhaustion', getSettingSafely(MODULE.ID, 'restExhaustionEnabled', true));

        // NEW DAY DEFAULTS TO WHAT THE SYSTEM DOES, read from its own configuration
        // rather than assumed. `restTypes.long.newDay` is true (`dnd5e.mjs:46457`) and
        // `initiateRest` defaults to it (`dnd5e.mjs:38152`), so an unticked box here
        // was not a neutral default -- it sent `newDay: false` and OVERRODE the
        // system, silently skipping every daily, dawn and dusk item use
        // (`dnd5e.mjs:38542`) on an ordinary night.
        // Every one of these is read from the system's own long-rest configuration
        // rather than assumed, for the reason given above: this window sends its config
        // explicitly, so a box left unticked by our own default silently OVERRIDES what
        // dnd5e would have done.
        //
        // All three are long-rest only -- `restTypes.short` declares none of them
        // (`dnd5e.mjs:46434`) -- which is why `_onRender` hides them for a short rest
        // rather than sending values dnd5e would ignore.
        const restConfig = CONFIG.DND5E?.restTypes?.long ?? {};
        // New Day follows whichever rest is currently chosen, since both offer it and
        // the two default differently. NOT remembered: it is reset by switching rest
        // type anyway, so a remembered value would be overwritten the moment the GM
        // touched the toggle and would only ever confuse.
        const newDay = CONFIG.DND5E?.restTypes?.[this._restType]?.newDay === true;
        const recoverTemp = recall('recoverTemp', restConfig.recoverTemp === true);
        const recoverTempMax = recall('recoverTempMax', restConfig.recoverTempMax === true);

        // AUTO SPEND IS THE SHORT REST'S OPTION, and the system leaves it off
        // (`restTypes.short` declares no `autoHD`, so `initiateRest` defaults it to
        // false at `dnd5e.mjs:38154`). Off is also the interesting default here: it is
        // what hands the choice to the player, one die at a time, on their own card.
        const autoHD = CONFIG.DND5E?.restTypes?.short?.autoHD === true;

        // WHAT THE GM SELECTED WINS. With tokens picked out on the canvas, only those
        // start ticked; with none, everybody does. Selecting nobody is not a request to
        // rest nobody -- it is the ordinary case of not having touched the canvas.
        const selected = new Set(RestWindow.getSelectedActors().map((a) => a.uuid));
        const preselect = (uuid) => (selected.size === 0) || selected.has(uuid);

        const roster = candidates.length
            ? candidates.map((actor) => {
                const hp = actor.system?.attributes?.hp ?? {};
                const value = Number(hp.value ?? 0);
                const max = Number(hp.max ?? 0);
                const hurt = max > 0 && value < max;

                return `
                    <label class="blacksmith-rest-member">
                        <input type="checkbox" name="rest-member" value="${esc(actor.uuid)}" ${preselect(actor.uuid) ? 'checked' : ''}>
                        <img src="${esc(actor.img ?? 'icons/svg/mystery-man.svg')}" alt="">
                        <span class="blacksmith-rest-member-name">${esc(actor.name)}</span>
                        <span class="blacksmith-rest-member-hp${hurt ? ' is-hurt' : ''}">${max > 0 ? `${value} / ${max}` : ''}</span>
                    </label>`;
            }).join('')
            : '<div class="blacksmith-tool-empty">No player characters were found to rest.</div>';

        // ORDER: what kind of rest, who is taking it, then the options that modify it.
        // The two decisions come first because everything below them is conditional on
        // the first and applies to the second.
        //
        // Hit Points and Hit Dice sit last as a PAIR. They are mutually exclusive --
        // one is long-rest only, the other short-rest only -- so they occupy the same
        // slot and the reader never sees both. Keeping them adjacent is what makes that
        // read as one changing section rather than two appearing and disappearing.
        const bodyContent = `
            <div class="blacksmith-rest-form">
                <div class="blacksmith-tool-section">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-campground"></i>
                        <span>Rest</span>
                    </div>
                    <div class="blacksmith-tool-segmented is-fill" role="radiogroup" aria-label="Kind of rest">
                        <label class="blacksmith-tool-segment">
                            <input type="radio" name="blacksmith-rest-type" value="long"
                                data-action="rest-type" data-rest-type="long"${isLong ? ' checked' : ''}>
                            <i class="fa-solid fa-campground"></i><span>Long Rest</span>
                        </label>
                        <label class="blacksmith-tool-segment">
                            <input type="radio" name="blacksmith-rest-type" value="short"
                                data-action="rest-type" data-rest-type="short"${isLong ? '' : ' checked'}>
                            <i class="fa-solid fa-utensils"></i><span>Short Rest</span>
                        </label>
                        <label class="blacksmith-tool-segment">
                            <input type="radio" name="blacksmith-rest-type" value="provisions"
                                data-action="rest-tab" data-tab="provisions">
                            <i class="fa-solid fa-basket-shopping"></i><span>Provisions</span>
                        </label>
                    </div>
                </div>

                <div class="blacksmith-tool-section" data-rest-tab="rest">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-users"></i>
                        <span>Who is resting</span>
                        <span class="blacksmith-tool-section-actions">
                            <button type="button" class="blacksmith-tool-btn" data-action="rest-select-all"
                                data-tooltip="Select everyone">All</button>
                            <button type="button" class="blacksmith-tool-btn" data-action="rest-select-none"
                                data-tooltip="Select nobody">None</button>
                        </span>
                    </div>
                    ${roster}
                </div>

                <div class="blacksmith-tool-section blacksmith-rest-new-day" data-rest-tab="rest">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-clock"></i>
                        <span>Time Automation</span>
                    </div>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-new-day" ${newDay ? 'checked' : ''}>
                        <i class="fa-solid fa-sun"></i>
                        <span>Begin a new day</span>
                    </label>
                </div>

                <div class="blacksmith-tool-section blacksmith-rest-provisions" data-rest-tab="rest">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-drumstick-bite"></i>
                        <span>Provisions</span>
                    </div>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-track-food" ${trackFood ? 'checked' : ''}>
                        <i class="fa-solid fa-drumstick-bite"></i>
                        <span>Track food</span>
                    </label>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-track-water" ${trackWater ? 'checked' : ''}>
                        <i class="fa-solid fa-droplet"></i>
                        <span>Track water</span>
                    </label>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-forage" ${forage ? 'checked' : ''}>
                        <i class="fa-solid fa-wheat-awn"></i>
                        <span>Allow foraging</span>
                    </label>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-exhaustion" ${exhaustion ? 'checked' : ''}>
                        <i class="fa-solid fa-face-tired"></i>
                        <span>Going without causes exhaustion</span>
                    </label>
                    <div class="blacksmith-tool-hint">Applies to this rest only. Without foraging there is no check
                        at all -- the card just shows what each character could not consume.</div>
                </div>

                <div class="blacksmith-tool-section blacksmith-rest-hitpoints" data-rest-tab="rest">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-heart"></i>
                        <span>Hit Points</span>
                    </div>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-recover-temp" ${recoverTemp ? 'checked' : ''}>
                        <i class="fa-solid fa-shield-halved"></i>
                        <span>Remove Temp HP</span>
                    </label>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-recover-temp-max" ${recoverTempMax ? 'checked' : ''}>
                        <i class="fa-solid fa-heart-circle-plus"></i>
                        <span>Recover Max HP</span>
                    </label>
                    <div class="blacksmith-tool-hint">Remove any adjustments to a character's maximum Hit Points.</div>
                </div>

                <div class="blacksmith-tool-section blacksmith-rest-shortrest" data-rest-tab="rest">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-heart-pulse"></i>
                        <span>Hit Dice</span>
                    </div>
                    <label class="blacksmith-rest-option">
                        <input type="checkbox" name="rest-auto-hd" ${autoHD ? 'checked' : ''}>
                        <i class="fa-solid fa-dice-d6"></i>
                        <span>Auto Spend HD</span>
                    </label>
                    <div class="blacksmith-tool-hint">Automatically spend hit dice until they run out or health is
                        full. Leave it off and each character chooses their own dice, one at a time, from their card.</div>
                </div>

                <!-- The Provisions tab. Last in the markup because it never shows beside the
                     sections above: the tab hides them all. -->
                <div class="blacksmith-tool-section blacksmith-rest-provision-list" data-rest-tab="provisions">
                    <div class="blacksmith-tool-section-title">
                        <i class="fa-solid fa-basket-shopping"></i>
                        <span>Food and Water</span>
                        <span class="blacksmith-tool-section-actions">
                            <button type="button" class="blacksmith-tool-btn" data-action="rest-provision-scan"
                                data-tooltip="Search every party member's inventory again"><i class="fa-solid fa-magnifying-glass"></i> Scan Inventories</button>
                        </span>
                    </div>
                    <div class="blacksmith-tool-hint">What counts as food or water on a long rest, and anything in the
                        party's packs that looks like it should. Uncheck what should not count. On each row: the feather opens the item, the bolt or hand says whether it is used automatically or only when the player chooses it, and the last icon says whether it counts as food or water.</div>
                    <div class="blacksmith-rest-provision-results"></div>
                </div>
            </div>`;

        // THREE ZONES, NOT FIVE. The tool shell renders Foundry's native title bar, so
        // there is no header zone to fill and no window title to restate -- that is
        // `window.title` in the options. `showToolFooter` is computed by the base from
        // the footer content being present, so it is not passed either.
        return {
            appId: APP_ID,
            bodyContent,
            toolFooterLeft: '<button type="button" class="blacksmith-window-btn-secondary" data-action="rest-cancel"><i class="fa-solid fa-xmark"></i> Cancel</button>',
            // `blacksmith-window-btn-primary` is the module's SHARED button vocabulary,
            // not the standard window's frame -- dialogs use it too, and it is defined
            // globally with its token on `:root`, so it carries into a tool window
            // intact. window-tool.css leaves buttons alone by design, precisely so a
            // consumer can say which of theirs is the one to press.
            // Both tabs' buttons are always present and `_syncRestType` shows one: switching
            // tabs does not re-render, so the footer cannot be rebuilt for it.
            toolFooterRight: '<button type="button" class="blacksmith-window-btn-primary blacksmith-rest-begin" data-action="rest-begin"><i class="fa-solid fa-campground"></i> Begin Rest</button>'
                + '<button type="button" class="blacksmith-window-btn-primary blacksmith-rest-provision-save is-hidden" data-action="rest-provision-save" disabled><i class="fa-solid fa-floppy-disk"></i> Save Provisions</button>'
        };
    }

    async _onRender(context, options) {
        await super._onRender?.(context, options);

        const root = this._getRoot();
        if (!root) return;

        // A SHORT REST HAS NO NEW DAY, NO HIT POINT OPTIONS AND NO RATIONS, so those
        // controls must not sit there looking live -- `restTypes.short` declares none
        // of them. Leaving them visible-but-ignored is the kind of small lie that
        // makes a GM distrust the rest of the form: they tick a box, watch nothing
        // happen, and are right to wonder what else does nothing.
        this._syncRestType();
        // Reopened on the Provisions tab: scan again, as a visit to the tab does. A
        // re-render while open redraws the scan the GM is working on.
        if (options?.isFirstRender && (this._tab === 'provisions')) this._scanProvisions({ showFound: false });
        else if (this._provisionScan) this._renderProvisions(this._provisionScan);
    }

    /**
     * Show the sections that belong to the chosen rest, and mark the active toggle.
     *
     * Reads `this._restType` rather than the DOM, so the instance stays the single
     * record of the choice and the markup is only its presentation.
     */
    _syncRestType() {
        const root = this._getRoot();
        if (!root) return;

        const isLong = this._restType !== 'short';
        const onProvisions = this._tab === 'provisions';

        // THE TAB FIRST: on Provisions nothing about the rest shows. The rest-type rules
        // below only decide which of the rest's own sections show once it is back, and use
        // a different class so the two never undo each other.
        for (const section of root.querySelectorAll('[data-rest-tab]')) {
            section.classList.toggle('is-tab-hidden', section.dataset.restTab !== this._tab);
        }
        root.querySelector('.blacksmith-rest-begin')?.classList.toggle('is-hidden', onProvisions);
        root.querySelector('.blacksmith-rest-provision-save')?.classList.toggle('is-hidden', !onProvisions);

        // A SHORT REST HAS NO NEW DAY DEFAULT, NO HIT POINT OPTIONS AND NO RATIONS, so
        // those controls must not sit there looking live -- `restTypes.short` declares
        // none of them. Leaving them visible-but-ignored is the kind of small lie that
        // makes a GM distrust the rest of the form: they tick a box, watch nothing
        // happen, and are right to wonder what else does nothing.
        const LONG_REST_ONLY = ['.blacksmith-rest-provisions', '.blacksmith-rest-hitpoints'];
        // And the reverse: hit dice are the SHORT rest's business. A long rest restores
        // hit points outright, so spending dice on one burns a resource for nothing.
        const SHORT_REST_ONLY = ['.blacksmith-rest-shortrest'];

        for (const selector of LONG_REST_ONLY) {
            root.querySelector(selector)?.classList.toggle('is-hidden', !isLong);
        }
        for (const selector of SHORT_REST_ONLY) {
            root.querySelector(selector)?.classList.toggle('is-hidden', isLong);
        }

        this._syncToggle();
        // AGAIN, AFTER THE CLICK HAS FINISHED. The window's action delegation calls
        // `preventDefault()` on every click it handles, and on a radio that is a
        // cancelled activation: once the event is done, the browser puts the PREVIOUSLY
        // checked radio back, undoing what was just set here. The sections switched but
        // the toggle still showed the old choice. A timeout runs after that restore.
        setTimeout(() => this._syncToggle(), 0);
    }

    /** Check the toggle's segment for the current tab and rest type. */
    _syncToggle() {
        const root = this._getRoot();
        if (!root) return;
        const onProvisions = this._tab === 'provisions';
        for (const radio of root.querySelectorAll('[data-action="rest-type"]')) {
            radio.checked = !onProvisions && radio.dataset.restType === this._restType;
        }
        const provisions = root.querySelector('[data-action="rest-tab"][data-tab="provisions"]');
        if (provisions) provisions.checked = onProvisions;
    }

    /**
     * Remember what this GM chose, so the window opens where they left it.
     *
     * Best-effort: a preference that failed to save is worth a line in the console and
     * nothing more. The rest it belongs to is already posting.
     */
    async _remember(options) {
        try {
            await game.settings.set(MODULE.ID, 'restWindowOptions', options);
        } catch (error) {
            postConsoleAndNotification(MODULE.NAME, "Rest: Could not remember the window's options", error, true, false);
        }
    }

    /**
     * Choose a kind of rest.
     *
     * DELIBERATELY NOT A RE-RENDER. Rebuilding the body would rebuild the roster, and
     * the roster's ticks are the GM's own work -- both the token preselection and any
     * hand edits since. Switching Long to Short to compare would silently undo them.
     * Only what actually depends on the rest type is touched.
     *
     * New Day follows the new type's default, because dnd5e sets it for a long rest
     * and not for a short one and the box should say what the system would do. A GM
     * who then ticks it keeps that tick until they switch type again.
     */
    _setRestType(restType) {
        const next = restType === 'short' ? 'short' : 'long';
        // Pressing a rest type also leaves Provisions, even for the rest already chosen.
        const leavingProvisions = this._tab !== 'rest';
        this._tab = 'rest';
        if (next === this._restType) {
            if (leavingProvisions) this._syncRestType();
            return;
        }

        this._restType = next;

        const newDayBox = this._getRoot()?.querySelector('[name="rest-new-day"]');
        if (newDayBox) newDayBox.checked = CONFIG.DND5E?.restTypes?.[next]?.newDay === true;

        this._syncRestType();
    }

    /** Show the Provisions tab. Like `_setRestType`, not a re-render: the roster's ticks are kept. */
    _setTab(tab) {
        this._tab = tab === 'provisions' ? 'provisions' : 'rest';
        this._syncRestType();
        // THE CURRENT LIST IS THE TAB'S CONTENT, so it is there when the tab opens. What is
        // NEW waits for Scan Inventories. Fresh on every visit: unsaved ticks and an unsaved
        // scan are discarded. The window is a singleton that outlives being closed, so a
        // kept scan would come back days later showing what the GM decided not to save.
        if (this._tab === 'provisions') this._scanProvisions({ showFound: false });
    }

    // ==============================================================
    // ===== THE PROVISIONS TAB =====================================
    // ==============================================================

    /** Whether the drawn scan shows New and Ignored, or only Current. */
    _showFound = false;

    /**
     * Read the lists and the party's packs. Opening the tab reads them too, for Current's
     * counts, but shows New and Ignored only when the GM asked: `showFound`.
     */
    _scanProvisions({ showFound = true } = {}) {
        this._showFound = showFound;
        this._provisionScan = scanProvisions();
        this._renderProvisions(this._provisionScan);
    }

    /**
     * Draw a scan as up to three groups: what is on the lists now, what is new, and what
     * the GM refused before. Drawn into its own container rather than by re-rendering, for
     * the same reason the tabs are: a re-render rebuilds the roster and loses its ticks.
     *
     * Current and New start ticked, Ignored starts unticked: the window's suggestion, which
     * the GM corrects. A name with a comma in it cannot go on a comma-separated list, so its
     * row says so and cannot be ticked.
     */
    _renderProvisions(scan) {
        const root = this._getRoot();
        const container = root?.querySelector('.blacksmith-rest-provision-results');
        if (!container) return;
        const esc = foundry.utils.escapeHTML;
        const kindTip = (water) => (water ? 'Counts as water. Click to count it as food.' : 'Counts as food. Click to count it as water.');
        const autoTip = RestWindow._autoTip;

        const row = (entry, checked) => {
            const total = entry.carriers.reduce((sum, c) => sum + c.count, 0);
            const carried = entry.carriers.length
                ? entry.carriers.map((c) => `${c.name}: ${c.count}`).join(', ')
                : 'Nobody in the party carries this';
            const isWater = entry.kind === 'water';
            // A row only dnd5e's Food type matched is offered, not ticked: content applies that
            // type to whole herb compendiums.
            const tick = checked && entry.listable && entry.suggested !== false;
            const tip = !entry.listable
                ? 'This name has a comma in it, which the Food Items and Water Items lists cannot hold. Rename the item to use it.'
                : (checked && !tick ? 'Marked as food on the item, but nothing in its name says so. Tick it to count it.' : '');
            const nameTip = tip ? ` data-tooltip="${esc(tip)}"` : '';
            const open = entry.itemUuid
                ? `<button type="button" class="blacksmith-tool-btn is-icon" data-action="rest-provision-open" data-uuid="${esc(entry.itemUuid)}" data-tooltip="Open the item">
                        <i class="fa-solid fa-feather"></i>
                    </button>`
                : `<button type="button" class="blacksmith-tool-btn is-icon" disabled data-tooltip="Nobody in the party carries this, so there is no item to open">
                        <i class="fa-solid fa-feather"></i>
                    </button>`;
            return `
                <div class="blacksmith-rest-provision" data-key="${esc(entry.key)}" data-name="${esc(entry.name)}" data-kind="${isWater ? 'water' : 'food'}" data-auto="${entry.auto ? 'true' : 'false'}">
                    <label class="blacksmith-rest-member"${nameTip}>
                        <input type="checkbox" name="rest-provision"${tick ? ' checked' : ''}${entry.listable ? '' : ' disabled'}>
                        <img src="${esc(entry.img ?? 'icons/svg/item-bag.svg')}" alt="">
                        <span class="blacksmith-rest-member-name">${esc(entry.name)}</span>
                        <span class="blacksmith-rest-member-hp" data-tooltip="${esc(carried)}">${entry.carriers.length ? total : '&ndash;'}</span>
                    </label>
                    ${open}
                    <button type="button" class="blacksmith-tool-btn is-icon" data-action="rest-provision-auto" data-tooltip="${esc(autoTip(entry.auto))}">
                        <i class="fa-solid ${entry.auto ? 'fa-bolt' : 'fa-hand'}"></i>
                    </button>
                    <button type="button" class="blacksmith-tool-btn is-icon" data-action="rest-provision-kind" data-tooltip="${esc(kindTip(isWater))}">
                        <i class="fa-solid ${isWater ? 'fa-droplet' : 'fa-drumstick-bite'}"></i>
                    </button>
                </div>`;
        };
        const group = (title, entries, checked, empty) => `
            <div class="blacksmith-rest-provision-group">
                <div class="blacksmith-rest-provision-group-title"><span>${title}</span><span class="blacksmith-badge">${entries.length}</span></div>
                ${entries.length ? entries.map((entry) => row(entry, checked)).join('') : `<div class="blacksmith-tool-hint">${empty}</div>`}
            </div>`;

        const inventories = `${scan.scanned} ${scan.scanned === 1 ? 'inventory' : 'inventories'}`;
        container.innerHTML = [
            group('Current', scan.current, true, 'Nothing counts as food or water yet.'),
            this._showFound
                ? group('New', scan.found, true, `Nothing new in ${inventories}.`)
                : '<div class="blacksmith-tool-hint">Scan Inventories to look for food and drink in the party\'s packs that is not on the list yet.</div>',
            (this._showFound && scan.ignored.length) ? group('Ignored', scan.ignored, false, '') : ''
        ].join('');

        const save = root.querySelector('.blacksmith-rest-provision-save');
        if (save) save.disabled = false;
    }

    /** Flip a row between food and water. Nothing is saved until Save Provisions. */
    _toggleProvisionKind(button) {
        const row = button?.closest('.blacksmith-rest-provision');
        if (!row) return;
        const water = row.dataset.kind !== 'water';
        row.dataset.kind = water ? 'water' : 'food';
        const icon = button.querySelector('i');
        icon?.classList.toggle('fa-droplet', water);
        icon?.classList.toggle('fa-drumstick-bite', !water);
        button.dataset.tooltip = water ? 'Counts as water. Click to count it as food.' : 'Counts as food. Click to count it as water.';
    }

    static _autoTip(auto) {
        return auto
            ? 'Automatic: used without asking the player. Click to ask first.'
            : 'Ask first: the player chooses whether to use it or forage. Click to make it automatic.';
    }

    /** Flip a row between automatic and ask-first. Nothing is saved until Save Provisions. */
    _toggleProvisionAuto(button) {
        const row = button?.closest('.blacksmith-rest-provision');
        if (!row) return;
        const auto = row.dataset.auto !== 'true';
        row.dataset.auto = auto ? 'true' : 'false';
        const icon = button.querySelector('i');
        icon?.classList.toggle('fa-bolt', auto);
        icon?.classList.toggle('fa-hand', !auto);
        button.dataset.tooltip = RestWindow._autoTip(auto);
    }

    /** Open a carried copy of a provision, so the GM can read it before deciding. */
    async _openProvisionItem(button) {
        const uuid = button?.dataset?.uuid;
        const item = uuid ? await fromUuid(uuid).catch(() => null) : null;
        if (!item?.sheet) {
            notify('That item could not be found. Scan Inventories to look again.');
            return;
        }
        item.sheet.render(true);
    }

    /** Write every row's verdict to the lists, then scan again so the groups say what is now true. */
    async _saveProvisions() {
        const root = this._getRoot();
        const decisions = [...(root?.querySelectorAll('.blacksmith-rest-provision') ?? [])]
            .map((row) => ({ row, box: row.querySelector('input[name="rest-provision"]') }))
            .filter(({ box }) => box && !box.disabled)
            .map(({ row, box }) => ({
                key: row.dataset.key,
                name: row.dataset.name,
                kind: row.dataset.kind === 'water' ? 'water' : 'food',
                keep: box.checked,
                auto: row.dataset.auto === 'true'
            }));
        if (!decisions.length) return;

        const saved = await saveProvisions(decisions);
        if (!saved) return;
        notify(`Provisions saved: ${saved.food.length} food, ${saved.water.length} water.`, { icon: 'fa-solid fa-circle-info' });
        this._scanProvisions();
    }

    _setAllSelected(selected) {
        const root = this._getRoot();
        for (const box of root?.querySelectorAll('input[name="rest-member"]') ?? []) {
            box.checked = selected;
        }
    }

    /**
     * Post one pre-rest card per selected character.
     *
     * PROVISIONS ARE ONLY MEANINGFUL FOR A LONG REST -- a short rest is an hour by the
     * tea, not a day's rations -- so the choices are recorded as `false` on a short
     * rest rather than carried and ignored. The card would otherwise say it was
     * tracking food for a rest that never consumes any.
     */
    async _begin() {
        const root = this._getRoot();
        if (!root) return;

        const uuids = [...root.querySelectorAll('input[name="rest-member"]:checked')].map((box) => box.value);
        if (!uuids.length) {
            notify('Nobody is selected to rest.');
            return;
        }

        const restType = this._restType === 'short' ? 'short' : 'long';
        const isLong = restType === 'long';

        const raw = (name) => root.querySelector(`[name="${name}"]`)?.checked === true;
        const ticked = (name) => isLong && raw(name);

        // SAVED FROM THE RAW BOXES, not from `ticked`. The long-rest-only controls are
        // hidden on a short rest rather than removed, so their state is intact -- but
        // `ticked` reports them false, and remembering that would let one short rest
        // silently clear the GM's provisions and hit point preferences.
        await this._remember({
            trackFood: raw('rest-track-food'),
            trackWater: raw('rest-track-water'),
            forage: raw('rest-forage'),
            exhaustion: raw('rest-exhaustion'),
            recoverTemp: raw('rest-recover-temp'),
            recoverTempMax: raw('rest-recover-temp-max')
        });

        const restOptions = {
            // NOT gated on the rest type: a short rest may start a new day too, so this
            // is read exactly as the GM left it.
            newDay: root.querySelector('[name="rest-new-day"]')?.checked === true,
            recoverTemp: ticked('rest-recover-temp'),
            recoverTempMax: ticked('rest-recover-temp-max'),
            trackFood: ticked('rest-track-food'),
            trackWater: ticked('rest-track-water'),
            forage: ticked('rest-forage'),
            exhaustion: ticked('rest-exhaustion'),
            // The one option that belongs to the OTHER kind of rest, so it is read
            // under the opposite condition.
            autoHD: !isLong && root.querySelector('[name="rest-auto-hd"]')?.checked === true
        };

        // ONE ID FOR THE WHOLE REST, stamped on every card. It is what lets the clock
        // wait for the last sleeper: without it each acceptance looks like a lone
        // character resting, and a five-character night moves the clock five times.
        // See the grouping note in `manager-rest.js`.
        const restId = foundry.utils.randomID();

        let posted = 0;
        for (const uuid of uuids) {
            const actor = await fromUuid(uuid).catch(() => null);
            if (!actor) continue;

            try {
                if (await postBeforeCard({ actor, restType, restOptions, restId })) posted++;
            } catch (error) {
                postConsoleAndNotification(MODULE.NAME, `Rest: Could not post a rest card for ${actor.name}`, error, false, false);
            }
        }

        if (!posted) {
            notify('No rest cards could be posted.');
            return;
        }

        postConsoleAndNotification(MODULE.NAME, `Rest: Posted ${posted} rest card(s)`, '', true, false);
        this.close();
    }

    /** Open the window, reusing the instance if it is already up. */
    static open() {
        if (!game.user?.isGM) {
            notify('Only a GM can start a rest.');
            return null;
        }

        RestWindow._ref ??= new RestWindow();
        RestWindow._ref.render(true);
        return RestWindow._ref;
    }

}

/**
 * Called from `blacksmith.js` rather than at import time, so the window registry is
 * guaranteed to exist. A top-level call would run whenever this module first happened
 * to be imported, which is an ordering nobody controls -- and the clock imports it
 * lazily, on a click.
 */
export function registerRestWindow() {
    registerWindow(APP_ID, {
        moduleId: MODULE.ID,
        title: 'Rest',
        open: () => RestWindow.open()
    });
}

export { APP_ID as REST_WINDOW_ID };
