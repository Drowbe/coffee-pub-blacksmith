// ==================================================================
// ===== WINDOW-STAGE: the Stage Manager panel ======================
// ==================================================================
//
// A Tool window listing the scenes in use as cards, each with the people on it as chips. Drag a person's chip onto
// another card to send them there; click a card's eye to look at that scene yourself. The data and the actions are
// manager-stage.js; this is only the presentation. See documentation/plans/plan-stage-manager.md.
//
// Built from the shared Tool controls (styles/window-tool-controls.css): cards, chips, a drop target, hints.
// Where anyone IS is Foundry's own `user.viewedScene`, so this window re-renders when Foundry re-renders its
// scene navigation (which it does when anyone changes scene), when someone connects or drops, and when the stored
// assignments change.

import { MODULE } from './const.js';
import { BlacksmithToolWindowBaseV2 } from './window-tool-base.js';
import { HookManager } from './manager-hooks.js';
import { registerWindow } from './api-windows.js';
import { MenuBar } from './api-menubar.js';
import { DialogAPI } from './api-dialog.js';
import { StageManager } from './manager-stage.js';
import { StairsManager } from './manager-stairs.js';
import { AwayManager } from './manager-away.js';
import { setToolWindowState } from './manager-tool-windows.js';
import { openToastSendWindow } from './window-toast-send.js';
import { ToastAPI } from './api-toast.js';

const APP_ID = 'blacksmith-stage-window';

/** The drag type a card's grip carries, so a reorder is never mistaken for moving a person. */
const STAGE_MIME = 'application/x-blacksmith-stage';

/** The drag type a token chip carries: it moves between the levels of its own scene, and is never a person. */
const TOKEN_MIME = 'application/x-blacksmith-stage-token';

/**
 * A scene's thumbnail as a URL a stylesheet can use. A `url()` inside a CSS custom property is resolved against
 * the stylesheet that USES the variable, not against the page, so a bare Foundry path such as
 * `worlds/my-world/thumb.webp` lands under this module's styles folder and 404s. Rooting it with `getRoute`
 * makes it absolute from the server root (and adds a route prefix if the server has one). Anything that is
 * already absolute is left alone.
 */
function thumbnailUrl(path) {
    if (!path) return null;
    return /^(https?:|data:|\/)/.test(path) ? path : foundry.utils.getRoute(path);
}
const TOOL_ID = 'stage-manager';

/** Tell this client something, as a Blacksmith toast. */
function notify(subtitle, { icon = 'fa-solid fa-triangle-exclamation' } = {}) {
    ToastAPI.show({ title: 'Stage Manager', subtitle, icon, duration: 6, moduleId: MODULE.ID, stackKey: 'blacksmith-stage' });
}


/** The tooltip on a chip's away button: what it is now, and what pressing it does. */
function awayTip(away) {
    return away ? `Away${away.message ? `: ${away.message}` : ''}. Click to mark them back.` : 'Available. Click to mark them away.';
}

export class StageWindow extends BlacksmithToolWindowBaseV2 {

    static DEFAULT_OPTIONS = foundry.utils.mergeObject(
        {},
        {
            id: APP_ID,
            classes: ['blacksmith-window-tool', 'blacksmith-stage-tool-window'],
            position: { width: 500, height: 'auto' },
            window: { title: 'Stage Manager', icon: 'fa-solid fa-masks-theater', resizable: true },
            windowSizeConstraints: { minHeight: 220 }
        }
    );

    /** The single instance, so reopening does not stack windows. */
    static _ref = null;

    static ACTION_HANDLERS = {
        'stage-view': (_event, target, win) => win?._view(target?.dataset?.sceneId, target?.dataset?.levelId),
        'stage-go': (_event, target, win) => win?._go(target?.dataset?.sceneId, target?.dataset?.levelId),
        'stage-activate': (_event, target, win) => win?._activate(target?.dataset?.sceneId),
        'stage-menu': (event, target, win) => win?._openMenu(event, target),
        'stage-deploy-one': (_event, target, win) => win?._deployOne(target?.dataset?.sceneId, target?.dataset?.actorId),
        'stage-focus-token': (_event, target, win) => win?._focusToken(target?.dataset?.sceneId, target?.dataset?.tokenId),
        'stage-stairs-problems': (event, target, win) => win?._openStairsProblems(event, target),
        'stage-collapse': (_event, target, win) => win?._toggleCollapse(target?.dataset?.sceneId),
        'stage-expand-all': (_event, _target, win) => win?._setAllCollapsed(false),
        'stage-collapse-all': (_event, _target, win) => win?._setAllCollapsed(true),
        'stage-release': (_event, target, win) => win?._release(target?.dataset?.userId),
        'stage-away': (_event, target, win) => win?._toggleAway(target?.dataset?.userId),
        'stage-set-menu': (event, target, win) => win?._openSetMenu(event, target),
        'stage-lobby': (_event, _target, win) => win?._toggleLobby(),
        'stage-return-all': (_event, _target, win) => win?._returnAll()
    };

    /** True while a chip is being dragged, so a redraw triggered by someone else does not drop it. */
    _dragging = false;

    /** True while a card is being dragged to a new place, for the same reason. */
    _reordering = false;

    /** The set the panel is filtered to, or null for every scene. Per window: it is a way of looking, not state to keep. */
    _setFilter = null;

    _hookContext = `stage-window:${APP_ID}`;

    // ==============================================================
    // ===== RENDERING ==============================================
    // ==============================================================

    async getData() {
        if (!game.user?.isGM) return this._getPlayerData();
        const esc = foundry.utils.escapeHTML;
        const sets = StageManager.sets();
        // A set that was deleted (here or by another GM) drops the filter rather than showing an empty panel.
        if (this._setFilter && !sets.some((set) => set.id === this._setFilter)) this._setFilter = null;
        const stages = StageManager.stages({ setId: this._setFilter });
        const lobby = StageManager.lobbyOn();
        const folded = { ...(game.settings.get(MODULE.ID, 'stageCollapsed') ?? {}) };
        // A scene that has just become the active one, or the one the GM is looking at, opens, wherever that was done
        // (this window, the scene navigation, a macro). Not on the first draw: that one respects what was remembered.
        // Read from Foundry, not from the cards: a set filter can leave either one off the panel.
        const nowActive = game.scenes.active?.id ?? null;
        const nowViewed = canvas?.scene?.id ?? null;
        if (this._seen) {
            const opened = {};
            for (const id of new Set([nowActive !== this._seen.active ? nowActive : null, nowViewed !== this._seen.viewed ? nowViewed : null])) {
                if (id && folded[id] !== false) opened[id] = folded[id] = false;
            }
            if (Object.keys(opened).length) void this._rememberCollapsed(opened);
        }
        this._seen = { active: nowActive, viewed: nowViewed };

        const cards = stages.map((stage) => {
            // Folded to the title bar? What this GM chose wins; with no choice, a scene nobody is on, that is not the
            // active scene and not the one being looked at, starts folded.
            const collapsed = typeof folded[stage.id] === 'boolean'
                ? folded[stage.id]
                : !(stage.isActive || stage.isGMView || stage.people.length);
            // What a folded card still tells you: who is on it, and whether tokens are still to deploy.
            const peekFaces = stage.people.slice(0, 5).map((p) => `<span class="blacksmith-stage-mini${p.active ? '' : ' is-offline'}">${p.portrait ? `<img src="${esc(p.portrait)}" alt="" draggable="false">` : `<i class="fa-solid ${p.isGM ? 'fa-crown' : 'fa-user'}"></i>`}</span>`).join('');
            const peekMore = stage.people.length > 5 ? `<span class="blacksmith-stage-mini-more">+${stage.people.length - 5}</span>` : '';
            const undeployed = stage.tokens.show && [...stage.tokens.actors, ...stage.tokens.npcs].some((t) => !t.present);
            const peekTip = [stage.people.map((p) => p.name).join(', '), undeployed ? 'Some tokens are not deployed.' : ''].filter(Boolean).join(' ');
            const peek = peekFaces || undeployed
                ? `<span class="blacksmith-stage-peek" data-tooltip="${esc(peekTip)}">${peekFaces}${peekMore}${undeployed ? '<i class="fa-solid fa-circle-exclamation blacksmith-stage-peek-warn"></i>' : ''}</span>`
                : '';
            const stairsProblems = StairsManager.problems(game.scenes.get(stage.id));
            const badges = [
                stairsProblems.length ? `<span class="blacksmith-badge blacksmith-badge-warning is-pressable" data-action="stage-stairs-problems" data-scene-id="${esc(stage.id)}" data-tooltip="${esc(stairsProblems.map((x) => x.message).join(' '))} Press to open it."><i class="fa-solid fa-stairs"></i> ${stairsProblems.length}</span>` : '',
                stage.isActive ? '<span class="blacksmith-badge blacksmith-badge-accent">Active</span>' : '',
                stage.isLobby && lobby ? '<span class="blacksmith-badge blacksmith-badge-info">Lobby</span>' : '',
                stage.combats ? `<span class="blacksmith-badge blacksmith-badge-warning"><i class="fa-solid fa-shield-halved"></i> ${stage.combats}</span>` : ''
            ].join('');

            const chipFor = (p) => {
                // A player, and the GM's own chip: dropping that one moves the GM's own view, like the eye.
                const draggable = !p.isGM || p.isSelf;
                const mark = p.isGM ? 'fa-crown' : 'fa-user';
                const face = p.portrait
                    ? `<img class="blacksmith-stage-portrait" src="${esc(p.portrait)}" alt="" draggable="false">`
                    : `<i class="fa-solid ${mark}"></i>`;
                const held = p.assigned ? '<i class="fa-solid fa-thumbtack blacksmith-stage-held"></i>' : '';
                const release = p.assigned
                    ? `<button type="button" class="blacksmith-tool-chip-remove" data-action="stage-release" data-user-id="${esc(p.id)}" data-tooltip="Stop holding ${esc(p.name)} here"><i class="fa-solid fa-xmark"></i></button>`
                    : '';
                // The clock sits in the corner of the portrait and marks a person away and back. It is the same Away the
                // person sets from their own menubar.
                const status = `<button type="button" class="blacksmith-stage-status${p.away ? ' is-set' : ''}" data-action="stage-away" data-user-id="${esc(p.id)}" data-tooltip="${esc(awayTip(p.away))}"><i class="fa-solid ${p.away ? 'fa-user-clock' : 'fa-clock'}"></i></button>`;
                const tip = [
                    p.name,
                    p.active ? '' : 'Not connected.',
                    p.away ? `Away${p.away.message ? `: ${p.away.message}` : ''}.` : '',
                    p.assigned ? 'Held on this scene: comes back here when they reload' : ''
                ].filter(Boolean).join(' ');
                return `<span class="blacksmith-tool-chip${p.active ? '' : ' is-offline'}${p.away ? ' is-away' : ''}" ${draggable ? `draggable="true" data-user-chip data-user-id="${esc(p.id)}"` : ''}
                    data-tooltip="${esc(tip)}"><span class="blacksmith-stage-face">${face}${status}</span>${held}${release}</span>`;
            };

            // One drop zone. A scene with levels has one per level, and a drop on it names the level.
            const zone = (people, levelId = null) => {
                const html = people.map(chipFor).join('');
                return `<div class="blacksmith-tool-dropzone blacksmith-stage-drop${html ? '' : ' is-empty'}" data-stage-drop="${esc(stage.id)}"${levelId ? ` data-level-id="${esc(levelId)}"` : ''}>
                    ${html
                        ? `<div class="blacksmith-tool-chips">${html}</div>`
                        : `<span class="blacksmith-tool-dropzone-hint">Nobody here. Drop a player to send them${levelId ? ' to this level' : ''}.</span>`}
                </div>`;
            };
            // The picture must not be draggable itself: an image is its own drag source and would take the drag from the chip.
            const tokenFace = (t) => (t.img ? `<img src="${esc(t.img)}" alt="" draggable="false">` : '<i class="fa-solid fa-user"></i>');
            // A token on a level. It is the token that moves, so a drag carries the token and works with its owner offline.
            const placedToken = (t) => `<span class="blacksmith-stage-token is-placed${t.isNpc ? ' is-npc' : ''}" draggable="true" data-action="stage-focus-token" data-stage-token data-scene-id="${esc(stage.id)}" data-token-id="${esc(t.id)}" data-tooltip="${esc(t.name)}: click to go to this token, drag to another level to move it">${tokenFace(t)}</span>`;
            // A scene with more than one level: a lane per level, top floor first, each with its own eye. The lane is
            // also where a token is dropped, so a drop on a token or on empty space in it both name the level.
            const lane = (level) => `
                <div class="blacksmith-stage-level${level.isViewed ? ' is-viewed' : ''}" data-token-drop="${esc(stage.id)}" data-level-id="${esc(level.id)}">
                    <div class="blacksmith-stage-level-head">
                        <span class="blacksmith-stage-level-name">${esc(level.name)}</span>
                        ${level.isInitial ? '<i class="fa-solid fa-flag blacksmith-stage-level-start" data-tooltip="The level people land on"></i>' : ''}
                        <button type="button" class="blacksmith-tool-btn is-icon${level.isViewed ? ' is-active' : ''}" data-action="stage-view" data-scene-id="${esc(stage.id)}" data-level-id="${esc(level.id)}" data-tooltip="Look at this level yourself"><i class="fa-solid fa-eye"></i></button>
                    </div>
                    ${zone(level.people, level.id)}
                    ${level.tokens.length ? `<div class="blacksmith-stage-tokens is-lane">${level.tokens.map(placedToken).join('')}</div>` : ''}
                </div>`;
            const people = stage.levels.length
                ? `<div class="blacksmith-stage-levels">${stage.levels.map(lane).join('')}</div>`
                : zone(stage.people);

            // The second row: do the characters and owned NPCs of the people here have tokens on this scene? A
            // missing one is dimmed with a plus, and pressing it runs Blacksmith's deploy action for what is missing.
            const access = stage.access === 'all'
                ? { icon: 'fa-users', label: 'Scene permission: all players can see this scene' }
                : { icon: 'fa-user-lock', label: 'Scene permission: GM only' };
            // On a scene with levels the tokens that exist sit in their lanes, so this row keeps only the ones still to deploy.
            const tokenButton = (t) => t.present
                ? (() => {
                    const placed = stage.tokens.placed.find((p) => p.actorId === t.id);
                    return placed
                        ? `<button type="button" class="blacksmith-stage-token is-placed" data-action="stage-focus-token" data-scene-id="${esc(stage.id)}" data-token-id="${esc(placed.id)}" data-tooltip="${esc(t.name)}: click to go to this token">${tokenFace(t)}</button>`
                        : `<span class="blacksmith-stage-token" data-tooltip="${esc(t.name)}: has a token on this scene">${tokenFace(t)}</span>`;
                })()
                : `<button type="button" class="blacksmith-stage-token is-missing" data-action="stage-deploy-one" data-scene-id="${esc(stage.id)}" data-actor-id="${esc(t.id)}" data-tooltip="${esc(t.name)}: no token on this scene. Click to deploy."><span class="blacksmith-stage-token-face">${tokenFace(t)}</span></button>`;
            const rowTokens = [...stage.tokens.actors, ...stage.tokens.npcs].filter((t) => !stage.levels.length || !t.present);
            const tokenRow = stage.tokens.show && rowTokens.length
                ? `${stage.levels.length ? '<div class="blacksmith-stage-divider"><span>Not deployed</span></div>' : ''}<div class="blacksmith-stage-tokens">${rowTokens.map(tokenButton).join('')}</div>`
                : '';

            return `
                <div class="blacksmith-tool-card is-static blacksmith-stage-card${stage.isActive ? ' is-active-stage' : ''}${collapsed ? ' is-collapsed' : ''}" data-stage-id="${esc(stage.id)}"${stage.thumb ? ` style="--stage-thumb: url('${esc(encodeURI(thumbnailUrl(stage.thumb)).replace(/'/g, '%27'))}')"` : ''}>
                    <div class="blacksmith-tool-card-head" data-stage-head>
                        <span class="blacksmith-tool-card-summary">
                            <button type="button" class="blacksmith-tool-btn is-icon" data-action="stage-collapse" data-stage-chevron data-scene-id="${esc(stage.id)}" data-tooltip="${collapsed ? 'Show who is here' : 'Fold to the title bar'}"><i class="fa-solid ${collapsed ? 'fa-chevron-right' : 'fa-chevron-down'}"></i></button>
                            <span class="blacksmith-stage-grip" draggable="true" data-stage-grip="${esc(stage.id)}" data-tooltip="Drag to reorder"><i class="fa-solid fa-grip-vertical"></i></span>
                            <span class="blacksmith-tool-card-title">${esc(stage.name)}${stage.navName && stage.navName !== stage.name ? ` (${esc(stage.navName)})` : ''}</span>
                            ${stage.isFavorite ? '<i class="fa-solid fa-heart blacksmith-stage-favorite" data-tooltip="Favorite: always listed first"></i>' : ''}
                            <span class="blacksmith-tool-card-badges">${badges}</span>
                            ${peek}
                        </span>
                        <span class="blacksmith-tool-card-actions">
                            <button type="button" class="blacksmith-tool-btn is-icon${stage.isActive ? ' is-active' : ''}" data-action="stage-activate" data-scene-id="${esc(stage.id)}" data-tooltip="${stage.isActive ? 'This is the active scene' : 'Make this the active scene'}"${stage.isActive ? ' disabled' : ''}><i class="fa-solid fa-bullseye"></i></button>
                            <button type="button" class="blacksmith-tool-btn is-icon${stage.isGMView ? ' is-active' : ''}" data-action="stage-view" data-scene-id="${esc(stage.id)}" data-tooltip="Look at this scene yourself"><i class="fa-solid fa-eye"></i></button>
                            <button type="button" class="blacksmith-tool-btn is-icon" data-action="stage-menu" data-scene-id="${esc(stage.id)}" data-tooltip="More"><i class="fa-solid fa-ellipsis-vertical"></i></button>
                        </span>
                    </div>
                    <div class="blacksmith-tool-card-body blacksmith-stage-content">
                        ${people}
                        ${tokenRow}
                    </div>
                    <span class="blacksmith-stage-permission" data-tooltip="${access.label}"><i class="fa-solid ${access.icon}"></i></span>
                </div>`;
        }).join('');

        const lobbyScene = StageManager.lobbyScene();

        return {
            appId: APP_ID,
            bodyContent: `<div class="blacksmith-stage-body">
                ${this._setsBar(sets)}
                ${cards || `<div class="blacksmith-tool-empty">${this._setFilter ? 'Nothing in this set yet. Drag a scene onto its name above to add it.' : 'No scenes in use.'}</div>`}
                <div class="blacksmith-tool-dropzone blacksmith-stage-add-slot"><i class="fa-solid fa-arrow-down-to-line"></i> <span class="blacksmith-tool-dropzone-hint">Drag a scene here to add it</span></div>
            </div>`,
            toolFooterLeft: `<div class="blacksmith-toggle-row blacksmith-stage-lobby-switch${lobbyScene || lobby ? '' : ' is-disabled'}" data-tooltip="${lobby ? 'Lobby mode is on: anyone who loads in lands on the lobby scene. Switch it off to stop' : lobbyScene ? 'Turn on lobby mode: anyone who loads in lands on the lobby scene' : 'Mark a stage as the lobby scene first, with the door icon on its card'}"><span class="blacksmith-toggle-label">Lobby Mode</span><label class="blacksmith-toggle"><input type="checkbox" class="blacksmith-toggle-input" data-action="stage-lobby"${lobby ? ' checked' : ''}${lobbyScene || lobby ? '' : ' disabled'}><span class="blacksmith-toggle-slider"></span></label></div>`,
            toolFooterRight: `<button type="button" class="blacksmith-window-btn-primary" data-action="stage-return-all" data-tooltip="Clear every hold and send every connected player to the active scene"><i class="fa-solid fa-arrow-rotate-left"></i> Return Everyone</button>`
        };
    }

    /**
     * The row above the cards: a dropdown that picks which set the panel shows, a pencil to rename or delete the set
     * shown, and a button to make a new one.
     */
    _setsBar(sets) {
        const esc = foundry.utils.escapeHTML;
        // A set holding the active scene is marked with a dot, so the GM can tell where the table is from the list.
        const activeId = game.scenes.active?.id;
        const options = [
            `<option value=""${this._setFilter ? '' : ' selected'}>All scenes</option>`,
            ...sets.map((set) => `<option value="${esc(set.id)}"${this._setFilter === set.id ? ' selected' : ''}>${esc(set.name)} (${set.scenes.length})${activeId && set.scenes.includes(activeId) ? ' \u25CF' : ''}</option>`)
        ].join('');
        return `<div class="blacksmith-stage-sets">
            <select class="blacksmith-stage-set-select" data-stage-set-select data-tooltip="Show a set of scenes">${options}</select>
            <button type="button" class="blacksmith-tool-btn is-icon" data-action="stage-set-menu" data-tooltip="Make a new set${this._setFilter ? ', or rename or delete this one' : ''}"><i class="fa-solid fa-pen"></i></button>
            <button type="button" class="blacksmith-tool-btn is-icon" data-action="stage-expand-all" data-tooltip="Open every card shown"><i class="fa-solid fa-angles-down"></i></button>
            <button type="button" class="blacksmith-tool-btn is-icon" data-action="stage-collapse-all" data-tooltip="Fold every card shown to its title bar"><i class="fa-solid fa-angles-up"></i></button>
        </div>`;
    }

    /**
     * What a player sees: the scenes they may use, as cards with the connected players on them, read only. They can
     * look at a scene themselves (the eye, or a double-click on its card) and nothing else: no moving, no holds, no
     * adding or removing, no lobby.
     */
    _getPlayerData() {
        const esc = foundry.utils.escapeHTML;
        const cards = StageManager.playerStages().map((stage) => {
            const badges = stage.isActive ? '<span class="blacksmith-badge blacksmith-badge-accent">Active</span>' : '';
            const chipFor = (p) => {
                const face = p.portrait
                    ? `<img class="blacksmith-stage-portrait" src="${esc(p.portrait)}" alt="" draggable="false">`
                    : '<i class="fa-solid fa-user"></i>';
                const status = p.away ? `<span class="blacksmith-stage-status is-set"><i class="fa-solid fa-user-clock"></i></span>` : '';
                const tip = [p.name, p.away ? `Away${p.away.message ? `: ${p.away.message}` : ''}.` : ''].filter(Boolean).join(' ');
                return `<span class="blacksmith-tool-chip${p.away ? ' is-away' : ''}" data-tooltip="${esc(tip)}"><span class="blacksmith-stage-face">${face}${status}</span></span>`;
            };
            const zone = (people) => {
                const html = people.map(chipFor).join('');
                return `<div class="blacksmith-tool-dropzone blacksmith-stage-drop${html ? '' : ' is-empty'}">${html ? `<div class="blacksmith-tool-chips">${html}</div>` : ''}</div>`;
            };
            // Lanes only for the levels this player is shown; anyone on a level they are not shown sits above them.
            const lane = (level) => `
                <div class="blacksmith-stage-level${level.isViewed ? ' is-viewed' : ''}" data-lane-level="${esc(level.id)}">
                    <div class="blacksmith-stage-level-head">
                        <span class="blacksmith-stage-level-name">${esc(level.name)}</span>
                        <button type="button" class="blacksmith-tool-btn is-icon${level.isViewed ? ' is-active' : ''}" data-action="stage-go" data-scene-id="${esc(stage.id)}" data-level-id="${esc(level.id)}" data-tooltip="${level.isViewed ? 'You are looking at this level' : 'Go to this level'}"${level.isViewed ? ' disabled' : ''}><i class="fa-solid fa-eye"></i></button>
                    </div>
                    ${zone(level.people)}
                </div>`;
            const people = stage.levels.length
                ? `${stage.offLane.length ? zone(stage.offLane) : ''}<div class="blacksmith-stage-levels">${stage.levels.map(lane).join('')}</div>`
                : zone(stage.people);
            return `
                <div class="blacksmith-tool-card is-static blacksmith-stage-card${stage.isActive ? ' is-active-stage' : ''}" data-stage-id="${esc(stage.id)}"${stage.thumb ? ` style="--stage-thumb: url('${esc(encodeURI(thumbnailUrl(stage.thumb)).replace(/'/g, '%27'))}')"` : ''}>
                    <div class="blacksmith-tool-card-head">
                        <span class="blacksmith-tool-card-summary">
                            <span class="blacksmith-tool-card-title">${esc(stage.name)}</span>
                            <span class="blacksmith-tool-card-badges">${badges}</span>
                        </span>
                        <span class="blacksmith-tool-card-actions">
                            <button type="button" class="blacksmith-tool-btn is-icon${stage.isView ? ' is-active' : ''}" data-action="stage-go" data-scene-id="${esc(stage.id)}" data-tooltip="${stage.isView ? 'You are looking at this scene' : stage.canGo ? 'Go to this scene' : 'You cannot go to this scene'}"${stage.isView || !stage.canGo ? ' disabled' : ''}><i class="fa-solid fa-eye"></i></button>
                        </span>
                    </div>
                    <div class="blacksmith-tool-card-body blacksmith-stage-content">
                        ${people}
                    </div>
                </div>`;
        }).join('');
        return {
            appId: APP_ID,
            bodyContent: `<div class="blacksmith-stage-body">
                ${cards || '<div class="blacksmith-tool-empty">There are no scenes you can go to yet.</div>'}
            </div>`,
            toolFooterLeft: '<span class="blacksmith-stage-add-hint"><i class="fa-solid fa-eye"></i> Double-click a scene to go there</span>'
        };
    }

    async _onRender(context, options) {
        await super._onRender?.(context, options);
        const root = this._getRoot();
        if (!root) return;
        if (game.user?.isGM) {
            this._bindDrag(root);
            this._bindSets(root);
        } else this._bindPlayer(root);
        this._followChanges();
    }

    /** A player's card: double-click it to go to that scene. A button or a person is theirs and does nothing here. */
    _bindPlayer(root) {
        for (const card of root.querySelectorAll('[data-stage-id]')) {
            card.addEventListener('dblclick', (event) => {
                if (event.target.closest('button, [data-action], .blacksmith-tool-chip')) return;
                this._go(card.dataset.stageId, event.target.closest('[data-lane-level]')?.dataset.laneLevel);
            });
        }
    }

    /** Go to a scene, as a player: only one they may use. Looking at it moves nobody else. */
    async _go(sceneId, levelId = null) {
        if (!sceneId) return;
        // Already looking at it: the scene, and the level too when one was asked for.
        if (canvas.scene?.id === sceneId && (!levelId || canvas.level?.id === levelId)) return;
        try {
            await StageManager.viewPermitted(sceneId, levelId || null);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** Re-render when anything that changes who is where changes. Registered once per window, disposed on close. */
    _followChanges() {
        if (this._following) return;
        this._following = true;
        const refresh = () => {
            // A redraw mid-drag would drop the chip the GM is holding; the drop re-renders anyway.
            if (this._dragging || this._reordering || !this.rendered) return;
            clearTimeout(this._refreshTimer);
            // Checked again when the timer fires: one scheduled before the chip was picked up would otherwise
            // rebuild it under the pointer, which cancels the drag.
            this._refreshTimer = setTimeout(() => {
                if (this._dragging || this._reordering || !this.rendered) return;
                this.render();
            }, 120);
        };
        for (const name of [
            'renderSceneNavigation', 'userConnected', 'updateScene', 'createScene', 'deleteScene',
            'createCombat', 'updateCombat', 'deleteCombat',
            // A level added, renamed or taken away changes the lanes. These never fire before v14.
            'createLevel', 'updateLevel', 'deleteLevel',
            // A staircase made, edited or removed changes the warning on its card.
            'createRegion', 'updateRegion', 'deleteRegion', 'createRegionBehavior', 'updateRegionBehavior', 'deleteRegionBehavior',
            // Someone went away or came back.
            'updateUser',
            // The token row: a token added to or removed from a scene, and an actor whose portrait or owners change.
            // Not updateToken: that fires on every step a token takes and changes nothing the row shows.
            'createToken', 'deleteToken', 'createActor', 'updateActor', 'deleteActor'
        ]) {
            HookManager.registerHook({
                name,
                description: `Stage manager window: refresh on ${name}`,
                context: this._hookContext,
                priority: 5,
                callback: () => {
                    // --- BEGIN - HOOKMANAGER CALLBACK ---
                    refresh();
                    // --- END - HOOKMANAGER CALLBACK ---
                }
            });
        }
        // A token changing level, from the HUD, a Change Level region or this window. Only that: updateToken fires on
        // every step a token takes, and a step changes nothing the lanes show.
        HookManager.registerHook({
            name: 'updateToken',
            description: 'Stage manager window: refresh when a token changes level',
            context: this._hookContext,
            priority: 5,
            callback: (_token, changes) => {
                // --- BEGIN - HOOKMANAGER CALLBACK ---
                if (foundry.utils.hasProperty(changes ?? {}, 'level')) refresh();
                // --- END - HOOKMANAGER CALLBACK ---
            }
        });
        HookManager.registerSettingChangeCallback({
            description: 'Stage manager window: refresh when the stored assignments change',
            context: this._hookContext,
            priority: 5,
            callback: (moduleId, settingKey) => {
                // --- BEGIN - HOOKMANAGER CALLBACK ---
                if (moduleId === MODULE.ID && settingKey === 'stageState') refresh();
                // --- END - HOOKMANAGER CALLBACK ---
            }
        });
    }

    _onClose(options) {
        clearTimeout(this._refreshTimer);
        this._seen = null;
        if (this._hideDragHint) document.removeEventListener('dragend', this._hideDragHint);
        this._dragBound = false;
        HookManager.disposeByContext(this._hookContext);
        this._following = false;
        if (StageWindow._ref === this) StageWindow._ref = null;
        void setToolWindowState('stage', false);
        return super._onClose?.(options);
    }

    // ==============================================================
    // ===== DRAG AND DROP ==========================================
    // ==============================================================

    _bindDrag(root) {
        // While anything is being dragged over the window, the drop zones show themselves; otherwise they are
        // just the margin around the people. Covers the panel's own chips and drags out of Foundry's sidebar,
        // so it listens on the window, once, not on the chips. The listeners live on the window element, which
        // survives a re-render, so they are added only the first time.
        if (!this._dragBound) {
            this._dragBound = true;
            const win = this.element;
            // A card being reordered is not a drop onto a person's zone, so the zones stay hidden for it.
            const show = () => {
                if (!this._reordering) win.classList.add('is-dragging');
            };
            const hide = () => {
                win.classList.remove('is-dragging');
                for (const zone of win.querySelectorAll('.blacksmith-stage-drop.is-over')) zone.classList.remove('is-over');
                for (const head of win.querySelectorAll('.is-drop-head')) head.classList.remove('is-drop-head');
            };
            win.addEventListener('dragenter', show);
            win.addEventListener('dragleave', (event) => {
                if (!win.contains(event.relatedTarget)) hide();
            });
            win.addEventListener('drop', hide);
            // A scene dragged onto the window anywhere adds it. A drop zone that takes the payload (a person) has already
            // handled it and prevented the default; a card being reordered carries its own type. The drag has to be
            // accepted on the way over, and only its types can be read then, so anything but a reorder is accepted.
            win.addEventListener('dragover', (event) => {
                if (event.dataTransfer.types.includes(STAGE_MIME)) return;
                event.preventDefault();
            });
            win.addEventListener('drop', (event) => {
                if (event.defaultPrevented || event.dataTransfer.types.includes(STAGE_MIME)) return;
                const scene = StageManager.sceneFromDrop(event.dataTransfer.getData('text/plain'));
                if (!scene) return;
                event.preventDefault();
                void this._addScene(scene);
            });
            win.addEventListener('dragend', hide);
            document.addEventListener('dragend', hide);
            this._hideDragHint = hide;
        }

        for (const chip of root.querySelectorAll('[data-user-chip]')) {
            chip.addEventListener('dragstart', (event) => {
                this._dragging = true;
                event.dataTransfer.setData('text/plain', chip.dataset.userId);
                event.dataTransfer.effectAllowed = 'move';
            });
            chip.addEventListener('dragend', () => {
                this._dragging = false;
                for (const zone of root.querySelectorAll('.blacksmith-stage-drop.is-over')) zone.classList.remove('is-over');
            });
        }
        // A token chip moves to another level of its own scene. The scene is remembered on dragstart because a drag
        // over a lane can read only its types, not its data.
        for (const chip of root.querySelectorAll('[data-stage-token]')) {
            chip.addEventListener('dragstart', (event) => {
                this._dragging = true;
                this._dragToken = { sceneId: chip.dataset.sceneId, tokenId: chip.dataset.tokenId };
                event.dataTransfer.setData(TOKEN_MIME, chip.dataset.tokenId);
                event.dataTransfer.effectAllowed = 'move';
            });
            chip.addEventListener('dragend', () => {
                this._dragging = false;
                this._dragToken = null;
                for (const lane of root.querySelectorAll('.blacksmith-stage-level.is-token-over')) lane.classList.remove('is-token-over');
            });
        }
        for (const lane of root.querySelectorAll('[data-token-drop]')) {
            const accepts = (event) => event.dataTransfer.types.includes(TOKEN_MIME) && this._dragToken?.sceneId === lane.dataset.tokenDrop;
            lane.addEventListener('dragover', (event) => {
                if (!accepts(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                lane.classList.add('is-token-over');
            });
            lane.addEventListener('dragleave', (event) => {
                if (!lane.contains(event.relatedTarget)) lane.classList.remove('is-token-over');
            });
            lane.addEventListener('drop', async (event) => {
                if (!accepts(event)) return;
                event.preventDefault();
                lane.classList.remove('is-token-over');
                const { sceneId, tokenId } = this._dragToken;
                this._dragging = false;
                this._dragToken = null;
                try {
                    await StageManager.moveToken(sceneId, tokenId, lane.dataset.levelId);
                } catch (error) {
                    notify(error.message);
                }
                this.render();
            });
        }
        // Reordering: drag a card by its grip, and drop it above or below another card.
        for (const grip of root.querySelectorAll('[data-stage-grip]')) {
            grip.addEventListener('dragstart', (event) => {
                this._reordering = true;
                event.dataTransfer.setData(STAGE_MIME, grip.dataset.stageGrip);
                event.dataTransfer.effectAllowed = 'move';
                const card = grip.closest('[data-stage-id]');
                if (card) {
                    event.dataTransfer.setDragImage(card, 24, 16);
                    card.classList.add('is-reordering');
                }
            });
            grip.addEventListener('dragend', () => {
                this._reordering = false;
                for (const card of root.querySelectorAll('[data-stage-id]')) {
                    card.classList.remove('is-reordering', 'is-drop-before', 'is-drop-after');
                }
            });
        }
        for (const card of root.querySelectorAll('[data-stage-id]')) {
            // Double-click the card itself to make it the active scene. A double-click on a button, a person or the
            // token row is theirs and does nothing here.
            card.addEventListener('dblclick', (event) => {
                if (event.target.closest('button, [data-action], .blacksmith-tool-chip, .blacksmith-stage-tokens, .blacksmith-stage-grip, select, input, a')) return;
                if (game.scenes.get(card.dataset.stageId)?.active) return;
                this._activate(card.dataset.stageId);
            });
            card.addEventListener('dragover', (event) => {
                if (!event.dataTransfer.types.includes(STAGE_MIME)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const box = card.getBoundingClientRect();
                const after = event.clientY > box.top + box.height / 2;
                card.classList.toggle('is-drop-after', after);
                card.classList.toggle('is-drop-before', !after);
            });
            card.addEventListener('dragleave', (event) => {
                if (!card.contains(event.relatedTarget)) card.classList.remove('is-drop-before', 'is-drop-after');
            });
            card.addEventListener('drop', async (event) => {
                if (!event.dataTransfer.types.includes(STAGE_MIME)) return;
                event.preventDefault();
                event.stopPropagation();
                const draggedId = event.dataTransfer.getData(STAGE_MIME);
                const after = card.classList.contains('is-drop-after');
                card.classList.remove('is-drop-before', 'is-drop-after');
                this._reordering = false;
                await this._reorder(root, draggedId, card.dataset.stageId, after);
            });
        }

        for (const zone of root.querySelectorAll('[data-stage-drop]')) {
            zone.addEventListener('dragover', (event) => {
                // A token over a lane's people zone is for the lane, which takes it as it bubbles.
                if (this._reordering || event.dataTransfer.types.includes(TOKEN_MIME)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                zone.classList.add('is-over');
            });
            zone.addEventListener('dragleave', (event) => {
                if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-over');
            });
            zone.addEventListener('drop', async (event) => {
                if (event.dataTransfer.types.includes(STAGE_MIME) || event.dataTransfer.types.includes(TOKEN_MIME)) return;
                // A scene dropped on a card is not for this zone; the window adds it.
                if (StageManager.sceneFromDrop(event.dataTransfer.getData('text/plain'))) {
                    zone.classList.remove('is-over');
                    return;
                }
                event.preventDefault();
                zone.classList.remove('is-over');
                await this._dropPeople(event, zone.dataset.stageDrop, zone.dataset.levelId || null);
            });
        }

        // A card folded to its title bar has no zone to drop on, so its title bar takes the drop (the scene's start
        // level) and, held over for a moment, opens the card so the lane can be picked. Only people: a token moves
        // within its own scene and a card is reordered by its grip.
        for (const card of root.querySelectorAll('[data-stage-id]')) {
            const head = card.querySelector('[data-stage-head]');
            if (!head) continue;
            const folded = () => card.classList.contains('is-collapsed');
            const forPeople = (event) => !this._reordering
                && !event.dataTransfer.types.includes(STAGE_MIME) && !event.dataTransfer.types.includes(TOKEN_MIME);
            const settle = () => {
                clearTimeout(card._openTimer);
                card._openTimer = null;
                head.classList.remove('is-drop-head');
            };
            head.addEventListener('dragover', (event) => {
                if (!folded() || !forPeople(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                head.classList.add('is-drop-head');
                card._openTimer ??= setTimeout(() => {
                    card._openTimer = null;
                    if (head.classList.contains('is-drop-head')) this._applyCollapsed(card, false);
                }, 600);
            });
            head.addEventListener('dragleave', (event) => {
                if (!head.contains(event.relatedTarget)) settle();
            });
            head.addEventListener('drop', async (event) => {
                if (!folded() || !forPeople(event)) return;
                settle();
                // A scene dropped here is for the window, which adds it.
                if (StageManager.sceneFromDrop(event.dataTransfer.getData('text/plain'))) return;
                event.preventDefault();
                await this._dropPeople(event, card.dataset.stageId, null);
            });
        }
    }

    /** People dropped on a scene, or on one of its levels: a player chip, or a player or character from the sidebar. */
    async _dropPeople(event, sceneId, levelId) {
        this._dragging = false;
        const users = StageManager.usersFromDrop(event.dataTransfer.getData('text/plain'));
        if (!users.length) {
            notify('Drop a player chip here, or a player or a character from the sidebar.');
            return;
        }
        try {
            for (const user of users) await StageManager.moveUser(user.id, sceneId, levelId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    // ==============================================================
    // ===== FOLDING CARDS ==========================================
    // ==============================================================

    /**
     * Fold or open one card, in the page and in what this GM remembers. The page is changed in place rather than
     * redrawn, so it works mid-drag (the title bar opens a folded card while a chip is held over it).
     */
    _applyCollapsed(card, collapsed) {
        this._paintCollapsed(card, collapsed);
        void this._rememberCollapsed({ [card.dataset.stageId]: collapsed });
    }

    /** The page half of folding: the class that hides the body, and the chevron that says which way it goes. */
    _paintCollapsed(card, collapsed) {
        card.classList.toggle('is-collapsed', collapsed);
        const button = card.querySelector('[data-stage-chevron]');
        button?.querySelector('i')?.setAttribute('class', `fa-solid ${collapsed ? 'fa-chevron-right' : 'fa-chevron-down'}`);
        button?.setAttribute('data-tooltip', collapsed ? 'Show who is here' : 'Fold to the title bar');
    }

    /** Keep what the GM chose, for the scenes that still exist: a deleted scene's entry would only sit there. */
    async _rememberCollapsed(choices) {
        const kept = Object.fromEntries(Object.entries(game.settings.get(MODULE.ID, 'stageCollapsed') ?? {}).filter(([id]) => game.scenes.has(id)));
        await game.settings.set(MODULE.ID, 'stageCollapsed', { ...kept, ...choices });
    }

    _toggleCollapse(sceneId) {
        const card = this.element?.querySelector(`[data-stage-id="${CSS.escape(sceneId ?? '')}"]`);
        if (card) this._applyCollapsed(card, !card.classList.contains('is-collapsed'));
    }

    /** Fold or open every card the panel is showing (a set filter limits it to that set's). */
    _setAllCollapsed(collapsed) {
        const cards = [...(this.element?.querySelectorAll('[data-stage-id]') ?? [])];
        for (const card of cards) this._paintCollapsed(card, collapsed);
        void this._rememberCollapsed(Object.fromEntries(cards.map((card) => [card.dataset.stageId, collapsed])));
    }

    /** A deployed token was pressed: go to it. */
    async _focusToken(sceneId, tokenId) {
        if (!sceneId || !tokenId) return;
        try {
            await StageManager.focusToken(sceneId, tokenId);
        } catch (error) {
            notify(error.message);
        }
    }

    /** The dropdown picks which set the panel shows. */
    _bindSets(root) {
        root.querySelector('[data-stage-set-select]')?.addEventListener('change', (event) => this._pickSet(event.currentTarget.value));
    }

    // ==============================================================
    // ===== ACTIONS ================================================
    // ==============================================================

    /** Show one set, or every scene (a falsy id). */
    _pickSet(setId) {
        this._setFilter = setId || null;
        this.render();
    }

    /** Ask for a name, make the set and show it. Cancelling leaves the dropdown where it was. */
    async _newSet() {
        const name = await this._askSetName('New Set', '');
        if (name) {
            try {
                this._setFilter = await StageManager.createSet(name);
            } catch (error) {
                notify(error.message);
            }
        }
        this.render();
    }

    /** A one-field dialog for a set's name. Resolves to the trimmed name, or null when cancelled or left empty. */
    async _askSetName(title, current) {
        const esc = foundry.utils.escapeHTML;
        const { action, value } = await DialogAPI.prompt({
            title,
            content: ({ value: previous }) => `<input type="text" class="blacksmith-input" name="set-name" placeholder="Set name" value="${esc(previous ?? current)}" maxlength="40">`,
            submitLabel: 'Save',
            focusSelector: '[name="set-name"]',
            getValue: (root) => root.elements['set-name']?.value?.trim() ?? '',
            validate: (name) => name ? null : 'Enter a set name.'
        });
        return action === DialogAPI.ACTIONS.SUBMIT ? (value || null) : null;
    }

    /** The "..." beside the dropdown: rename or delete the set being shown. */
    _openSetMenu(event, target) {
        const set = StageManager.sets().find((s) => s.id === this._setFilter);
        const items = [{ name: 'New Set', icon: 'fa-solid fa-plus', onClick: () => this._newSet() }];
        // Rename and delete act on the set being shown, so they are only there when one is.
        if (set) {
            items.push(
                { separator: true },
                { name: 'Rename set', icon: 'fa-solid fa-pen', onClick: () => this._renameSet(set) },
                { name: 'Delete set', icon: 'fa-solid fa-trash', description: 'The scenes themselves are not deleted', onClick: () => this._deleteSet(set) }
            );
        }
        const rect = target?.getBoundingClientRect?.();
        MenuBar.showMenubarContextMenu(items, rect ? rect.left : event.clientX, rect ? rect.bottom + 4 : event.clientY);
    }

    async _renameSet(set) {
        const name = await this._askSetName('Rename Set', set.name);
        if (name && name !== set.name) {
            try {
                await StageManager.renameSet(set.id, name);
            } catch (error) {
                notify(error.message);
            }
        }
        this.render();
    }

    async _deleteSet(set) {
        const confirmed = await DialogAPI.confirm({
            title: 'Delete Set',
            content: `<p>Delete the set "${foundry.utils.escapeHTML(set.name)}"? The scenes in it are not deleted.</p>`,
            confirmLabel: 'Delete',
            confirmIcon: 'fa-solid fa-trash',
            destructive: true
        });
        if (!confirmed) return;
        await StageManager.deleteSet(set.id);
        this._setFilter = null;
        this.render();
    }

    async _toggleFavorite(sceneId, favorite) {
        try {
            await StageManager.setFavorite(sceneId, favorite);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    async _toggleInSet(setId, sceneId, member) {
        try {
            await StageManager.setInSet(setId, sceneId, member);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** Put the dragged card before or after the target, and save the new order of every card on screen. */
    async _reorder(root, draggedId, targetId, after) {
        if (!draggedId || draggedId === targetId) return;
        const ids = [...root.querySelectorAll('[data-stage-id]')].map((card) => card.dataset.stageId).filter((id) => id !== draggedId);
        const at = ids.indexOf(targetId);
        if (at < 0) return;
        ids.splice(after ? at + 1 : at, 0, draggedId);
        try {
            await StageManager.setOrder(ids);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    _view(sceneId, levelId = null) {
        if (sceneId) StageManager.viewStage(sceneId, levelId || null);
    }

    async _activate(sceneId) {
        if (!sceneId) return;
        try {
            // Activating a scene while lobby mode is on pulls everyone out of the lobby and leaves the mode on, so a player
            // who reloads goes straight back to it. The GM decides which they meant. The lobby scene itself conflicts with
            // nothing, so it is activated without asking.
            if (StageManager.lobbyOn() && StageManager.lobbyScene()?.id !== sceneId && !game.scenes.get(sceneId)?.active) {
                // Escape and the title-bar close resolve `close`, and Cancel resolves `cancel`; only a pressed choice is a value.
                const { action, value: choice } = await DialogAPI.wait({
                    title: 'Lobby Mode',
                    content: '<p>Lobby Mode is on. What do you want to do?</p>',
                    buttons: [
                        { action: 'off', label: 'Turn off lobby mode and activate', icon: 'fa-solid fa-toggle-off' },
                        { action: 'view', label: 'Leave on lobby mode and view', icon: 'fa-solid fa-eye' },
                        { action: 'cancel', label: 'Cancel', icon: 'fa-solid fa-xmark', default: true }
                    ],
                    modal: true
                });
                if (action !== DialogAPI.ACTIONS.SUBMIT) return;
                if (choice === 'view') {
                    StageManager.viewStage(sceneId);
                    return;
                }
                if (choice !== 'off') return;
                await StageManager.setLobby(false, { release: false });
            }
            await StageManager.activateStage(sceneId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** Open the scene's own configuration sheet. It does not change where anyone is looking. */
    _edit(sceneId) {
        game.scenes.get(sceneId)?.sheet?.render(true);
    }

    async _deployOne(sceneId, actorId) {
        if (!sceneId || !actorId) return;
        try {
            await StageManager.deployActor(sceneId, actorId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    async _deployAll(sceneId) {
        if (!sceneId) return;
        try {
            await StageManager.deployPartyTo(sceneId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /**
     * Add a dropped scene to the panel, and to the set being shown when there is one. A scene that already has a card
     * and is already in that set is left alone and said so.
     */
    async _addScene(scene) {
        const name = scene.name;
        const set = StageManager.sets().find((s) => s.id === this._setFilter);
        const onPanel = StageManager.stages().some((stage) => stage.id === scene.id);
        if (onPanel && (!set || set.scenes.includes(scene.id))) {
            notify(set ? `${name} is already in ${set.name}.` : `${name} is already on the panel.`, { icon: 'fa-solid fa-circle-info' });
            return;
        }
        try {
            if (set) await StageManager.setInSet(set.id, scene.id, true);
            else await StageManager.addStage(scene.id);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    async _remove(sceneId) {
        if (sceneId) await StageManager.removeStage(sceneId);
        this.render();
    }

    async _release(userId) {
        if (userId) await StageManager.releaseUser(userId);
        this.render();
    }

    async _returnAll() {
        const confirmed = await DialogAPI.confirm({
            title: 'Return Everyone',
            content: '<p>Clear every hold and send every connected player to the active scene?</p>',
            confirmLabel: 'Return Everyone',
            confirmIcon: 'fa-solid fa-arrow-rotate-left',
            modal: true
        });
        if (!confirmed) return;
        await StageManager.returnEveryone();
        this.render();
    }

    /** Mark a person away, or back when they already are. A GM may do it for anyone. */
    async _toggleAway(userId) {
        if (!userId) return;
        try {
            if (AwayManager.isAway(userId)) await AwayManager.clear(userId);
            else await AwayManager.set(userId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** The "..." on a card: what is done to a scene, in the shared context menu, to keep the card's own buttons few. */
    _openMenu(event, target) {
        const stage = StageManager.stages().find((s) => s.id === target?.dataset?.sceneId);
        if (!stage) return;
        const hearers = stage.people.filter((p) => !p.isGM && p.active).length;
        const sets = StageManager.sets();
        const items = [
            { name: 'Edit scene configuration', icon: 'fa-solid fa-pen', onClick: () => this._edit(stage.id) },
            {
                name: stage.isFavorite ? 'Remove from favorites' : 'Favorite',
                icon: stage.isFavorite ? 'fa-regular fa-heart' : 'fa-solid fa-heart',
                description: stage.isFavorite ? '' : 'Always listed first',
                onClick: () => this._toggleFavorite(stage.id, !stage.isFavorite)
            },
            {
                name: stage.isLobby ? 'Clear the lobby scene' : 'Make this the lobby scene',
                icon: 'fa-solid fa-door-open',
                description: stage.isLobby ? '' : 'Where players land when Lobby Mode is on',
                onClick: () => this._markLobbyScene(stage.id)
            },
            {
                name: 'Deploy Party',
                icon: 'fa-solid fa-user-shield',
                description: stage.tokens.show ? 'Place the party on this scene, choosing a formation' : 'There is no party to deploy',
                disabled: !stage.tokens.show,
                onClick: () => this._deployAll(stage.id)
            },
            {
                name: 'Send a toast to the players here',
                icon: 'fa-solid fa-comment',
                description: hearers ? '' : 'Nobody is connected on this scene',
                disabled: !hearers,
                onClick: () => this._talk(stage.id)
            }
        ];
        // A staircase only makes sense where there is more than one level to connect.
        if (stage.levels.length > 1) {
            items.push({
                name: 'Add stairs...',
                icon: 'fa-solid fa-stairs',
                description: 'A region that moves tokens between levels, both ways',
                onClick: () => this._addStairs(stage.id)
            });
        }
        // Sets: one line each, ticked when the scene is in it. Pressing it joins or leaves.
        if (sets.length) {
            items.push({ separator: true });
            for (const set of sets) {
                const inSet = stage.sets.includes(set.id);
                items.push({
                    name: inSet ? `In ${set.name}` : `Add to ${set.name}`,
                    icon: inSet ? 'fa-solid fa-square-check' : 'fa-regular fa-square',
                    description: inSet ? 'Press to take it out of this set' : '',
                    onClick: () => this._toggleInSet(set.id, stage.id, !inSet)
                });
            }
        }
        // Only a scene the GM put on the panel (by hand, or into a set) that is empty and not active can be taken off it.
        if ((stage.isExtra || stage.sets.length) && !stage.isActive && !stage.people.length) {
            items.push({ separator: true }, { name: 'Remove', icon: 'fa-solid fa-xmark', onClick: () => this._remove(stage.id) });
        }
        const rect = target?.getBoundingClientRect?.();
        MenuBar.showMenubarContextMenu(items, rect ? rect.right : event.clientX, rect ? rect.bottom + 4 : event.clientY);
    }

    /** Ask which levels the stairs connect, then make the region and take the GM to it. */
    async _addStairs(sceneId) {
        const scene = game.scenes.get(sceneId);
        if (!scene) return;
        const esc = foundry.utils.escapeHTML;
        const levels = [...(scene.levels?.sorted ?? [])].reverse();
        const { action, value } = await DialogAPI.prompt({
            title: 'Add Stairs',
            content: () => `<p>Which levels do these stairs connect? A token that steps into them on any of these is offered the others.</p>
                ${levels.map((level) => `<label class="blacksmith-stage-stairs-level"><input type="checkbox" name="stairs-level" value="${esc(level.id)}" checked> ${esc(level.name)}</label>`).join('')}`,
            submitLabel: 'Add Stairs',
            getValue: (root) => [...root.querySelectorAll('input[name="stairs-level"]:checked')].map((box) => box.value),
            validate: (ids) => (ids.length >= 2 ? null : 'Choose at least two levels.')
        });
        if (action !== DialogAPI.ACTIONS.SUBMIT) return;
        try {
            // The region is made where the GM is looking, so go there first when it is another scene.
            if (canvas.scene?.id !== scene.id) await scene.view();
            await StairsManager.create(scene, value);
            notify('Stairs added. Drag them where they belong with the region tools.', { icon: 'fa-solid fa-stairs' });
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** The warning badge: list what is wrong, and open the region that has it. */
    _openStairsProblems(event, target) {
        const scene = game.scenes.get(target?.dataset?.sceneId);
        const problems = StairsManager.problems(scene);
        if (!problems.length) return;
        const open = (regionId) => scene.regions.get(regionId)?.sheet?.render(true);
        if (problems.length === 1) {
            open(problems[0].regionId);
            return;
        }
        const items = problems.map((problem) => ({
            name: problem.name,
            icon: 'fa-solid fa-stairs',
            description: problem.message,
            onClick: () => open(problem.regionId)
        }));
        const rect = target?.getBoundingClientRect?.();
        MenuBar.showMenubarContextMenu(items, rect ? rect.left : event.clientX, rect ? rect.bottom + 4 : event.clientY);
    }

    /** Mark this stage as the lobby scene, or clear it when it already is. */
    async _markLobbyScene(sceneId) {
        if (!sceneId) return;
        try {
            await StageManager.setLobbyScene(StageManager.lobbyScene()?.id === sceneId ? null : sceneId);
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /**
     * Open Send Toast with the connected players on this stage ticked. The toast system does the rest: the look, the
     * sound, the size and the delivery.
     */
    async _talk(sceneId) {
        if (!sceneId) return;
        const recipients = StageManager.talkRecipients(sceneId);
        if (!recipients.length) {
            notify('Nobody is connected on this scene to send a toast to.');
            return;
        }
        await openToastSendWindow({ recipients });
    }

    async _toggleLobby() {
        try {
            await StageManager.setLobby(!StageManager.lobbyOn());
            const lobby = StageManager.lobbyScene();
            // A player's client is only sent the scenes their Permissions allow, so a GM-only lobby scene cannot be reached.
            if (StageManager.lobbyOn() && (lobby?.ownership?.default ?? 0) < CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER) {
                notify(`${lobby.name} is GM only, so players cannot be sent there. Set its Permissions to All Players.`);
            }
        } catch (error) {
            notify(error.message);
        }
        this.render();
    }

    /** Open the window, reusing the instance if it is already up. */
    static open() {
        if (!game.user?.isGM && !StageManager.playerScenes().length) {
            notify('There are no scenes you can go to yet.');
            return null;
        }
        StageWindow._ref ??= new StageWindow();
        StageWindow._ref.render(true);
        // Remembered per user, so a reload reopens it (see manager-tool-windows.js).
        void setToolWindowState('stage', true);
        return StageWindow._ref;
    }
}

/**
 * Called from `blacksmith.js` once the window registry exists, as the rest window does, rather than at import time.
 */
export function registerStageWindow() {
    registerWindow(APP_ID, {
        moduleId: MODULE.ID,
        title: 'Stage Manager',
        open: () => StageWindow.open()
    });

    MenuBar.registerMenubarTool(TOOL_ID, {
        icon: 'fa-solid fa-masks-theater',
        name: TOOL_ID,
        title: null,
        tooltip: () => (game.user.isGM ? 'Stage Manager: who is on which scene' : 'Scenes you can go to'),
        onClick: () => StageWindow.open(),
        zone: 'left',
        group: 'general',
        order: 210,
        moduleId: MODULE.ID,
        gmOnly: false,
        leaderOnly: false,
        // A player gets it only when there is a scene they may use. A GM always does.
        visible: () => game.user.isGM || StageManager.playerScenes().length > 0
    });

    // A player's permissions on a scene are a change nothing else redraws the menubar for, so the icon follows them.
    if (!game.user.isGM) {
        let timer = null;
        for (const name of ['createScene', 'updateScene', 'deleteScene']) {
            HookManager.registerHook({
                name,
                description: `Stage manager: show or hide the player's icon when scene permissions change (${name})`,
                context: 'stage-manager-icon',
                priority: 5,
                callback: () => {
                    // --- BEGIN - HOOKMANAGER CALLBACK ---
                    clearTimeout(timer);
                    timer = setTimeout(() => MenuBar.renderMenubar(true), 300);
                    // --- END - HOOKMANAGER CALLBACK ---
                }
            });
        }
    }
}

export { APP_ID as STAGE_WINDOW_ID };
