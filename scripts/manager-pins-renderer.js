// ==================================================================
// ===== PINS-RENDERER – Visual rendering of pins on canvas ========
// ==================================================================
// Pure DOM approach: All pins rendered as HTML divs (circle + icon)
// ==================================================================

import { MODULE } from './const.js';
import { postConsoleAndNotification, getSettingSafely } from './api-core.js';
import { UIContextMenu } from './ui-context-menu.js';
import {
    PIN_ACCESS_ICONS,
    PIN_ACCESS_SUBMENU_ICON,
    PIN_VISIBILITY_ICONS,
    pinIconTag
} from './manager-pins-permission-icons.js';
import { normalizeBlacksmithAccess, normalizeBlacksmithVisibility, normalizePinRotation } from './manager-pins-schema.js';
import { PinCallout } from './utility-pin-callout.js';

/** @typedef {import('./manager-pins.js').PinData} PinData */

/** Border + GM-indicator stroke color; blank / missing uses white */
function _resolvePinStrokeColor(style) {
    const raw = style?.stroke;
    if (raw == null) return '#ffffff';
    const s = String(raw).trim();
    return s === '' ? '#ffffff' : s;
}

function _getPinBaseAlpha(pinData) {
    return typeof pinData?.style?.alpha === 'number' ? pinData.style.alpha : 1;
}

function _getPinVisibilityMode(pinData) {
    return normalizeBlacksmithVisibility(pinData?.config?.blacksmithVisibility);
}

function _getPinAccessMode(pinData) {
    return normalizeBlacksmithAccess(pinData?.config?.blacksmithAccess);
}

/** Pin editing GM-only — ownership default NONE (strict GM-only document access on pin). */
function _isPinGmOnlyAccess(pinData) {
    const NONE = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
    const rawDefault = pinData?.ownership?.default;
    if (typeof rawDefault !== 'number') return false;
    return rawDefault <= NONE;
}

/** GM preview: hidden-from-players pins stay on map at half opacity (players do not see them). */
function _isPinHiddenFromPlayers(pinData) {
    return _getPinVisibilityMode(pinData) === 'hidden';
}

function _getPinDisplayOpacity(pinData) {
    const baseAlpha = _getPinBaseAlpha(pinData);
    if (game.user?.isGM && _isPinHiddenFromPlayers(pinData)) {
        return Math.max(0, Math.min(1, baseAlpha * 0.5));
    }
    return baseAlpha;
}

/**
 * PinDOMElement - Manages complete pin DOM elements (circle + icon)
 * Pure DOM approach: Single div contains both circle (CSS) and icon (Font Awesome or image)
 */
class PinDOMElement {
    static _pins = new Map(); // pinId -> HTMLElement
    static _container = null; // Container div for all pins
    static _updateThrottle = null;
    static _isInitialized = false;
    static _hookIds = []; // Store { name, id } records for cleanup
    static _resizeListener = null; // Store resize listener for cleanup
    static _sceneLoadTimeout = null;
    static _reusablePoint = null; // Reusable PIXI.Point to avoid allocations (for coordinate conversion)
    static _reusableDragPoint = null; // Reusable PIXI.Point for drag operations
    static _selectedPinId = null; // The one selected pin (single-click); keyboard commands act on it
    static _selectedCanEdit = false; // Whether this user may edit/delete the selected pin (the test behind the menu's Configure and Delete)
    static _selectedCanRotate = false; // Whether Shift + wheel turns the selected pin: editable, and its type declares `rotatable`
    static _rotation = null; // { pinId, start, value, accumulated, timer, committing }: a turn in progress, shown at once and saved once
    static _wheelListener = null; // Document capture listener: Shift + wheel turns the selected pin
    static ROTATE_STEP_DEGREES = 15; // One wheel notch: Foundry's own rotation snap
    static ROTATE_WHEEL_UNIT = 100; // Wheel delta that makes one notch: a mouse notch is 100, a trackpad adds up to it
    static ROTATE_COMMIT_MS = 400; // Quiet time after the last notch before the turn is saved
    static _lastDeleted = null; // { pin, sceneId, time } -- the last pin a GM deleted, for Ctrl+Z
    static UNDO_DELETE_MS = 60000;
    static _clipboard = null; // { pin } -- the copied pin's data, for Ctrl+V; per session, lost on reload
    static _pointer = { x: 0, y: 0, overBoard: false }; // Last pointer position, so a paste lands under the mouse
    static _pointerMoveListener = null;
    static _pointerDownListener = null; // Document capture listener: a press outside any pin deselects
    static _keyDownListener = null; // Document capture listener: keyboard commands for the selected pin
    static _targetRecheckTimeout = null;
    static _lastClick = { pinId: null, time: 0 }; // Double-click detection: previous click on a pin
    static DOUBLE_CLICK_MS = 300;
    static _rootVarCache = new Map(); // CSS custom property name -> trimmed :root value; cleared each updateAllPositions pass
    static _layout = new Map(); // pinId -> { x, y, zoomDetail }: screen center and tier from the last updatePosition
    static _clusters = new Map(); // member key (sorted pin ids) -> cluster badge element
    static _live = new Map(); // pinId -> { x, y, draggable }: a client-local display position in scene units; never saved, never sent
    static _draggingPins = new Set(); // pin ids a user is dragging right now; a live position for one is ignored
    static _livePending = new Set(); // pin ids moved since the last frame, flushed together
    static _liveFrame = null; // requestAnimationFrame handle for that flush

    /**
     * Read a `:root` CSS custom property, cached. Reading computed style inside the per-pin loop, after the
     * previous pin's style writes, forces a style recalc per pin per frame; this reads each variable once per
     * pass instead. `updateAllPositions` clears the cache so a theme change is picked up on the next pan.
     * @param {string} name - e.g. `--blacksmith-pin-icon-size-ratio`
     * @returns {string} The trimmed value, or '' when unavailable
     * @private
     */
    static _rootVar(name) {
        if (this._rootVarCache.has(name)) return this._rootVarCache.get(name);
        const value = typeof document !== 'undefined'
            ? getComputedStyle(document.documentElement).getPropertyValue(name).trim()
            : '';
        this._rootVarCache.set(name, value);
        return value;
    }

    /**
     * Initialize the DOM pin system and hooks
     */
    static initialize() {
        if (this._isInitialized) return;
        
        // Create container div for all pins (styles in pins.css)
        const container = document.createElement('div');
        container.id = 'blacksmith-pins-overlay';
        container.className = 'blacksmith-pins-overlay';
        
        // Find the canvas app element and insert after it (or at end of body)
        const canvasApp = document.getElementById('board') || document.querySelector('#board');
        if (canvasApp && canvasApp.parentElement) {
            // Insert after canvas app
            canvasApp.parentElement.insertBefore(container, canvasApp.nextSibling);
        } else {
            // Fallback: append to body
            document.body.appendChild(container);
        }
        this._container = container;

        // Hook into canvas pan to update positions (store hook IDs for cleanup)
        this._hookIds.push({
            name: 'canvasPan',
            id: Hooks.on('canvasPan', () => {
                this._scheduleUpdate();
            })
        });
        
        this._hookIds.push({
            name: 'updateScene',
            id: Hooks.on('updateScene', () => {
                // When scene changes, load pins for the new scene
                this._scheduleSceneLoad();
            })
        });
        
        this._hookIds.push({
            name: 'canvasReady',
            id: Hooks.on('canvasReady', () => {
                // When canvas becomes ready, load pins for current scene and update positions
                this._scheduleSceneLoad();
            })
        });

        // A deleted document may be what a pin points at: re-check the broken-link glyphs once things settle.
        // Chat messages are excluded, since clearing the log would re-check every pin for nothing.
        const documentNames = new Set([...(CONST.WORLD_DOCUMENT_TYPES ?? []), 'JournalEntryPage']);
        documentNames.delete('ChatMessage');
        const scheduleTargetRecheck = () => {
            clearTimeout(this._targetRecheckTimeout);
            this._targetRecheckTimeout = setTimeout(() => PinRenderer.refreshTargetStatus(), 150);
        };
        for (const name of documentNames) {
            this._hookIds.push({ name: `delete${name}`, id: Hooks.on(`delete${name}`, scheduleTargetRecheck) });
        }
        
        // Update on window resize (store listener for cleanup)
        this._resizeListener = () => this._scheduleUpdate();
        window.addEventListener('resize', this._resizeListener);

        // Selection: a press anywhere outside a pin deselects; keys act on the selected pin.
        // Capture phase on document, so a handled key never reaches Foundry's own (window, bubble) keybindings.
        this._pointerDownListener = (e) => this._onDocumentPointerDown(e);
        this._keyDownListener = (e) => this._onDocumentKeyDown(e);
        document.addEventListener('pointerdown', this._pointerDownListener, true);
        document.addEventListener('keydown', this._keyDownListener, true);
        this._wheelListener = (e) => this._onDocumentWheel(e);
        document.addEventListener('wheel', this._wheelListener, { capture: true, passive: false });
        this._pointerMoveListener = (e) => {
            const pointer = this._pointer;
            pointer.x = e.clientX;
            pointer.y = e.clientY;
            pointer.overBoard = !!e.target?.closest?.('#board, .blacksmith-pin');
        };
        document.addEventListener('pointermove', this._pointerMoveListener, { capture: true, passive: true });

        // Initialize reusable PIXI.Point for coordinate conversion
        this._reusablePoint = new PIXI.Point(0, 0);
        this._reusableDragPoint = new PIXI.Point(0, 0);
        
        this._isInitialized = true;
    }

    /**
     * Convert scene coordinates to screen pixels
     * @param {number} sceneX
     * @param {number} sceneY
     * @returns {{x: number, y: number}}
     */
    static _sceneToScreen(sceneX, sceneY) {
        if (!canvas?.ready || !canvas?.stage) {
            return { x: 0, y: 0 };
        }

        try {
            // Get canvas element - Foundry uses canvas.app.renderer.view or canvas.app.canvas
            const canvasElement = canvas.app?.renderer?.view || canvas.app?.canvas || canvas.canvas;
            if (!canvasElement) {
                return { x: 0, y: 0 };
            }
            
            const canvasRect = canvasElement.getBoundingClientRect();
            const stage = canvas.stage;
            
            // Reuse PIXI.Point to avoid allocations (performance optimization)
            if (!this._reusablePoint) {
                this._reusablePoint = new PIXI.Point(0, 0);
            }
            this._reusablePoint.set(sceneX, sceneY);
            const globalPoint = stage.toGlobal(this._reusablePoint);
            
            // globalPoint is in screen coordinates relative to the stage container
            // Add the canvas element's position to get absolute screen coordinates
            const screenX = globalPoint.x + canvasRect.left;
            const screenY = globalPoint.y + canvasRect.top;
            
            return { x: screenX, y: screenY };
        } catch (err) {
            // Canvas not fully initialized, return default position
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error converting scene to screen', err?.message || String(err), false, false);
            return { x: 0, y: 0 };
        }
    }


    /**
     * Schedule a throttled update of all pin positions
     */
    static _scheduleUpdate() {
        if (this._updateThrottle || !this._isInitialized) return;
        
        this._updateThrottle = requestAnimationFrame(() => {
            this.updateAllPositions();
            this._updateThrottle = null;
        });
    }

    /**
     * Schedule loading pins for the current scene
     * Note: PinRenderer is defined later in this file, so we reference it directly
     * @private
     */
    static _scheduleSceneLoad() {
        // Use a small delay to ensure scene is fully activated
        if (this._sceneLoadTimeout != null) clearTimeout(this._sceneLoadTimeout);
        this._sceneLoadTimeout = setTimeout(async () => {
            this._sceneLoadTimeout = null;
            if (!this._isInitialized) return;
            if (!canvas?.scene) return;
            
            try {
                const { PinManager } = await import('./manager-pins.js');
                const pins = PinManager.list({ sceneId: canvas.scene.id });
                
                // PinRenderer is in the same file, reference it directly
                if (pins.length > 0) {
                    await PinRenderer.loadScenePins(canvas.scene.id, pins);
                } else {
                    // No pins, but clear any existing ones
                    PinRenderer.clear();
                }
            } catch (err) {
                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error loading scene pins on scene change', err?.message || String(err), false, false);
            }
        }, 200);
    }

    /**
     * Calculate pin position and size - unified function used for both creation and updates
     * @param {HTMLElement} pinElement - The pin DOM element
     * @param {PinData} pinData - Pin data
     * @returns {{ left: number, top: number, width: number, height: number, iconSizeScreen: number, screen: {x: number, y: number}, scale: number, zoomDetail: 'full'|'compact'|'dot' }}
     *   `scale` is the effective scale: the zoom, raised in the compact and dot tiers to the scale at which the
     *   pin would be the minimum size, so stroke, glyphs and text size as they would for a minimum-size pin.
     * @private
     */
    static _calculatePinPosition(pinElement, pinData) {
        // UNIFIED CALCULATION - Used by create, pan, zoom, and drag
        // Convert scene coordinates to screen coordinates. A live position, when one is set, stands
        // in for the stored x/y; it is what keeps a pan or zoom from snapping a moving pin back.
        const live = this._live.get(pinData.id);
        const screen = this._sceneToScreen(live?.x ?? pinData.x, live?.y ?? pinData.y);
        const zoom = canvas.stage.scale.x;
        const pinWScene = pinData.size.w;
        const pinHScene = pinData.size.h;

        // Zoom detail: below the minimum screen size a pin stops shrinking (compact), and below the dot
        // threshold it becomes a dot. The tier is chosen from the size the pin would naturally be.
        const { zoomDetail, scale } = this._zoomDetailFor(Math.min(pinWScene, pinHScene), zoom);
        let pinWScreen = pinWScene * scale;
        let pinHScreen = pinHScene * scale;
        if (zoomDetail === 'dot') {
            pinWScreen = pinHScreen = this._rootPx('--blacksmith-pin-dot-size', 10);
        }

        // Icon size is based on the smaller dimension so it fits within non-square pins
        const ratioStr = this._rootVar('--blacksmith-pin-icon-size-ratio');
        const iconRatio = (parseFloat(ratioStr) || 0.6);
        const iconSizeScreen = Math.min(pinWScreen, pinHScreen) * iconRatio;

        // Center pin on screen coordinates
        const left = Math.round(screen.x - pinWScreen / 2);
        const top = Math.round(screen.y - pinHScreen / 2);

        return { left, top, width: pinWScreen, height: pinHScreen, iconSizeScreen, screen, scale, zoomDetail };
    }

    /**
     * Choose a pin's zoom-detail tier from the size it would naturally be on screen.
     * `--blacksmith-pin-min-screen-size: 0` turns the feature off: every pin is `full` at the true zoom.
     * @param {number} sceneSize - The pin's shorter side, in scene units
     * @param {number} zoom - `canvas.stage.scale.x`
     * @returns {{ zoomDetail: 'full'|'compact'|'dot', scale: number }} The tier and the effective scale
     * @private
     */
    static _zoomDetailFor(sceneSize, zoom) {
        const minPx = this._rootPx('--blacksmith-pin-min-screen-size', 24);
        const natural = sceneSize * zoom;
        if (!(minPx > 0) || !(sceneSize > 0) || natural >= minPx) return { zoomDetail: 'full', scale: zoom };
        const dotThreshold = this._rootPx('--blacksmith-pin-dot-threshold', 12);
        return {
            zoomDetail: natural < dotThreshold ? 'dot' : 'compact',
            scale: minPx / sceneSize
        };
    }

    /**
     * A `:root` length variable in px, cached through `_rootVar`.
     * @param {string} name
     * @param {number} fallback - Used when the variable is missing or unparseable
     * @returns {number}
     * @private
     */
    static _rootPx(name, fallback) {
        const n = parseFloat(this._rootVar(name));
        return Number.isFinite(n) ? n : fallback;
    }

    /** Pin-editing corner glyph (GMs only): GM-only (`user-shield`) or Owner (`user-pen`). Not pin visibility. */
    static _ensureGmIndicator(pinElement) {
        let el = pinElement.querySelector('.blacksmith-pin-gm-indicator');
        if (!el) {
            el = document.createElement('span');
            el.className = 'blacksmith-pin-gm-indicator';
            el.setAttribute('aria-hidden', 'true');
            const i = document.createElement('i');
            el.appendChild(i);
            pinElement.appendChild(el);
            el.hidden = true;
        }
        return el;
    }

    /**
     * Show or clear the broken-link glyph. The explanation is a tooltip on the pin itself because the glyph
     * ignores the pointer, like the pin-editing glyph beside it.
     * @param {HTMLElement} pinElement
     * @param {boolean} broken
     */
    static _setBrokenIndicator(pinElement, broken) {
        const text = 'What this pin points to no longer exists';
        let el = pinElement.querySelector('.blacksmith-pin-broken-indicator');
        if (!broken) {
            el?.remove();
            delete pinElement.dataset.targetBroken;
            if (pinElement.dataset.tooltip === text) delete pinElement.dataset.tooltip;
            return;
        }
        pinElement.dataset.targetBroken = 'true';
        pinElement.dataset.tooltip = text;
        if (!el) {
            el = document.createElement('span');
            el.className = 'blacksmith-pin-broken-indicator';
            el.setAttribute('aria-hidden', 'true');
            el.innerHTML = '<i class="fa-solid fa-link-slash"></i>';
            pinElement.appendChild(el);
        }
    }

    /**
     * Create or update a pin DOM element
     * @param {string} pinId
     * @param {PinData} pinData
     */
    static createOrUpdatePin(pinId, pinData) {
        if (!this._isInitialized) this.initialize();
        
        let pinElement = this._pins.get(pinId);
        const { image, iconText, size, style = {} } = pinData;
        
        // Create new pin element if doesn't exist (base styles in pins.css)
        if (!pinElement) {
            pinElement = document.createElement('div');
            pinElement.className = 'blacksmith-pin';
            pinElement.dataset.pinId = pinId;
            // Start with correct opacity (will be positioned immediately)
            pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
            
            // Set up event listeners
            this._setupEventListeners(pinElement, pinData);
            
            this._container.appendChild(pinElement);
            this._pins.set(pinId, pinElement);
        } else {
            // Existing pin - keep visible, will update position smoothly
        }

        // Apply stack order (z-index); existing pins without order field default to 0
        pinElement.style.zIndex = String(typeof pinData.order === 'number' ? pinData.order : 0);

        // Update pin shape
        const shape = pinData.shape || 'circle';
        pinElement.dataset.shape = shape;
        pinElement.dataset.pinType = pinData.type || 'default';
        this._showRotation(pinId, pinElement, pinData.rotation);
        if (pinData.moduleId) {
            pinElement.dataset.moduleId = pinData.moduleId;
        } else {
            delete pinElement.dataset.moduleId;
        }
        
        // Update text layout for CSS
        const textLayout = pinData.textLayout || 'under';
        pinElement.dataset.textLayout = textLayout;
        
        // Update pin styling (background and border)
        // Support hex colors (#000000), RGBA (rgba(0, 0, 0, 0.5)), rgb, hsl, named colors, etc.
        // CSS natively accepts all these formats
        const fillColor = style?.fill || '#000000';
        const strokeColor = _resolvePinStrokeColor(style);
        const strokeWidth = typeof style?.strokeWidth === 'number' ? style.strokeWidth : 2;
        const alpha = typeof style?.alpha === 'number' ? style.alpha : 1;
        
        // Apply colors - CSS supports: hex, rgb, rgba, hsl, hsla, named colors
        // For 'none' shape, don't apply background or border (icon only)
        if (shape !== 'none') {
            pinElement.style.backgroundColor = fillColor;
            pinElement.style.border = `${strokeWidth}px solid ${strokeColor}`;
            pinElement.style.setProperty('--pin-stroke-color', strokeColor);
        } else {
            pinElement.style.backgroundColor = 'transparent';
            pinElement.style.border = 'none';
            pinElement.style.setProperty('--pin-stroke-color', strokeColor);
        }
        // Set for every shape: a zoomed-out pin draws as a dot in its fill, even one with no shape
        pinElement.style.setProperty('--pin-fill-color', fillColor);
        
        // Add drop shadow via data attribute (default: true, controlled by CSS)
        if (pinData.dropShadow === false) {
            pinElement.dataset.noShadow = 'true';
        } else {
            delete pinElement.dataset.noShadow;
        }
        
        // Apply opacity - if color already has alpha (RGBA/HSLA), this multiplies with it
        // Example: rgba(255, 0, 0, 0.5) + opacity: 0.9 = final alpha of 0.45
        // To use RGBA alpha only, set style.alpha to 1.0
        pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
        
        // Update icon content (base styles in pins.css)
        // Get existing icon element and check current type
        let iconElement = pinElement.querySelector('.blacksmith-pin-icon');
        const currentIconType = iconElement?.dataset.iconType; // 'fa', 'image', or undefined
        
        // Determine new icon type (iconText takes precedence over image)
        const isFontAwesome = this._isFontAwesomeIcon(image);
        const newIconType = iconText && String(iconText).trim()
            ? 'text'
            : image
                ? (isFontAwesome ? 'fa' : 'image')
                : 'none';
        
        // If icon type changed, rebuild the icon element to avoid stale state
        const iconTypeChanged = currentIconType && currentIconType !== newIconType;
        if (iconTypeChanged && iconElement) {
            // Remove old icon element completely
            iconElement.remove();
            iconElement = null;
        }
        
        // Create new icon element if needed
        if (!iconElement) {
            iconElement = document.createElement('div');
            iconElement.className = 'blacksmith-pin-icon';
            pinElement.appendChild(iconElement);
        }
        
        // Store the new icon type for future comparisons
        if (newIconType !== 'none') {
            iconElement.dataset.iconType = newIconType;
        } else {
            delete iconElement.dataset.iconType;
        }
        
        // Clear all icon-related styles first to ensure clean state
        iconElement.style.color = '';
        iconElement.style.background = '';
        iconElement.style.backgroundImage = '';
        iconElement.style.border = '';
        iconElement.style.borderRadius = '';
        iconElement.style.overflow = '';
        iconElement.style.width = '';
        iconElement.style.height = '';
        iconElement.style.fontSize = '';
        iconElement.innerHTML = '';
        delete iconElement.dataset.imageFit;
        
        // Apply new icon/image/text based on type
        if (newIconType === 'text' && iconText) {
            // Text as pin center content - styled like FA icon (centered, iconColor)
            const textContent = String(iconText).trim();
            iconElement.textContent = textContent;
            const iconColor = pinData.style?.iconColor || '#ffffff';
            iconElement.style.color = iconColor;
            iconElement.style.background = 'none';
            iconElement.style.backgroundImage = 'none';
        } else if (isFontAwesome && image) {
            // Font Awesome icon
            const faClasses = this._extractFontAwesomeClasses(image);
            if (faClasses) {
                iconElement.innerHTML = `<i class="${faClasses}"></i>`;
                const iconColor = pinData.style?.iconColor || '#ffffff';
                iconElement.style.color = iconColor;
                const innerI = iconElement.querySelector('i');
                if (innerI) innerI.style.color = iconColor; // Override CSS .blacksmith-pin-icon[data-icon-type="fa"] i { color }
                iconElement.style.background = 'none';
                iconElement.style.border = 'none';
                iconElement.style.backgroundImage = 'none';
                iconElement.style.width = 'auto';
                iconElement.style.height = 'auto';
            } else {
                // Invalid Font Awesome format, treat as no icon
                iconElement.innerHTML = '';
                iconElement.style.backgroundImage = 'none';
            }
        } else if (image) {
            // Image URL or <img> tag - extract the URL
            const imageUrl = this._extractImageUrl(image);
            if (imageUrl) {
                iconElement.innerHTML = '';
                iconElement.style.backgroundImage = `url(${imageUrl})`;
                const imageFit = pinData.imageFit && ['fill', 'contain', 'cover', 'none', 'scale-down', 'zoom'].includes(pinData.imageFit)
                    ? pinData.imageFit
                    : 'cover';
                iconElement.dataset.imageFit = imageFit;
                if (imageFit === 'zoom') {
                    const zoom = typeof pinData.imageZoom === 'number' && Number.isFinite(pinData.imageZoom)
                        ? Math.max(1, Math.min(2, pinData.imageZoom))
                        : 1;
                    iconElement.style.setProperty('--image-zoom', String(zoom));
                } else {
                    iconElement.style.removeProperty('--image-zoom');
                }
                iconElement.style.color = '';
                iconElement.style.borderRadius = '';
                iconElement.style.overflow = '';
            } else {
                // Couldn't extract image URL, treat as no icon
                iconElement.innerHTML = '';
                iconElement.style.backgroundImage = 'none';
                iconElement.style.color = '';
            }
        } else {
            // No icon
            iconElement.innerHTML = '';
            iconElement.style.backgroundImage = 'none';
            iconElement.style.color = '';
        }
        
        // Update text content and display
        this._updatePinText(pinElement, pinData);
        this._ensureGmIndicator(pinElement);

        // Always try to update position immediately using unified calculation
        if (canvas?.stage && canvas?.app) {
            this.updatePosition(pinId, pinData);
            this._scheduleUpdate(); // a new or moved pin may join or leave a cluster
        } else {
            // Canvas not ready yet - schedule position update with multiple retries
            const tryUpdate = () => {
                if (canvas?.stage && canvas?.app) {
                    this.updatePosition(pinId, pinData);
                } else {
                    const retryCount = (window[`_pin_retry_${pinId}`] || 0) + 1;
                    window[`_pin_retry_${pinId}`] = retryCount;
                    if (retryCount < 10) {
                        setTimeout(tryUpdate, 100);
                    } else {
                        console.warn(`BLACKSMITH | PINS Failed to update position for ${pinId} after 10 retries`);
                    }
                }
            };
            
            requestAnimationFrame(tryUpdate);
            
            Hooks.once('canvasReady', () => {
                setTimeout(() => {
                    this.updatePosition(pinId, pinData);
        }, 100);
            });
        }
    }

    /**
     * Update pin position for a specific pin
     * Uses unified _calculatePinPosition for consistent alignment
     * @param {string} pinId
     * @param {PinData} pinData
     */
    static updatePosition(pinId, pinData) {
        const pinElement = this._pins.get(pinId);
        if (!pinElement || !pinData) {
            console.warn(`BLACKSMITH | PINS updatePosition: Missing pin element or pinData for ${pinId}`);
            return;
        }

        if (!canvas?.stage || !canvas?.app) {
            return;
        }

        try {
            // Use unified calculation function
            const { left, top, width, height, iconSizeScreen, screen, scale, zoomDetail } = this._calculatePinPosition(pinElement, pinData);
            if (pinElement.dataset.zoomDetail !== zoomDetail) pinElement.dataset.zoomDetail = zoomDetail;
            this._layout.set(pinId, { x: screen.x, y: screen.y, zoomDetail });
            const shape = pinData.shape || 'circle';
            const baseStrokeWidth = typeof pinData.style?.strokeWidth === 'number' ? pinData.style.strokeWidth : 2;
            const scaledStrokeWidth = baseStrokeWidth * scale;
            const strokeColor = _resolvePinStrokeColor(pinData.style || {});
            
            // Check if screen coordinates are valid
            if (screen.x === 0 && screen.y === 0 && (pinData.x !== 0 || pinData.y !== 0)) {
                console.warn(`BLACKSMITH | PINS updatePosition: Invalid screen coordinates for ${pinId}`);
            }
            
            // Set position and size
            pinElement.style.left = `${left}px`;
            pinElement.style.top = `${top}px`;
            pinElement.style.width = `${width}px`;
            pinElement.style.height = `${height}px`;
            pinElement.style.setProperty('--pin-size-px', `${width}px`);
            // GM indicator: fixed 16 scene-units converted to screen pixels — scales with zoom, not pin size
            pinElement.style.setProperty('--gm-indicator-size-px', `${Math.round(16 * scale)}px`);
            pinElement.style.setProperty('--pin-stroke-color', strokeColor);
            pinElement.style.setProperty(
                '--pin-stroke-px',
                shape === 'none' ? '0px' : `${Math.max(0, scaledStrokeWidth)}px`
            );

            // Update icon size
            const iconElement = pinElement.querySelector('.blacksmith-pin-icon');
            if (iconElement) {
                const iconType = iconElement.dataset.iconType;
                const isText = iconType === 'text';
                const isFontAwesome = this._isFontAwesomeIcon(pinData.image);
                if (isText && pinData.iconText) {
                    // Text - same sizing as FA icon (scale with pin)
                    iconElement.style.fontSize = `${iconSizeScreen}px`;
                    iconElement.style.width = 'auto';
                    iconElement.style.height = 'auto';
                    iconElement.style.borderRadius = '';
                    iconElement.style.overflow = '';
                } else if (isFontAwesome && pinData.image) {
                    // Font Awesome icon - use fontSize (size controlled dynamically)
                    iconElement.style.fontSize = `${iconSizeScreen}px`;
                    iconElement.style.width = 'auto';
                    iconElement.style.height = 'auto';
                    iconElement.style.borderRadius = ''; // No border radius for Font Awesome
                    iconElement.style.overflow = ''; // No overflow clipping for Font Awesome
                } else if (pinData.image) {
                    // Image URL - fills 100% of pin container, clipped by pin's border-radius
                    // CSS handles width/height (100%) and background-size: cover
                    iconElement.style.fontSize = '';
                    // Prevent clipping artifacts: image radius should match inner border radius.
                    if (shape === 'circle') {
                        iconElement.style.borderRadius = '50%';
                    } else if (shape === 'square' || shape === 'rectangle') {
                        const squareRadiusPercentRaw = this._rootVar('--blacksmith-pin-square-border-radius');
                        const squareRadiusPercent = Number.parseFloat(squareRadiusPercentRaw);
                        const pct = Number.isFinite(squareRadiusPercent) ? squareRadiusPercent / 100 : 0.15;
                        const outerRadiusPx = Math.min(width, height) * pct;
                        const innerRadiusPx = Math.max(0, outerRadiusPx - scaledStrokeWidth);
                        iconElement.style.borderRadius = `${innerRadiusPx}px`;
                    } else {
                        iconElement.style.borderRadius = '0';
                    }
                    iconElement.style.overflow = 'hidden';
                }
            }
            
            // Update border width to scale with zoom
            if (shape !== 'none') {
                pinElement.style.border = `${scaledStrokeWidth}px solid ${strokeColor}`;
            }
            if (shape === 'square' || shape === 'rectangle') {
                // The CSS percentage radius (--blacksmith-pin-square-border-radius) resolves
                // against width horizontally and height vertically, which skews non-square pins
                // into elliptical corners; pin the container to a px radius from the short side
                // so corners stay circular arcs (matches the inner image radius computed above).
                const radiusRaw = this._rootVar('--blacksmith-pin-square-border-radius');
                const radiusPct = Number.parseFloat(radiusRaw);
                const pct = Number.isFinite(radiusPct) ? radiusPct / 100 : 0.15;
                pinElement.style.borderRadius = `${Math.min(width, height) * pct}px`;
            }
            
            // Update text size based on scale setting
            const textElement = pinElement.querySelector('.blacksmith-pin-text');
            if (textElement) {
                const textLayout = pinData.textLayout || 'under';
                const baseTextSize = parseFloat(textElement.dataset.baseTextSize) || pinData.textSize || 12;
                
                // Arc layouts (arc-above, arc-below) always scale with pin
                const arcLayouts = ['arc-above', 'arc-below'];
                if (arcLayouts.includes(textLayout) || textLayout === 'around') {
                    const ratioStr = this._rootVar('--blacksmith-pin-around-text-size-ratio');
                    const ratio = parseFloat(ratioStr) || 0.28;
                    const pinSizeScreen = Math.min(width, height);
                    const scaledTextSize = pinSizeScreen * ratio;
                    textElement.style.fontSize = `${scaledTextSize}px`;
                    textElement.dataset.baseTextSize = String(scaledTextSize);

                    // Rebuild the characters only when something they are laid out from changed. They are
                    // positioned relative to the pin, so a pan alone needs no rebuild; a dot shows no arc.
                    const originalText = textElement.dataset.originalText || pinData.text || '';
                    if (originalText && zoomDetail !== 'dot') {
                        const position = (textLayout === 'arc-above') ? 'above' : 'below';
                        const arcKey = `${originalText}|${position}|${pinSizeScreen}|${scaledTextSize}|${scaledStrokeWidth}|${pinData.textMaxWidth ?? 0}`;
                        if (textElement.dataset.arcKey !== arcKey) {
                            this._createCurvedText(textElement, originalText, pinData, pinElement, { position });
                            textElement.dataset.arcKey = arcKey;
                        }
                    }
                } else {
                    // For "under" and "over" layouts, respect scale setting
                    const textScaleWithPin = textElement.dataset.textScaleWithPin !== 'false'; // Default to true
                    
                    if (textScaleWithPin) {
                        // Scale text with zoom
                        const scaledTextSize = baseTextSize * scale;
                        textElement.style.fontSize = `${scaledTextSize}px`;
                    } else {
                        // Fixed size - use base size
                        textElement.style.fontSize = `${baseTextSize}px`;
                    }
                }
            }
            
            // Keep opacity synced with visibility state + style alpha.
            pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
        } catch (err) {
            postConsoleAndNotification(MODULE.NAME, `BLACKSMITH | PINS Error updating pin position for ${pinId}`, err?.message || String(err), false, false);
        }
    }

    /**
     * Update all pin positions (called on pan/zoom)
     */
    static updateAllPositions() {
        if (!this._isInitialized) {
            console.warn('BLACKSMITH | PINS updateAllPositions: Not initialized');
            return;
        }
        
        if (!canvas?.stage || !canvas?.app) {
            setTimeout(() => {
                if (canvas?.stage && canvas?.app) {
                    this.updateAllPositions();
                }
            }, 100);
            return;
        }

        import('./manager-pins.js').then(({ PinManager }) => {
            this._rootVarCache.clear();
            let updated = 0;
            for (const [pinId, pinElement] of this._pins.entries()) {
                const pinData = PinManager.get(pinId);
                if (pinData) {
                    this.updatePosition(pinId, pinData);
                    updated++;
                } else {
                    console.warn(`BLACKSMITH | PINS updateAllPositions: No pin data for ${pinId}`);
                }
            }
            this._applyClusters(PinManager);
        }).catch(err => {
            console.error('BLACKSMITH | PINS Error updating pin positions', err?.message || String(err));
        });
    }

    /**
     * Set up event listeners for a pin element
     * @param {HTMLElement} pinElement
     * @param {PinData} pinData
     * @private
     */
    static _setupEventListeners(pinElement, pinData) {
        const pinId = pinData.id; // Store pinId for fetching fresh data
        
        // Hover events (transform handled by CSS :hover)
        pinElement.addEventListener('mouseenter', async (e) => {
            const { PinManager } = await import('./manager-pins.js');
            const freshPinData = PinManager.get(pinId) || pinData;
            const modifiers = this._extractModifiers(e);
            const sceneId = canvas?.scene?.id || '';
            const userId = game.user?.id || '';
            
            // Show text on hover if display mode is 'hover'
            if (freshPinData.textDisplay === 'hover' && freshPinData.text) {
                const textElement = pinElement.querySelector('.blacksmith-pin-text');
                if (textElement) {
                    textElement.style.display = 'block';
                }
            }
            
            PinCallout.show(freshPinData);
            PinManager._invokeHandlers('hoverIn', freshPinData, sceneId, userId, modifiers, e);
            if (freshPinData.eventAnimations?.hover?.animation) {
                PinRenderer.ping(freshPinData.id, { animation: freshPinData.eventAnimations.hover.animation, sound: freshPinData.eventAnimations.hover.sound ?? null, loops: 1 });
            }
        });
        
        pinElement.addEventListener('mouseleave', async (e) => {
            const { PinManager } = await import('./manager-pins.js');
            const freshPinData = PinManager.get(pinId) || pinData;
            const modifiers = this._extractModifiers(e);
            const sceneId = canvas?.scene?.id || '';
            const userId = game.user?.id || '';
            
            // Hide text on hover leave if display mode is 'hover'
            if (freshPinData.textDisplay === 'hover') {
                const textElement = pinElement.querySelector('.blacksmith-pin-text');
                if (textElement) {
                    textElement.style.display = 'none';
                }
            }
            
            PinCallout.hide(pinId, { grace: true });
            PinManager._invokeHandlers('hoverOut', freshPinData, sceneId, userId, modifiers, e);
        });
        
        // Single click is the pins tool's own: it selects the pin and is never offered to modules.
        // Modules get doubleClick, rightClick and middleClick.
        pinElement.addEventListener('mousedown', async (e) => {
            PinCallout.hide(pinId); // a press selects, drags or opens the menu: the box would only be in the way
            const button = e.button;
            const modifiers = this._extractModifiers(e);
            const sceneId = canvas?.scene?.id || '';
            const userId = game.user?.id || '';
            
            // Get fresh pin data - pinData in closure may be stale after previous drag
            const { PinManager } = await import('./manager-pins.js');
            const freshPinData = PinManager.get(pinData.id) || pinData;
            const canEdit = PinManager._canEdit(freshPinData, userId);
            const accessMode = _getPinAccessMode(freshPinData);
            if (accessMode === 'private' && !canEdit) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            
            if (button === 0) {
                // Left press selects at once (a drag of an unselected pin selects it too)
                const currentPinData = PinManager.get(pinData.id) || freshPinData;
                const canEdit = PinManager._canEdit(currentPinData, userId);
                this.select(currentPinData.id, { canEdit, canRotate: PinManager.isRotatable(currentPinData) });

                const live = this._live.get(currentPinData.id);
                if (canEdit && (!live || live.draggable)) {
                    // Start potential drag immediately - it decides whether this press was a click or a drag
                    await this._startPotentialDrag(pinElement, currentPinData, e);
                } else {
                    // Not editable, or being moved by its owner (a live position) who did not allow a
                    // drag: no drag possible, so the press is the click. A drag would fight the position
                    // the owner is drawing.
                    this._registerClick(currentPinData, e);
                }
            } else if (button === 2) {
                // Right click
                e.preventDefault();
                PinManager._invokeHandlers('rightClick', freshPinData, sceneId, userId, modifiers, e);
                this._showContextMenu(pinElement, freshPinData, e);
            } else if (button === 1) {
                // Middle click
                PinManager._invokeHandlers('middleClick', freshPinData, sceneId, userId, modifiers, e);
            }
        });
    }

    /**
     * A left click that did not drag. The first plays the pin's click animation; a second on the same
     * pin within DOUBLE_CLICK_MS is a double-click, the only left-click event modules receive.
     * Selection already happened on press.
     * @param {PinData} pinData
     * @param {MouseEvent} event
     * @private
     */
    static async _registerClick(pinData, event) {
        const now = performance.now();
        const isDouble = this._lastClick.pinId === pinData.id && (now - this._lastClick.time) <= this.DOUBLE_CLICK_MS;
        this._lastClick = isDouble ? { pinId: null, time: 0 } : { pinId: pinData.id, time: now };

        if (isDouble) {
            await this._activate(pinData, event);
            return;
        }
        const animation = pinData.eventAnimations?.click;
        if (animation?.animation) {
            PinRenderer.ping(pinData.id, { animation: animation.animation, sound: animation.sound ?? null, loops: 1 });
        }
    }

    /**
     * What a double-click on a pin does: hand the modules their `doubleClick`, and play the pin's double-click
     * animation. A pin's callout that inherits the pin's action runs this too, so the two cannot drift.
     * @param {PinData} pinData
     * @param {MouseEvent} event
     */
    static async _activate(pinData, event) {
        const { PinManager } = await import('./manager-pins.js');
        // A pin whose declared target is gone has nothing to open: say so, and do not hand the module a
        // double-click it could only fail on
        const target = await PinManager.resolvePinTarget(pinData);
        if (target.broken) {
            ui.notifications?.warn('What this pin points to no longer exists.');
        } else {
            PinManager._invokeHandlers('doubleClick', pinData, canvas?.scene?.id || '', game.user?.id || '', this._extractModifiers(event), event);
        }
        const animation = pinData.eventAnimations?.doubleClick;
        if (animation?.animation) {
            PinRenderer.ping(pinData.id, { animation: animation.animation, sound: animation.sound ?? null, loops: 1 });
        }
    }

    /**
     * Extract modifier keys from DOM event
     * @param {MouseEvent} event
     * @returns {Object}
     * @private
     */
    static _extractModifiers(event) {
        return {
            ctrl: event.ctrlKey || false,
            alt: event.altKey || false,
            shift: event.shiftKey || false,
            meta: event.metaKey || false
        };
    }

    /**
     * Start potential drag (becomes drag if mouse moves enough)
     * @param {HTMLElement} pinElement
     * @param {PinData} pinData - Initial pin data (may be stale, will fetch fresh)
     * @param {MouseEvent} event
     * @private
     */
    static async _startPotentialDrag(pinElement, pinData, event) {
        // Get fresh pin data to ensure we have the current position
        // This is important because pinData in the closure may be stale after a previous drag
        const { PinManager } = await import('./manager-pins.js');
        const freshPinData = PinManager.get(pinData.id);
        if (!freshPinData) {
            console.warn(`BLACKSMITH | PINS _startPotentialDrag: Pin ${pinData.id} not found`);
            return;
        }
        
        // Use fresh pin data
        pinData = freshPinData;
        
        const dragAbortController = new AbortController();
        const signal = dragAbortController.signal;
        
        // Store initial positions
        const startScreenX = event.clientX;
        const startScreenY = event.clientY;
        let startScenePos = { x: pinData.x, y: pinData.y };
        
        // Convert initial screen to scene
        const canvasElement = canvas.app?.renderer?.view || canvas.app?.canvas || canvas.canvas;
        const canvasRect = canvasElement.getBoundingClientRect();
        const startScreenRelative = {
            x: startScreenX - canvasRect.left,
            y: startScreenY - canvasRect.top
        };
        // Reuse PIXI.Point to avoid allocations (performance optimization)
        if (!PinDOMElement._reusableDragPoint) {
            PinDOMElement._reusableDragPoint = new PIXI.Point(0, 0);
        }
        PinDOMElement._reusableDragPoint.set(startScreenRelative.x, startScreenRelative.y);
        let startSceneFromScreen = canvas.stage.toLocal(PinDOMElement._reusableDragPoint);

        let dragStarted = false;
        let droppedLive = false; // This drag took over a pin that was drawn at a live position
        let mouseMoved = false; // Track if mouse moved at all
        let lastDraggedPosition = null; // Track the last dragged position
        const DRAG_THRESHOLD = 10; // pixels in screen space (increased for better click detection)
        
        // Prevent Foundry selection box
        if (canvas.controls) {
            canvas.controls.activeControl = null;
        }
        
        const onDragMove = (e) => {
            if (signal.aborted) return;
            
            const currentScreenX = e.clientX;
            const currentScreenY = e.clientY;
            
            // Calculate distance in screen pixels (more reliable than scene coordinates)
            // This prevents accidental drags from tiny movements when zoomed out
            const screenDeltaX = currentScreenX - startScreenX;
            const screenDeltaY = currentScreenY - startScreenY;
            const screenDistance = Math.sqrt(screenDeltaX * screenDeltaX + screenDeltaY * screenDeltaY);
            
            // Track if mouse moved at all (even < threshold)
            if (screenDistance > 1) {
                mouseMoved = true;
            }
            
            // Only start visual drag if mouse moved more than threshold in screen space
            if (!dragStarted && screenDistance > DRAG_THRESHOLD) {
                dragStarted = true;

                pinElement.style.opacity = '0.7';

                // A live pin its owner allowed to be dragged: the drag takes over from where the pin is NOW,
                // not where the press landed (it kept moving while the threshold was crossed) and not its
                // stored x/y, so nothing jumps. The live position is dropped for the rest of the drag; a
                // `setLivePosition` from the owner's ticker is ignored until the drag ends.
                const live = this._live.get(pinData.id);
                if (live) {
                    droppedLive = true;
                    this._live.delete(pinData.id);
                    this._livePending.delete(pinData.id);
                    this._draggingPins.add(pinData.id);
                    PinDOMElement._reusableDragPoint.set(currentScreenX - canvasRect.left, currentScreenY - canvasRect.top);
                    startSceneFromScreen = canvas.stage.toLocal(PinDOMElement._reusableDragPoint);
                    startScenePos = { x: live.x, y: live.y };
                }
                const dragStartPin = droppedLive ? { ...pinData, x: startScenePos.x, y: startScenePos.y } : pinData;

                import('./manager-pins.js').then(({ PinManager }) => {
                    const modifiers = this._extractModifiers(e);
                    const sceneId = canvas?.scene?.id || '';
                    const userId = game.user?.id || '';
                    PinManager._invokeHandlers('dragStart', dragStartPin, sceneId, userId, modifiers, e);
                }).catch(() => {});
            }
            
            if (dragStarted) {
                // Calculate scene coordinates for position update
                const currentScreenRelative = {
                    x: currentScreenX - canvasRect.left,
                    y: currentScreenY - canvasRect.top
                };
                // Reuse PIXI.Point to avoid allocations
                PinDOMElement._reusableDragPoint.set(currentScreenRelative.x, currentScreenRelative.y);
                const currentSceneFromScreen = canvas.stage.toLocal(PinDOMElement._reusableDragPoint);
                
                const deltaX = currentSceneFromScreen.x - startSceneFromScreen.x;
                const deltaY = currentSceneFromScreen.y - startSceneFromScreen.y;
                
                const newX = startScenePos.x + deltaX;
                const newY = startScenePos.y + deltaY;
                
                // Track the last dragged position
                lastDraggedPosition = { x: newX, y: newY };
                
                const tempPinData = { ...pinData, x: newX, y: newY };
                this.updatePosition(pinData.id, tempPinData);
                
                import('./manager-pins.js').then(({ PinManager }) => {
                    const modifiers = this._extractModifiers(e);
                    const sceneId = canvas?.scene?.id || '';
                    const userId = game.user?.id || '';
                    PinManager._invokeHandlers('dragMove', tempPinData, sceneId, userId, modifiers, e);
                }).catch(() => {});
            }
        };
        
        const onDragEnd = async (e) => {
            if (signal.aborted) return;
            
            // Calculate final distance to determine if this was really a drag or just a click
            const currentScreenX = e.clientX;
            const currentScreenY = e.clientY;
            const screenDeltaX = currentScreenX - startScreenX;
            const screenDeltaY = currentScreenY - startScreenY;
            const totalDistance = Math.sqrt(screenDeltaX * screenDeltaX + screenDeltaY * screenDeltaY);
            
            // Decide if this was a drag or a click based on total movement
            // A drag that took over a live position counts as a drag even if it ended near the press:
            // its live position is already gone, so treating it as a click would strand the pin at its
            // stored position instead of where it was left.
            const wasActualDrag = totalDistance > DRAG_THRESHOLD || droppedLive;
            
            if (wasActualDrag) {
                pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
                
                // Use the last dragged position if available, otherwise calculate from mouse event
                let finalScene;
                if (lastDraggedPosition) {
                    // Use the tracked position from the last drag move
                    finalScene = lastDraggedPosition;
                } else {
                    // Calculate from final mouse position
                    const currentScreenRelative = {
                        x: currentScreenX - canvasRect.left,
                        y: currentScreenY - canvasRect.top
                    };
                    // Reuse PIXI.Point to avoid allocations
                    PinDOMElement._reusableDragPoint.set(currentScreenRelative.x, currentScreenRelative.y);
                    finalScene = canvas.stage.toLocal(PinDOMElement._reusableDragPoint);
                }
                
                try {
                    const { PinManager } = await import('./manager-pins.js');
                    await PinManager.update(pinData.id, { x: finalScene.x, y: finalScene.y });
                    
                    const modifiers = this._extractModifiers(e);
                    const sceneId = canvas?.scene?.id || '';
                    const userId = game.user?.id || '';
                    PinManager._invokeHandlers('dragEnd', { ...pinData, x: finalScene.x, y: finalScene.y }, sceneId, userId, modifiers, e);
                } catch (err) {
                    postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error updating pin position', err?.message || err, false, true);
                }
            } else {
                // No significant drag occurred - this was a click
                // Reset opacity if visual drag started
                if (dragStarted) {
                    pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
                }
                
                this._registerClick(pinData, e);
            }
            
            document.removeEventListener('mousemove', onDragMove);
            document.removeEventListener('mouseup', onDragEnd);
            this._draggingPins.delete(pinData.id);
        };

        document.addEventListener('mousemove', onDragMove);
        document.addEventListener('mouseup', onDragEnd);

        signal.addEventListener('abort', () => {
            document.removeEventListener('mousemove', onDragMove);
            document.removeEventListener('mouseup', onDragEnd);
            this._draggingPins.delete(pinData.id);
        });
    }

    /**
     * Show context menu for right-click
     * @param {HTMLElement} pinElement
     * @param {PinData} pinData
     * @param {MouseEvent} event
     * @private
     */
    static async _showContextMenu(pinElement, pinData, event) {
        const menuX = event.clientX;
        const menuY = event.clientY;
        
        const { PinManager } = await import('./manager-pins.js');
        const userId = game.user?.id || '';
        const canEdit = PinManager._canEdit(pinData, userId);
        const canDelete = canEdit;

        const moduleItems = [];
        const coreItems = [];
        const gmItems = [];
        
        // Module zone: registered context menu items (filtered by moduleId, visible, etc.)
        const registeredItems = PinManager.getContextMenuItems(pinData, userId);
        for (const item of registeredItems) {
            moduleItems.push({
                name: item.name,
                icon: item.icon,
                description: item.description,
                callback: item.callback,
                submenu: item.submenu || null
            });
        }

        // Core zone: Bring Players Here, Configure Pin, Animate, Layer, Pin Visibility, Pin Editing, Delete Pin

        // 1. Bring Players Here
        coreItems.push({
            name: 'Bring Players Here',
            icon: '<i class="fa-solid fa-location-crosshairs"></i>',
            callback: async () => {
                try {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) {
                        await pinsAPI.panTo(pinData.id, { broadcast: true, ping: { animation: 'ping', loops: 1 } });
                    } else {
                        console.warn('BLACKSMITH | PINS API not available');
                    }
                } catch (err) {
                    console.error('BLACKSMITH | PINS Error bringing players to pin', err);
                    postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error bringing players to pin', err?.message || err, false, true);
                }
            }
        });

        // 2. Configure Pin (canEdit)
        if (canEdit) {
            coreItems.push({
                name: 'Configure Pin',
                icon: '<i class="fa-solid fa-cog"></i>',
                callback: () => this._configurePin(pinData.id)
            });
        }

        // 2b. Relink Pin: the GM, a pin whose declared target is gone, and a type that allows relinking
        if (game.user?.isGM) {
            const target = await PinManager.resolvePinTarget(pinData);
            if (target.broken && target.relinkable) {
                coreItems.push({
                    name: 'Relink Pin',
                    icon: '<i class="fa-solid fa-link"></i>',
                    callback: async () => {
                        const { PinRelink } = await import('./utility-pin-relink.js');
                        await PinRelink.open(pinData.id);
                    }
                });
            }
        }

        // 3. Animate
        coreItems.push({
            name: 'Animate',
            icon: '<i class="fa-solid fa-wand-sparkles"></i>',
            submenu: [
                { name: 'Ping', icon: '<i class="fa-solid fa-bullseye"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'ping', loops: 1, broadcast: true });
                }},
                { name: 'Pulse', icon: '<i class="fa-solid fa-circle-dot"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'pulse', loops: 1, broadcast: true });
                }},
                { name: 'Ripple', icon: '<i class="fa-solid fa-water"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'ripple', loops: 1, broadcast: true });
                }},
                { name: 'Flash', icon: '<i class="fa-solid fa-bolt-lightning"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'flash', loops: 1, broadcast: true });
                }},
                { name: 'Glow', icon: '<i class="fa-solid fa-sun"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'glow', loops: 1, broadcast: true });
                }},
                { name: 'Bounce', icon: '<i class="fa-solid fa-arrow-up-from-line"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'bounce', loops: 1, broadcast: true });
                }},
                { name: 'Scale (Small)', icon: '<i class="fa-solid fa-down-left-and-up-right-to-center"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'scale-small', loops: 1, broadcast: true });
                }},
                { name: 'Scale (Medium)', icon: '<i class="fa-solid fa-up-right-and-down-left-from-center"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'scale-medium', loops: 1, broadcast: true });
                }},
                { name: 'Scale (Large)', icon: '<i class="fa-solid fa-up-right-and-down-left-from-center"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'scale-large', loops: 1, broadcast: true });
                }},
                { name: 'Rotate', icon: '<i class="fa-solid fa-rotate-right"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'rotate', loops: 1, broadcast: true });
                }},
                { name: 'Shake', icon: '<i class="fa-solid fa-hand"></i>', callback: async () => {
                    const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
                    if (pinsAPI) await pinsAPI.ping(pinData.id, { animation: 'shake', loops: 1, broadcast: true });
                }}
            ]
        });

        // 4. Layer (canEdit)
        if (canEdit) {
            coreItems.push({
                name: 'Layer',
                icon: '<i class="fa-solid fa-layer-group"></i>',
                submenu: [
                    {
                        name: 'Bring to Front',
                        icon: '<i class="fa-solid fa-angles-up"></i>',
                        callback: async () => {
                            try {
                                const scene = canvas?.scene;
                                if (!scene) return;
                                const allPins = PinManager._getScenePins(scene);
                                const maxOrder = allPins.reduce((max, p) => Math.max(max, typeof p.order === 'number' ? p.order : 0), 0);
                                await PinManager.update(pinData.id, { order: maxOrder + 1 });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error bringing pin to front', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Bring Forward',
                        icon: '<i class="fa-solid fa-chevron-up"></i>',
                        callback: async () => {
                            try {
                                const currentOrder = typeof pinData.order === 'number' ? pinData.order : 0;
                                await PinManager.update(pinData.id, { order: currentOrder + 1 });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error bringing pin forward', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Send Backward',
                        icon: '<i class="fa-solid fa-chevron-down"></i>',
                        callback: async () => {
                            try {
                                const currentOrder = typeof pinData.order === 'number' ? pinData.order : 0;
                                await PinManager.update(pinData.id, { order: currentOrder - 1 });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error sending pin backward', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Send to Back',
                        icon: '<i class="fa-solid fa-angles-down"></i>',
                        callback: async () => {
                            try {
                                const scene = canvas?.scene;
                                if (!scene) return;
                                const allPins = PinManager._getScenePins(scene);
                                const minOrder = allPins.reduce((min, p) => Math.min(min, typeof p.order === 'number' ? p.order : 0), 0);
                                await PinManager.update(pinData.id, { order: minOrder - 1 });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error sending pin to back', err?.message || err, false, true);
                            }
                        }
                    }
                ]
            });
        }

        // 5. Pin Visibility, 6. Pin Editing (GM only)
        if (game.user?.isGM) {
            const NONE = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
            const OBSERVER = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2;
            const OWNER = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;

            coreItems.push({
                name: 'Pin visibility',
                icon: pinIconTag(PIN_VISIBILITY_ICONS.visible),
                submenu: [
                    {
                        name: 'Visible',
                        icon: pinIconTag(PIN_VISIBILITY_ICONS.visible),
                        callback: async () => {
                            try {
                                const nextConfig = {
                                    ...(pinData.config && typeof pinData.config === 'object' ? pinData.config : {}),
                                    blacksmithVisibility: 'visible'
                                };
                                await PinManager.update(pinData.id, { config: nextConfig });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error setting pin visibility (visible)', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Hidden',
                        icon: pinIconTag(PIN_VISIBILITY_ICONS.hidden),
                        callback: async () => {
                            try {
                                const nextConfig = {
                                    ...(pinData.config && typeof pinData.config === 'object' ? pinData.config : {}),
                                    blacksmithVisibility: 'hidden'
                                };
                                await PinManager.update(pinData.id, { config: nextConfig });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error setting pin visibility (hidden)', err?.message || err, false, true);
                            }
                        }
                    }
                ]
            });

            coreItems.push({
                name: 'Pin editing',
                icon: pinIconTag(PIN_ACCESS_SUBMENU_ICON),
                submenu: [
                    {
                        name: 'GM only',
                        icon: pinIconTag(PIN_ACCESS_ICONS.gm),
                        callback: async () => {
                            try {
                                const nextConfig = {
                                    ...(pinData.config && typeof pinData.config === 'object' ? pinData.config : {}),
                                    blacksmithAccess: 'gm'
                                };
                                const prevDef = typeof pinData.ownership?.default === 'number' ? pinData.ownership.default : OBSERVER;
                                const defaultLevel = prevDef <= NONE ? NONE : OBSERVER;
                                const nextOwnership = {
                                    ...(pinData.ownership && typeof pinData.ownership === 'object' ? pinData.ownership : {}),
                                    default: defaultLevel
                                };
                                await PinManager.update(pinData.id, { ownership: nextOwnership, config: nextConfig });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error setting pin access (GM)', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Owner',
                        icon: pinIconTag(PIN_ACCESS_ICONS.private),
                        callback: async () => {
                            try {
                                const nextConfig = {
                                    ...(pinData.config && typeof pinData.config === 'object' ? pinData.config : {}),
                                    blacksmithAccess: 'private'
                                };
                                const nextOwnership = {
                                    ...(pinData.ownership && typeof pinData.ownership === 'object' ? pinData.ownership : {}),
                                    default: OBSERVER
                                };
                                await PinManager.update(pinData.id, { ownership: nextOwnership, config: nextConfig });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error setting pin access (private)', err?.message || err, false, true);
                            }
                        }
                    },
                    {
                        name: 'Everyone',
                        icon: pinIconTag(PIN_ACCESS_ICONS.public),
                        callback: async () => {
                            try {
                                const nextConfig = {
                                    ...(pinData.config && typeof pinData.config === 'object' ? pinData.config : {}),
                                    blacksmithAccess: 'public'
                                };
                                const nextOwnership = {
                                    ...(pinData.ownership && typeof pinData.ownership === 'object' ? pinData.ownership : {}),
                                    default: OWNER
                                };
                                await PinManager.update(pinData.id, { ownership: nextOwnership, config: nextConfig });
                            } catch (err) {
                                postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error setting pin access (public)', err?.message || err, false, true);
                            }
                        }
                    }
                ]
            });
        }

        // 7. Delete Pin (canDelete)
        if (canDelete) {
            coreItems.push({
                name: 'Delete Pin',
                icon: '<i class="fa-solid fa-trash"></i>',
                callback: () => this._deletePin(pinData.id)
            });
        }
        
        // GM zone reserved for future use
        
        const totalItems = moduleItems.length + coreItems.length + gmItems.length;
        if (totalItems > 0) {
            this._renderContextMenu({ module: moduleItems, core: coreItems, gm: gmItems }, menuX, menuY);
        }
    }

    /**
     * Render context menu at screen coordinates with module, core, and gm zones.
     * @param {{ module: Array, core: Array, gm: Array }} zones - Item arrays per zone
     * @param {number} x
     * @param {number} y
     * @private
     */
    static _renderContextMenu(zones, x, y) {
        UIContextMenu.show({
            id: 'blacksmith-pin-context-menu',
            x,
            y,
            zones
        });
    }

    /**
     * Check if image string is a Font Awesome icon HTML or class string
     * @param {string} imageStr
     * @returns {boolean}
     */
    static _isFontAwesomeIcon(imageStr) {
        if (typeof imageStr !== 'string') return false;
        // Check for Font Awesome icon pattern: <i class="fa-...">
        if (/<i\s+class=["']fa-/.test(imageStr)) return true;
        // Check for plain Font Awesome class string: "fa-solid fa-location-dot"
        if (/^fa-/.test(imageStr.trim())) return true;
        // If it's an <img> tag, it's not Font Awesome
        if (/<img\s+/i.test(imageStr)) return false;
        // If it starts with http/https or /, it's an image URL
        if (/^(https?:\/\/|\/)/.test(imageStr)) return false;
        // Other HTML tags might be Font Awesome (legacy support)
        return /<[^>]+>/.test(imageStr);
    }

    /**
     * Extract image URL from <img> tag or return the string if it's already a URL
     * @param {string} imageStr
     * @returns {string | null}
     */
    static _extractImageUrl(imageStr) {
        if (typeof imageStr !== 'string') return null;
        // Check if it's an <img> tag
        const imgMatch = imageStr.match(/<img\s+[^>]*src=["']([^"']+)["']/i);
        if (imgMatch) {
            return imgMatch[1];
        }
        // If it's already a URL (starts with http/https or /), return as-is
        if (/^(https?:\/\/|\/)/.test(imageStr)) {
            return imageStr;
        }
        // If it doesn't contain HTML tags, treat as relative URL
        if (!/<[^>]+>/.test(imageStr)) {
            return imageStr;
        }
        return null;
    }

    /**
     * Extract Font Awesome classes from HTML string or plain class string
     * @param {string} htmlStr - Can be HTML like '<i class="fa-solid fa-location-dot"></i>' or plain class string like 'fa-solid fa-location-dot'
     * @returns {string | null}
     */
    static _extractFontAwesomeClasses(htmlStr) {
        if (!htmlStr) return null;
        // If it starts with 'fa-', it's already a plain class string
        if (/^fa-/.test(htmlStr.trim())) {
            return htmlStr.trim();
        }
        // Otherwise, try to extract from HTML
        const match = htmlStr.match(/class=["']([^"']+)["']/);
        return match ? match[1] : null;
    }

    /**
     * Update pin text display
     * @param {HTMLElement} pinElement
     * @param {PinData} pinData
     * @private
     */
    static _updatePinText(pinElement, pinData) {
        // Get or create text element
        let textElement = pinElement.querySelector('.blacksmith-pin-text');
        if (!textElement) {
            textElement = document.createElement('div');
            textElement.className = 'blacksmith-pin-text';
            pinElement.appendChild(textElement);
        }

        const text = pinData.text || '';
        const textLayout = pinData.textLayout || 'under';
        const textDisplay = pinData.textDisplay || 'always';
        const textColor = pinData.textColor || '#ffffff';
        const textSize = pinData.textSize || 12;
        const rawMaxLength = pinData.textMaxLength ?? 0;
        const textMaxLength = Math.max(0, parseInt(String(rawMaxLength), 10) || 0);
        const rawMaxWidth = pinData.textMaxWidth ?? 0;
        const textMaxWidth = Math.max(0, parseInt(String(rawMaxWidth), 10) || 0);
        const isGM = game.user?.isGM || false;

        // Check if text should be visible
        let shouldShow = false;
        if (text && text.trim()) {
            if (textDisplay === 'always') {
                shouldShow = true;
            } else if (textDisplay === 'hover') {
                shouldShow = false; // Will be shown on hover via CSS
            } else if (textDisplay === 'gm') {
                shouldShow = isGM;
            } else if (textDisplay === 'never') {
                shouldShow = false;
            }
        }

        // Set text content. Max characters and chars per line are independent: either or both can be set.
        if (text && text.trim()) {
            let displayText = text.trim();
            // Max characters: truncate to N chars and add "..." (0 = no limit). Does not depend on chars per line.
            if (textMaxLength > 0 && displayText.length > textMaxLength) {
                displayText = displayText.substring(0, textMaxLength) + '...';
            }
            // Chars per line (linear layouts): normalize source newlines; browser wraps at word boundary within width (ch). Does not depend on max characters.
            const linearLayouts = ['under', 'over', 'above', 'right', 'left'];
            if (linearLayouts.includes(textLayout) && textMaxWidth > 0) {
                displayText = displayText.replace(/\s+/g, ' ').trim();
            }
            
            // For arc layouts (arc-above, arc-below), create curved text; pass position for above/below
            const arcLayouts = ['arc-above', 'arc-below'];
            if (arcLayouts.includes(textLayout) || textLayout === 'around') {
                textElement.dataset.originalText = displayText;
                delete textElement.dataset.arcKey; // built here at whatever size; the next position update re-lays it out
                const position = (textLayout === 'arc-above') ? 'above' : 'below';
                this._createCurvedText(textElement, displayText, pinData, pinElement, { position });
            } else {
                // For linear layouts (under, over, above, right, left), use simple text content
                textElement.textContent = displayText;
            }
        } else {
            textElement.textContent = '';
            shouldShow = false;
        }

        // Set text layout
        textElement.dataset.layout = textLayout;

        // Set text display mode on pin element (for CSS)
        pinElement.dataset.textDisplay = textDisplay;

        // Apply text styling
        textElement.style.color = textColor;
        
        // Store base text size as data attribute for scaling
        textElement.dataset.baseTextSize = String(textSize);
        
        // Apply initial text size (will be scaled in updatePosition if textScaleWithPin is true)
        // Exception: arc layouts always scale with pin (ignore scale setting)
        const arcLayouts = ['arc-above', 'arc-below'];
        const textScaleWithPin = (arcLayouts.includes(textLayout) || textLayout === 'around') ? true : (pinData.textScaleWithPin !== false);
        textElement.dataset.textScaleWithPin = String(textScaleWithPin);
        
        if (textScaleWithPin) {
            // Will be scaled in updatePosition based on zoom level
            // For now, use base size (will be updated on next position update)
            textElement.style.fontSize = `${textSize}px`;
        } else {
            // Fixed size - don't scale (used for arc layouts and when textScaleWithPin is false)
            textElement.style.fontSize = `${textSize}px`;
        }

        // Linear layouts (under, over, above, right, left): avoid CSS clipping so Max characters is the only truncation. Chars per line 0 = as wide as needed.
        const linearLayouts = ['under', 'over', 'above', 'right', 'left'];
        if (linearLayouts.includes(textLayout)) {
            if (textMaxWidth > 0) {
                textElement.style.width = `${textMaxWidth}ch`;
                textElement.style.maxWidth = 'none';
                textElement.style.whiteSpace = 'normal';
                textElement.style.overflowWrap = 'break-word';
                textElement.style.overflow = 'visible';
                textElement.style.textOverflow = '';
            } else {
                // Chars per line 0: label as wide as content (max-content) so CSS overflow:hidden + ellipsis don't clip; only Max characters truncates.
                textElement.style.width = 'max-content';
                textElement.style.maxWidth = 'none';
                textElement.style.whiteSpace = 'nowrap';
                textElement.style.overflowWrap = '';
                textElement.style.overflow = 'visible';
                textElement.style.textOverflow = '';
            }
        }

        // Apply drop shadow if pin has drop shadow
        if (pinData.dropShadow !== false) {
            textElement.style.textShadow = '1px 1px 2px rgba(0, 0, 0, 0.8)';
        } else {
            textElement.style.textShadow = 'none';
        }

        // Show/hide text based on display mode
        if (shouldShow) {
            textElement.style.display = 'block';
        } else if (textDisplay === 'hover') {
            // Will be shown on hover via CSS/JavaScript
            textElement.style.display = 'none';
        } else {
            textElement.style.display = 'none';
        }
    }

    /**
     * Break text into lines of at most maxChPerLine characters, at word boundaries when possible.
     * @param {string} text
     * @param {number} maxChPerLine - Max characters per line (0 = no wrap, return single line).
     * @returns {string[]}
     * @private
     */
    static _breakTextIntoLines(text, maxChPerLine) {
        const maxCh = Number(maxChPerLine);
        if (!Number.isFinite(maxCh) || maxCh <= 0) return [text];
        const lines = [];
        const words = text.split(/\s+/).filter(Boolean);
        let current = '';
        for (const word of words) {
            const withSpace = current ? current + ' ' + word : word;
            if (withSpace.length <= maxCh) {
                current = withSpace;
            } else {
                if (current) lines.push(current);
                if (word.length > maxCh) {
                    for (let i = 0; i < word.length; i += maxCh) {
                        lines.push(word.slice(i, i + maxCh));
                    }
                    current = '';
                } else {
                    current = word;
                }
            }
        }
        if (current) lines.push(current);
        return lines.length ? lines : [text];
    }

    /**
     * Create curved text around the pin edge. Honors max characters (caller truncates) and chars per line (multi-line arcs).
     * @param {HTMLElement} textElement
     * @param {string} text
     * @param {PinData} pinData
     * @param {HTMLElement} [pinElement] - Optional pin element (will be found if not provided)
     * @param {object} [opts]
     * @param {"below"|"above"} [opts.position="below"] - Where to center the arc relative to the pin.
     * @private
     */
    static _createCurvedText(textElement, text, pinData, pinElement = null, opts = {}) {
        const position = opts?.position === "above" ? "above" : "below";
    
        textElement.innerHTML = "";
    
        if (!pinElement) pinElement = textElement.closest(".blacksmith-pin");
        if (!pinElement) return;
    
        const pinWidth = parseFloat(pinElement.style.width) || Math.min(pinData.size.w, pinData.size.h);
        const pinHeight = parseFloat(pinElement.style.height) || Math.min(pinData.size.w, pinData.size.h);
        const pinSize = Math.min(pinWidth, pinHeight);
    
        const borderWidth = parseFloat(pinElement.style.borderWidth) || (pinData.style?.strokeWidth || 2);
    
        const computedFontSize = parseFloat(window.getComputedStyle(textElement).fontSize);
        const textSize =
        Number.isFinite(computedFontSize) && computedFontSize > 0
            ? computedFontSize
            : (parseFloat(textElement.dataset.baseTextSize) || pinData.textSize || 12);
    
        const measureEl = document.createElement("span");
        measureEl.style.position = "absolute";
        measureEl.style.visibility = "hidden";
        measureEl.style.whiteSpace = "nowrap";
        measureEl.style.fontSize = `${textSize}px`;
        measureEl.style.fontWeight = "bold";
    
        const computedStyle = window.getComputedStyle(textElement);
        measureEl.style.fontFamily = computedStyle.fontFamily;
        document.body.appendChild(measureEl);
    
        // Height + line stepping
        measureEl.textContent = "M";
        const textHeight = measureEl.offsetHeight;
        const lineGap = 2;
        const lineOffset = textHeight + lineGap;
        const offset = textHeight;
    
        // Spacing
        const letterSpacing = 2;
        const wordSpacing = 8;
    
        // Arc orientation
        const centerAngle = position === "above" ? 270 : 90;
        const direction = position === "above" ? +1 : -1;
    
        // Base radius (closest possible line to pin)
        const baseRadius = (pinSize / 2) + borderWidth + offset;
    
        // User config (could be "chars" or "px")
        const textMaxWidth = Number(pinData?.textMaxWidth) || 0;
    
        const measureWidth = (str) => {
        let w = 0;
        const chars = String(str).split("");
        chars.forEach((ch, i) => {
            if (ch === " ") {
            w += wordSpacing;
            } else {
            measureEl.textContent = ch;
            w += measureEl.offsetWidth;
            }
            if (i < chars.length - 1) w += letterSpacing;
        });
        return w;
        };
    
        // Convert setting into a pixel budget (at some reference radius)
        const toPixelBudget = (val) => {
        if (!val) return 0;
    
        // Heuristic: small numbers are probably "chars"
        if (val <= 80) {
            measureEl.textContent = "M";
            const avgChar = measureEl.offsetWidth + letterSpacing;
            return Math.max(10, val * avgChar);
        }
    
        // Otherwise treat as px
        return val;
        };
    
        const basePixelBudget = toPixelBudget(textMaxWidth);
    
        // Compute stack index for a line, given total line count
        // - below: lineIndex 0 is closest, then outward
        // - above: lineIndex 0 is outermost, then inward
        const getStackIndex = (lineIndex, totalLines) => {
        return position === "above" ? (totalLines - 1 - lineIndex) : lineIndex;
        };
    
        // Radius for a given line index, given total line count
        const getRadius = (lineIndex, totalLines) => {
        const stackIndex = getStackIndex(lineIndex, totalLines);
        return baseRadius + (stackIndex * lineOffset);
        };
    
        // Break text into lines using per-line budgets that match the final radii
        const breakIntoArcLines = (fullText) => {
        if (!basePixelBudget) return [String(fullText)];
    
        const words = String(fullText).trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [""];
    
        // Iteratively converge on line count so "above" can budget the outermost line correctly
        let lines = [];
        let guessLines = 1;
    
        for (let pass = 0; pass < 5; pass++) {
            lines = [];
            let idx = 0;
    
            while (idx < words.length && lines.length < 50) {
            const lineIndex = lines.length;
            const totalLinesAssumed = Math.max(guessLines, lineIndex + 1);
    
            // IMPORTANT: budget must be computed using the SAME radius mapping as rendering.
            // Use the assumed total line count to compute this line's radius.
            const radius = getRadius(lineIndex, totalLinesAssumed);
    
            // Scale pixel budget by radius relative to the reference radius for line 0.
            // For "above", line 0 is outermost, so reference should be its radius, not baseRadius.
            const refRadius = getRadius(0, totalLinesAssumed);
            const budget = basePixelBudget * (radius / refRadius);
    
            // Greedy fill line with whole words
            let line = words[idx];
            while (idx + 1 < words.length) {
                const candidate = `${line} ${words[idx + 1]}`;
                if (measureWidth(candidate) <= budget) {
                idx++;
                line = candidate;
                } else {
                break;
                }
            }
    
            lines.push(line);
            idx++;
            }
    
            // Converge: if our guess matches produced lines, stop
            if (lines.length === guessLines) break;
            guessLines = lines.length;
        }
    
        return lines;
        };
    
        const lines = breakIntoArcLines(text);
    
        // Render
        lines.forEach((line, lineIndex) => {
        const chars = line.split("");
        if (!chars.length) return;
    
        const radius = getRadius(lineIndex, lines.length);
    
        const totalTextWidth = measureWidth(line);
        const totalArcAngle = (totalTextWidth / radius) * (180 / Math.PI);
        const anglePerPixel = 180 / (Math.PI * radius);
    
        const startAngle = direction === +1
            ? (centerAngle - (totalArcAngle / 2))
            : (centerAngle + (totalArcAngle / 2));
    
        let currentAngle = startAngle;
    
        chars.forEach((char, index) => {
            let charAngleSpan = 0;
    
            if (char === " ") {
            charAngleSpan = wordSpacing * anglePerPixel;
            } else {
            measureEl.textContent = char;
            charAngleSpan = measureEl.offsetWidth * anglePerPixel;
            }
    
            const charAngle = currentAngle + direction * (charAngleSpan / 2);
            const angleRad = (charAngle * Math.PI) / 180;
    
            const x = Math.cos(angleRad) * radius;
            const y = Math.sin(angleRad) * radius;
    
            if (char !== " ") {
            measureEl.textContent = char;
            const charHeight = measureEl.offsetHeight;
    
            const span = document.createElement("span");
            span.className = "text-char";
            span.textContent = char;
    
            span.style.position = "absolute";
            span.style.whiteSpace = "nowrap";
            span.style.fontSize = `${textSize}px`;
            span.style.left = "50%";
            span.style.top = "50%";
    
            const radialOffset = charHeight / 2;
            const xAdjusted = x - Math.cos(angleRad) * radialOffset;
            const yAdjusted = y - Math.sin(angleRad) * radialOffset;
    
            const rotationDeg = charAngle + (direction * 90);
    
            span.style.transform = `
                translate(calc(-50% + ${xAdjusted}px), calc(-50% + ${yAdjusted}px))
                rotate(${rotationDeg}deg)
            `.trim();
    
            span.style.transformOrigin = "center center";
            textElement.appendChild(span);
            }
    
            currentAngle += direction * charAngleSpan;
            if (index < chars.length - 1) currentAngle += direction * (letterSpacing * anglePerPixel);
        });
        });
    
        document.body.removeChild(measureEl);
    }
    

    /**
     * Remove a pin DOM element
     * @param {string} pinId
     */
    static removePin(pinId) {
        PinCallout.hide(pinId);
        this._discardRotation(pinId);
        if (this._selectedPinId === pinId) this._selectedPinId = null;
        const pinElement = this._pins.get(pinId);
        if (pinElement) {
            pinElement.remove();
            this._pins.delete(pinId);
        }
        this._layout.delete(pinId);
        this._scheduleUpdate(); // re-cluster without it
    }

    /**
     * Remove a pin that is gone for good (deleted, unplaced, or no longer on the scene), and forget its
     * live position. `removePin` alone is for a pin that is only not drawn right now (hidden, filtered),
     * which keeps its live position for when it is drawn again.
     * @param {string} pinId
     */
    static forgetPin(pinId) {
        this._live.delete(pinId);
        this._livePending.delete(pinId);
        this.removePin(pinId);
    }

    // ===== LIVE POSITIONS =====

    /**
     * Draw a pin at a position that is not its stored one, on this client only.
     * Nothing is written and nothing is sent: the caller supplies the same point on every client.
     * Calls within one frame coalesce into a single write of `left` and `top`, so this is cheap to
     * call from a ticker. Pan and zoom keep using the live point (`_calculatePinPosition`).
     * @param {string} pinId
     * @param {{x: number, y: number}} position - Scene coordinates of the pin's centre
     * @param {{draggable?: boolean}} [options] - `draggable`: a user who could drag the pin anyway may,
     *   which drops the live position for the drag. Restated on every call; omitted means locked.
     */
    static setLivePosition(pinId, { x, y } = {}, { draggable = false } = {}) {
        // The user is dragging this pin right now: their hand wins until they let go.
        if (this._draggingPins.has(pinId)) return;
        const isNew = !this._live.has(pinId);
        this._live.set(pinId, { x, y, draggable: !!draggable });
        if (isNew) {
            // Re-run the full pass once: it re-clusters without this pin and drops it onto the live point.
            this._scheduleUpdate();
            return;
        }
        this._livePending.add(pinId);
        if (this._liveFrame === null) {
            this._liveFrame = requestAnimationFrame(() => this._flushLive());
        }
    }

    /**
     * Put a pin back at its stored position.
     * @param {string} pinId
     * @returns {boolean} Whether it had a live position
     */
    static clearLivePosition(pinId) {
        this._livePending.delete(pinId);
        if (!this._live.delete(pinId)) return false;
        this._scheduleUpdate();
        return true;
    }

    /**
     * @param {string} pinId
     * @returns {{x: number, y: number}|null} A copy of the live position, or null when there is none
     */
    static getLivePosition(pinId) {
        const live = this._live.get(pinId);
        return live ? { x: live.x, y: live.y } : null;
    }

    /**
     * Write the frame's live moves. Only `left` and `top`: size, stroke, text and icon do not depend on
     * where a pin is, and recomputing them per frame is what `updatePosition` is too heavy to do.
     * A pin with no element here (hidden from this user, or not drawn yet) keeps its live position and
     * is placed from it when it is drawn.
     * @private
     */
    static _flushLive() {
        this._liveFrame = null;
        const pending = [...this._livePending];
        this._livePending.clear();
        for (const pinId of pending) {
            const live = this._live.get(pinId);
            const pinElement = this._pins.get(pinId);
            if (!live || !pinElement) continue;
            // The size updatePosition last set. Not yet sized means not yet placed: the full pass will.
            const width = parseFloat(pinElement.style.width);
            const height = parseFloat(pinElement.style.height);
            if (!Number.isFinite(width) || !Number.isFinite(height)) continue;
            const screen = this._sceneToScreen(live.x, live.y);
            pinElement.style.left = `${Math.round(screen.x - width / 2)}px`;
            pinElement.style.top = `${Math.round(screen.y - height / 2)}px`;
            const layout = this._layout.get(pinId);
            if (layout) { layout.x = screen.x; layout.y = screen.y; }
        }
    }

    /**
     * Remove all pin DOM elements
     */
    static clear() {
        this._selectedPinId = null;
        for (const pin of this._pins.values()) {
            pin.remove();
        }
        this._pins.clear();
        this._layout.clear();
        // A live position belongs to the scene it was set on; none carries over a scene change.
        this._live.clear();
        this._livePending.clear();
        this._clearClusters();
    }

    // ===== CLUSTERING =====

    /**
     * Group pins that are zoomed out and overlapping into one count badge (`pinsClusterWhenZoomedOut`).
     * Only compact and dot pins cluster, so a pin at full size is always itself. Runs at the end of every
     * `updateAllPositions` pass. Groups are connected components of pins whose screen centers lie within the
     * minimum pin size of each other; screen distance does not change on a pan, so groups only change on zoom.
     * A pin hidden by filter never counts, and the selected pin never joins, so it stays where the user is
     * acting on it.
     * @param {typeof import('./manager-pins.js').PinManager} PinManager
     * @private
     */
    static _applyClusters(PinManager) {
        const radius = this._rootPx('--blacksmith-pin-min-screen-size', 24);
        const enabled = radius > 0 && getSettingSafely(MODULE.ID, 'pinsClusterWhenZoomedOut', true) !== false;

        const points = [];
        if (enabled) {
            for (const [pinId, pinElement] of this._pins) {
                const layout = this._layout.get(pinId);
                if (!layout || layout.zoomDetail === 'full') continue;
                if (pinElement.dataset.hiddenByFilter === 'true' || pinId === this._selectedPinId) continue;
                // A pin on the move is never absorbed: a cluster is recomputed on zoom, not on every
                // step, so a merged pin would stay merged while its owner walked it somewhere else.
                if (this._live.has(pinId)) continue;
                points.push({ pinId, x: layout.x, y: layout.y });
            }
        }

        // Union-find over a grid of radius-sized cells: only neighbouring cells can hold a pin within radius
        const parent = points.map((_, i) => i);
        const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
        const cells = new Map();
        points.forEach((p, i) => {
            const cx = Math.floor(p.x / radius);
            const cy = Math.floor(p.y / radius);
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    for (const j of cells.get(`${cx + dx},${cy + dy}`) || []) {
                        const q = points[j];
                        if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 < radius * radius) parent[find(i)] = find(j);
                    }
                }
            }
            const key = `${cx},${cy}`;
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push(i);
        });
        const groups = new Map();
        points.forEach((p, i) => {
            const root = find(i);
            if (!groups.has(root)) groups.set(root, []);
            groups.get(root).push(p);
        });

        const clustered = new Set();
        const live = new Set();
        for (const members of groups.values()) {
            if (members.length < 2) continue;
            const ids = members.map((m) => m.pinId).sort();
            const key = ids.join('|');
            live.add(key);
            for (const id of ids) clustered.add(id);
            let badge = this._clusters.get(key);
            if (!badge) {
                badge = this._createClusterBadge(ids, PinManager);
                this._clusters.set(key, badge);
            }
            const x = members.reduce((sum, m) => sum + m.x, 0) / members.length;
            const y = members.reduce((sum, m) => sum + m.y, 0) / members.length;
            badge.style.left = `${Math.round(x - radius / 2)}px`;
            badge.style.top = `${Math.round(y - radius / 2)}px`;
            badge.style.width = badge.style.height = `${radius}px`;
        }

        for (const [key, badge] of this._clusters) {
            if (!live.has(key)) {
                badge.remove();
                this._clusters.delete(key);
            }
        }
        for (const [pinId, pinElement] of this._pins) {
            if (clustered.has(pinId)) {
                if (pinElement.dataset.clustered !== 'true') pinElement.dataset.clustered = 'true';
            } else if (pinElement.dataset.clustered) {
                delete pinElement.dataset.clustered;
            }
        }
    }

    /**
     * Build a cluster badge: the member count, a tooltip of the members' labels, and a click that zooms in
     * until the members are full size again. Labels follow each pin's own text display rule, so a `never`
     * label, or a `gm` label for a player, is not revealed by the tooltip.
     * @param {string[]} ids - Member pin ids
     * @param {typeof import('./manager-pins.js').PinManager} PinManager
     * @returns {HTMLElement}
     * @private
     */
    static _createClusterBadge(ids, PinManager) {
        const isGM = game.user?.isGM || false;
        const labels = [];
        for (const id of ids) {
            const pin = PinManager.get(id);
            const text = String(pin?.text || '').trim();
            const display = pin?.textDisplay || 'always';
            if (!text || display === 'never' || (display === 'gm' && !isGM)) continue;
            labels.push(foundry.utils.escapeHTML(text));
        }
        const badge = document.createElement('div');
        badge.className = 'blacksmith-pin-cluster';
        badge.textContent = String(ids.length);
        badge.dataset.tooltip = labels.length ? labels.join('<br>') : `${ids.length} pins`;
        badge.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.button === 0) this._zoomToCluster(ids, PinManager);
        });
        badge.addEventListener('contextmenu', (e) => e.preventDefault());
        this._container?.appendChild(badge);
        return badge;
    }

    /**
     * Pan to a cluster's members and zoom in far enough that they are full size, so they stop clustering.
     * Zooms at least a step in, and no further than the canvas allows.
     * @param {string[]} ids
     * @param {typeof import('./manager-pins.js').PinManager} PinManager
     * @private
     */
    static _zoomToCluster(ids, PinManager) {
        const pins = ids.map((id) => PinManager.get(id)).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
        if (!pins.length || !canvas?.stage) return;
        const x = pins.reduce((sum, p) => sum + p.x, 0) / pins.length;
        const y = pins.reduce((sum, p) => sum + p.y, 0) / pins.length;
        const minPx = this._rootPx('--blacksmith-pin-min-screen-size', 24);
        const smallest = Math.min(...pins.map((p) => Math.min(p.size?.w || 32, p.size?.h || 32)));
        const current = canvas.stage.scale.x;
        const maxZoom = CONFIG.Canvas?.maxZoom ?? 3;
        const scale = Math.min(maxZoom, Math.max(current * 1.5, minPx / smallest));
        canvas.animatePan({ x, y, scale });
    }

    /** Remove every cluster badge and release its members. @private */
    static _clearClusters() {
        for (const badge of this._clusters.values()) badge.remove();
        this._clusters.clear();
        for (const pinElement of this._pins.values()) delete pinElement.dataset.clustered;
    }

    // ===== SELECTION =====

    /**
     * The id of the selected pin, or null.
     * @returns {string | null}
     */
    static getSelectedPinId() {
        return this._selectedPinId;
    }

    /**
     * Select a pin (single selection).
     * @param {string} pinId
     * @param {Object} [options]
     * @param {boolean} [options.canEdit=false] - Whether the user may edit and delete it (the same test that gates the menu's Configure Pin and Delete Pin); decided at select time because the key handler must answer synchronously
     * @param {boolean} [options.canRotate=false] - Whether Shift + wheel may turn it: editable and of a type that declares `rotatable`; decided here for the same reason
     */
    static select(pinId, { canEdit = false, canRotate = false } = {}) {
        if (this._selectedPinId !== pinId) {
            this.deselect();
            const pinElement = this._pins.get(pinId);
            if (!pinElement) return;
            this._selectedPinId = pinId;
            pinElement.dataset.selected = 'true';
        }
        this._selectedCanEdit = canEdit;
        this._selectedCanRotate = canEdit && canRotate;
    }

    /**
     * Clear the selection.
     */
    static deselect() {
        this._flushRotation();
        const pinElement = this._selectedPinId ? this._pins.get(this._selectedPinId) : null;
        if (pinElement) delete pinElement.dataset.selected;
        if (this._selectedPinId) this._scheduleUpdate(); // the selected pin is never clustered; now it may be
        this._selectedPinId = null;
        this._selectedCanEdit = false;
        this._selectedCanRotate = false;
    }

    /**
     * A press outside every pin clears the selection. The context menu is exempt so a menu
     * opened from the selected pin does not drop it before the entry is chosen.
     * @param {PointerEvent} event
     * @private
     */
    static _onDocumentPointerDown(event) {
        if (!this._selectedPinId) return;
        const target = event.target;
        if (target?.closest?.('.blacksmith-pin, #blacksmith-pin-context-menu')) return;
        this.deselect();
    }

    // ===== ROTATION =====

    /**
     * Draw a pin's icon or image turned. The text label is a separate element and never turns.
     * While a turn is in progress its value wins, so a redraw triggered by something else does not snap it back.
     * @param {string} pinId
     * @param {HTMLElement} pinElement
     * @param {number} [stored] - The saved rotation, in degrees
     * @private
     */
    static _showRotation(pinId, pinElement, stored) {
        const turning = this._rotation?.pinId === pinId ? this._rotation.value : null;
        const value = turning ?? normalizePinRotation(stored) ?? 0;
        pinElement.dataset.rotation = String(value);
        if (value) pinElement.style.setProperty('--pin-rotation', `${value}deg`);
        else pinElement.style.removeProperty('--pin-rotation');
    }

    /**
     * Shift + wheel turns the selected pin by one step per notch, the way Foundry turns a selected object.
     * Only a pin this user may edit and whose type declares rotatable, and only with the pointer over the
     * board, so scrolling a sidebar list or zooming over a pin that cannot turn is left alone. The new angle
     * is drawn at once and saved once, after the wheel goes quiet: every save is a scene-flag update that
     * every client receives.
     * @param {WheelEvent} event
     * @private
     */
    static _onDocumentWheel(event) {
        if (!event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
        const pinId = this._selectedPinId;
        if (!pinId || !this._selectedCanRotate || !this._pointer.overBoard) return;
        if (this._container?.dataset.hidden === 'true') return;
        const pinElement = this._pins.get(pinId);
        if (!pinElement) return;

        event.preventDefault();
        event.stopPropagation();

        // Shift turns a vertical wheel into a horizontal one in some browsers, so read whichever moved
        const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1;
        const delta = (event.deltaY || event.deltaX) * unit;
        if (!delta) return;

        let state = this._rotation;
        if (!state || state.pinId !== pinId || state.committing) {
            this._flushRotation();
            const start = Number(pinElement.dataset.rotation) || 0;
            state = { pinId, start, value: start, accumulated: 0, timer: null, committing: false };
            this._rotation = state;
        }

        state.accumulated += delta;
        const notches = Math.trunc(state.accumulated / this.ROTATE_WHEEL_UNIT);
        if (!notches) return;
        state.accumulated -= notches * this.ROTATE_WHEEL_UNIT;

        // Scrolling down turns clockwise
        state.value = normalizePinRotation(state.value + notches * this.ROTATE_STEP_DEGREES) ?? 0;
        this._showRotation(pinId, pinElement, state.value);

        clearTimeout(state.timer);
        state.timer = setTimeout(() => this._commitRotation(state), this.ROTATE_COMMIT_MS);
    }

    /**
     * Save a finished turn. A turn that ended where it began saves nothing. If the save fails the pin is
     * redrawn from what is stored, so what is shown is never what was not kept.
     * @param {{pinId: string, start: number, value: number, timer: number|null, committing: boolean}} state
     * @returns {Promise<void>}
     * @private
     */
    static async _commitRotation(state) {
        clearTimeout(state.timer);
        state.timer = null;
        if (state.committing) return;
        state.committing = true;
        try {
            if (state.value !== state.start) {
                const { PinManager } = await import('./manager-pins.js');
                await PinManager.update(state.pinId, { rotation: state.value });
            }
        } catch (error) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error saving pin rotation', error?.message || error, false, true);
            if (this._rotation === state) this._rotation = null;
            const { PinManager } = await import('./manager-pins.js');
            const stored = PinManager.get(state.pinId);
            const pinElement = this._pins.get(state.pinId);
            if (stored && pinElement) this._showRotation(state.pinId, pinElement, stored.rotation);
        } finally {
            if (this._rotation === state) this._rotation = null;
        }
    }

    /** Save a turn that is waiting for the wheel to go quiet, now. */
    static _flushRotation() {
        const state = this._rotation;
        if (state && state.timer !== null && !state.committing) this._commitRotation(state);
    }

    /** Drop a turn on a pin that is going away. */
    static _discardRotation(pinId) {
        if (this._rotation?.pinId !== pinId) return;
        clearTimeout(this._rotation.timer);
        this._rotation = null;
    }

    /**
     * Keyboard commands. On the selected pin: Delete/Backspace delete it, Enter configures it, Escape
     * deselects. Ctrl/Cmd+Z restores the last deleted pin. Anything else, anything typed into a field,
     * and any key the user could not act on from the menu passes through to Foundry untouched.
     * @param {KeyboardEvent} event
     * @private
     */
    static _onDocumentKeyDown(event) {
        const target = event.target;
        if (target?.isContentEditable || target?.closest?.('input, textarea, select, prose-mirror, [contenteditable="true"]')) return;

        // A hidden overlay (Hide All) means the pins are not on screen -- never act on what cannot be seen
        if (this._container?.dataset.hidden === 'true') {
            this.deselect();
            return;
        }

        // Undo claims Ctrl+Z only while a deletion is waiting, so Foundry's own undo is otherwise left alone
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
            if (!this._hasUndoableDelete() || event.repeat) return;
            event.preventDefault();
            event.stopPropagation();
            this._undoDelete();
            return;
        }

        // Copy and paste follow Foundry's own: the last copy wins, and a paste lands under the mouse
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
            const key = event.key.toLowerCase();
            if (key === 'c') {
                if (this._selectedPinId) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!event.repeat) this._copyPin(this._selectedPinId);
                } else {
                    // Foundry is about to copy something else, which supersedes a copied pin
                    this._clipboard = null;
                }
            } else if (key === 'v' && this._clipboard && this._pointer.overBoard) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) this._pastePin();
            }
            return;
        }

        if (!this._selectedPinId) return;
        if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;

        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.deselect();
            return;
        }

        // The pin-editing commands claim a key only when the menu would offer the same entry
        if (!this._selectedCanEdit || event.repeat) return;

        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            event.stopPropagation();
            const pinId = this._selectedPinId;
            this.deselect();
            this._deletePin(pinId);
        } else if (event.key === 'Enter') {
            // A focused button or link would also activate on Enter
            if (target?.closest?.('button, a[href], summary')) return;
            event.preventDefault();
            event.stopPropagation();
            this._configurePin(this._selectedPinId);
        }
    }

    /**
     * Open Configure Pin. The one path behind both the context menu's Configure Pin and the Enter key.
     * @param {string} pinId
     * @returns {Promise<void>}
     * @private
     */
    static async _configurePin(pinId) {
        try {
            const pinsAPI = game.modules.get('coffee-pub-blacksmith')?.api?.pins;
            if (pinsAPI) {
                await pinsAPI.configure(pinId, { sceneId: canvas?.scene?.id });
            } else {
                console.warn('BLACKSMITH | PINS API not available');
            }
        } catch (err) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error opening pin configuration', err?.message || err, false, true);
        }
    }

    /**
     * Delete a pin. The one path behind both the context menu's Delete Pin and the Delete key.
     * A GM's deletion is remembered so Ctrl+Z can restore it.
     * @param {string} pinId
     * @returns {Promise<void>}
     * @private
     */
    static async _deletePin(pinId) {
        try {
            const { PinManager } = await import('./manager-pins.js');
            const pin = game.user?.isGM ? PinManager.get(pinId) : null;
            await PinManager.delete(pinId);
            if (pin?.sceneId) {
                const { sceneId, ...data } = pin;
                this._lastDeleted = { pin: data, sceneId, time: Date.now() };
            }
        } catch (err) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error deleting pin', err?.message || err, false, true);
        }
    }

    /**
     * Whether Ctrl+Z has a pin to restore: it was deleted recently and on the scene now showing.
     * @returns {boolean}
     * @private
     */
    static _hasUndoableDelete() {
        const last = this._lastDeleted;
        if (!last) return false;
        if (Date.now() - last.time > this.UNDO_DELETE_MS || last.sceneId !== canvas?.scene?.id) {
            this._lastDeleted = null;
            return false;
        }
        return true;
    }

    /**
     * Restore the last deleted pin with its original id, position and settings, then select it.
     * @returns {Promise<void>}
     * @private
     */
    static async _undoDelete() {
        const last = this._lastDeleted;
        this._lastDeleted = null;
        if (!last) return;
        try {
            const { PinManager } = await import('./manager-pins.js');
            await PinManager.create(last.pin, { sceneId: last.sceneId });
            await this._selectWhenDrawn(last.pin.id);
        } catch (err) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error restoring deleted pin', err?.message || err, false, true);
        }
    }

    /**
     * Select a pin that was just created. The renderer draws it asynchronously, so wait for its node.
     * @param {string} pinId
     * @returns {Promise<void>}
     * @private
     */
    static async _selectWhenDrawn(pinId) {
        const { PinManager } = await import('./manager-pins.js');
        for (let i = 0; i < 20 && !this._pins.has(pinId); i++) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const pin = PinManager.get(pinId);
        if (pin) this.select(pinId, { canEdit: PinManager._canEdit(pin, game.user?.id || ''), canRotate: PinManager.isRotatable(pin) });
    }

    /**
     * Copy a pin to the pin clipboard. Only a pin whose type declares `copyable: true` in its taxonomy entry can
     * be copied; anything else says so. Undeclared is not copyable: a type opts in because only its owner knows
     * whether a second pin is safe (a note stores its pin's id; a gather spot is reconciled against a target count).
     * @param {string} pinId
     * @returns {Promise<void>}
     * @private
     */
    static async _copyPin(pinId) {
        const { PinManager } = await import('./manager-pins.js');
        const pin = PinManager.get(pinId);
        if (!pin) return;
        if (PinManager.getPinTaxonomy(pin.moduleId, pin.type)?.copyable !== true) {
            this._clipboard = null;
            ui.notifications?.warn('This pin cannot be copied.');
            return;
        }
        const { sceneId, ...data } = pin;
        this._clipboard = { pin: data };
        ui.notifications?.info('Pin copied.');
    }

    /**
     * Paste the copied pin under the mouse as a new pin, then select it.
     * @returns {Promise<void>}
     * @private
     */
    static async _pastePin() {
        const entry = this._clipboard;
        const scene = canvas?.scene;
        if (!entry || !scene) return;
        const at = this._clientToScene(this._pointer.x, this._pointer.y);
        if (!at) return;
        try {
            const { PinManager } = await import('./manager-pins.js');
            if (!PinManager._canCreate()) {
                ui.notifications?.warn('You do not have permission to add pins.');
                return;
            }
            const id = crypto.randomUUID();
            // The copy lands on the level being viewed, not the one it was copied from.
            await PinManager.create({ ...foundry.utils.deepClone(entry.pin), id, x: at.x, y: at.y, level: undefined }, { sceneId: scene.id });
            await this._selectWhenDrawn(id);
        } catch (err) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error pasting pin', err?.message || err, false, true);
        }
    }

    /**
     * Convert a screen position to scene coordinates (the same conversion a pin drag uses).
     * @param {number} clientX
     * @param {number} clientY
     * @returns {{ x: number, y: number } | null}
     * @private
     */
    static _clientToScene(clientX, clientY) {
        const canvasElement = canvas?.app?.renderer?.view || canvas?.app?.canvas || canvas?.canvas;
        if (!canvasElement || !canvas?.stage) return null;
        const rect = canvasElement.getBoundingClientRect();
        if (!this._reusableDragPoint) this._reusableDragPoint = new PIXI.Point(0, 0);
        this._reusableDragPoint.set(clientX - rect.left, clientY - rect.top);
        const point = canvas.stage.toLocal(this._reusableDragPoint);
        return { x: point.x, y: point.y };
    }

    /**
     * Wait for ms milliseconds or until signal is aborted (whichever first).
     * @param {number} ms
     * @param {AbortSignal} [signal]
     * @returns {Promise<void>}
     * @private
     */
    static _wait(ms, signal) {
        if (!signal) return new Promise((r) => setTimeout(r, ms));
        if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
        return new Promise((resolve, reject) => {
            const id = setTimeout(() => {
                signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            const onAbort = () => {
                clearTimeout(id);
                reject(new DOMException('Aborted', 'AbortError'));
            };
            signal.addEventListener('abort', onAbort);
        });
    }

    /**
     * Play standard animation (pulse, flash, glow, bounce, scale, rotate, shake)
     * @param {HTMLElement} pinElement
     * @param {string} animation
     * @param {number} loops - Number of loops, or use Infinity with signal to run until stopped
     * @param {AbortSignal} [signal] - When provided, loop until signal.aborted (loops ignored for "until stopped" behavior)
     * @private
     */
    static async _pingStandard(pinElement, animation, loops, signal) {
        const className = `blacksmith-pin-animate-${animation}`;
        
        pinElement.classList.add(className);
        const style = window.getComputedStyle(pinElement);
        const animationDuration = parseFloat(style.animationDuration) || 0.8;
        const durationMs = animationDuration * 1000;
        pinElement.classList.remove(className);
        
        const runOneLoop = async () => {
            void pinElement.offsetHeight; // force reflow so re-adding the class restarts the animation
            pinElement.classList.add(className);
            await this._wait(durationMs, signal);
            pinElement.classList.remove(className);
        };

        const loopUntilStopped = signal != null;
        let i = 0;
        try {
            while (loopUntilStopped ? !signal.aborted : i < loops) {
                await runOneLoop();
                if (loopUntilStopped && signal.aborted) break;
                i++;
            }
        } catch (e) {
            if (e?.name === 'AbortError') {
                pinElement.classList.remove(className);
            }
            throw e;
        }
    }

    /**
     * Play ripple animation (creates expanding circle element)
     * @param {HTMLElement} pinElement
     * @param {number} loops - Number of loops, or use with signal to run until stopped
     * @param {AbortSignal} [signal] - When provided, loop until signal.aborted
     * @private
     */
    static async _pingRipple(pinElement, loops, signal) {
        const durationMs = 1000;
        const loopUntilStopped = signal != null;
        let i = 0;

        const runOneRipple = async () => {
            const pinRect = pinElement.getBoundingClientRect();
            const centerX = pinRect.left + pinRect.width / 2;
            const centerY = pinRect.top + pinRect.height / 2;
            const pinSize = Math.max(pinRect.width, pinRect.height);
            const pinColor = pinElement.style.borderColor || pinElement.style.backgroundColor || '#ffffff';

            const ripple = document.createElement('div');
            ripple.className = 'blacksmith-pin-ripple';
            ripple.style.left = `${centerX}px`;
            ripple.style.top = `${centerY}px`;
            ripple.style.transform = 'translate(-50%, -50%)';
            ripple.style.borderColor = pinColor;
            ripple.style.color = pinColor;
            ripple.style.setProperty('--pin-size', `${pinSize}px`);

            if (this._container) this._container.appendChild(ripple);
            await this._wait(durationMs, signal);
            ripple.remove();
        };

        try {
            while (loopUntilStopped ? !signal.aborted : i < loops) {
                await runOneRipple();
                if (loopUntilStopped && signal.aborted) break;
                i++;
            }
        } catch (e) {
            if (e?.name === 'AbortError') { /* ripple already removed in runOneRipple */ }
            throw e;
        }
    }

    /**
     * Run a single animation step once (expands 'ping' to scale-large + ripple).
     * @param {HTMLElement} pinElement
     * @param {string} anim - Animation name (e.g. 'pulse', 'ping', 'ripple')
     * @param {AbortSignal} [signal]
     * @private
     */
    static async _runOneAnimationStep(pinElement, anim, signal) {
        if (anim === 'ping') {
            await PinDOMElement._pingStandard(pinElement, 'scale-large', 1, signal);
            await PinDOMElement._pingRipple(pinElement, 1, signal);
        } else if (anim === 'ripple') {
            await PinDOMElement._pingRipple(pinElement, 1, signal);
        } else {
            await PinDOMElement._pingStandard(pinElement, anim, 1, signal);
        }
    }

    /**
     * Cleanup on module unload
     */
    static cleanup() {
        // Remove all pins
        this.clear();
        
        // Remove container
        if (this._container) {
            this._container.remove();
            this._container = null;
        }
        
        // Remove window resize listener
        if (this._resizeListener) {
            window.removeEventListener('resize', this._resizeListener);
            this._resizeListener = null;
        }

        if (this._pointerDownListener) {
            document.removeEventListener('pointerdown', this._pointerDownListener, true);
            this._pointerDownListener = null;
        }
        if (this._keyDownListener) {
            document.removeEventListener('keydown', this._keyDownListener, true);
            this._keyDownListener = null;
        }
        if (this._wheelListener) {
            document.removeEventListener('wheel', this._wheelListener, { capture: true });
            this._wheelListener = null;
        }
        if (this._pointerMoveListener) {
            document.removeEventListener('pointermove', this._pointerMoveListener, true);
            this._pointerMoveListener = null;
        }
        this._clipboard = null;

        // Remove all hook listeners
        for (const hook of this._hookIds) {
            Hooks.off(hook.name, hook.id);
        }
        this._hookIds = [];
        
        // Clear reusable points
        this._reusablePoint = null;
        this._reusableDragPoint = null;
        
        // Cancel any pending updates
        if (this._updateThrottle) {
            cancelAnimationFrame(this._updateThrottle);
            this._updateThrottle = null;
        }
        if (this._sceneLoadTimeout != null) {
            clearTimeout(this._sceneLoadTimeout);
            this._sceneLoadTimeout = null;
        }
        clearTimeout(this._targetRecheckTimeout);
        this._targetRecheckTimeout = null;
        
        this._isInitialized = false;
    }
}

/**
 * PinRenderer - Manages pin rendering on the canvas
 * Pure DOM approach: All pins are HTML divs
 */
export class PinRenderer {
    static _currentSceneId = null;
    static _currentLevelId = null;
    /** Monotonic run id so overlapping {@link applyVisibilityFilters} calls discard stale work (v13+). */
    static _visibilityFilterSyncGen = 0;
    static _socketRegistered = false;

    /**
     * Re-run sizing and clustering for every drawn pin, e.g. after a setting that changes them.
     */
    static refreshLayout() {
        PinDOMElement._scheduleUpdate();
    }

    /**
     * Do what a double-click on a pin does: the modules' `doubleClick` handlers and the pin's double-click animation.
     * The pin's own double-click and its callout (when it inherits the pin's action) both come through here.
     * @param {PinData} pinData
     * @param {MouseEvent} event
     */
    static _activate(pinData, event) {
        return PinDOMElement._activate(pinData, event);
    }

    /**
     * Initialize the pins system (no longer needs layer parameter)
     */
    static initialize() {
        // Initialize DOM pin system
        PinDOMElement.initialize();
        
        // Register socket handlers for broadcast pings
        this._registerSocketHandlers();
    }
    
    /**
     * Register socket handlers for pin broadcasting
     * @private
     */
    static async _registerSocketHandlers() {
        if (this._socketRegistered) return;
        
        try {
            const { SocketManager } = await import('./manager-sockets.js');
            await SocketManager.waitForReady();
            
            const socket = SocketManager.getSocket();
            if (!socket) {
                console.warn('BLACKSMITH | PINS Socket not available, broadcast functionality disabled');
                return;
            }
            
            // Register handler for receiving broadcast pings
            socket.register('pingPin', async (data, senderId) => {
                const { pinId, animation, loops, sound } = data;
                
                // Check if this user can see the pin
                const { PinManager } = await import('./manager-pins.js');
                const userId = game.user?.id || '';
                const pinData = PinManager.get(pinId);
                
                if (!pinData || !this._canUserSeePin(pinData, userId, PinManager)) {
                    // User cannot see this pin, ignore the broadcast
                    return;
                }
                
                // Animate the pin locally (without broadcasting again)
                await PinRenderer.ping(pinId, {
                    animation,
                    loops: loops || 1,
                    sound: sound || null,
                    broadcast: false // Prevent infinite loop
                });
            });
            
            // Register handler for receiving broadcast panTo (Bring Players Here)
            socket.register('panToPin', async (data, senderId) => {
                try {
                    const { pinId, ping } = data;
                    
                    // Check if this user can see the pin
                    const { PinManager } = await import('./manager-pins.js');
                    const userId = game.user?.id || '';
                    const pinData = PinManager.get(pinId);
                    
                    if (!pinData || !this._canUserSeePin(pinData, userId, PinManager)) {
                        // User cannot see this pin, ignore the broadcast
                        return;
                    }
                    
                    // Pan to the pin locally (without broadcasting again)
                    const { PinsAPI } = await import('./api-pins.js');
                    await PinsAPI.panTo(pinId, {
                        ping: ping || null,
                        broadcast: false // Prevent infinite loop
                    });
                } catch (err) {
                    console.error('BLACKSMITH | PINS Error handling broadcast panTo', err);
                }
            });
            
            this._socketRegistered = true;
            
        } catch (error) {
            console.warn('BLACKSMITH | PINS Error registering socket handlers', error);
        }
    }

    /**
     * Get container status (for compatibility with old code)
     * Returns true if initialized, false otherwise
     * @returns {boolean}
     */
    static getContainer() {
        // For compatibility - return true if initialized
        return PinDOMElement._isInitialized;
    }

    /**
     * Load and render pins for a scene
     * @param {string} sceneId
     * @param {PinData[]} pins - Array of pin data to render
     */
    static async loadScenePins(sceneId, pins) {
        if (this._currentSceneId === sceneId && PinDOMElement._pins.size > 0 && (!pins || pins.length === 0)) {
            return;
        }

        // Moving between levels of one scene redraws the canvas but is not a scene change: the pins on screen belong to the old level.
        const levelId = canvas?.level?.id ?? null;
        if (this._currentSceneId !== sceneId || this._currentLevelId !== levelId) {
            this.clear();
        }
        this._currentSceneId = sceneId;
        this._currentLevelId = levelId;

        if (!PinDOMElement._isInitialized) {
            PinDOMElement.initialize();
        }

        if (!pins || pins.length === 0) {
            return;
        }

        try {
            // Filter pins based on visibility permissions
            const { PinManager } = await import('./manager-pins.js');
            const userId = game.user?.id || '';
            const visiblePins = pins.filter((pin) => this._isOnViewedLevel(pin) && this._canUserSeePin(pin, userId, PinManager) && !PinManager._isHiddenByFilter(pin));

            for (const pinData of visiblePins) {
                await this._addPin(pinData);
            }
            await this.applyVisibilityFilters();
            
            if (canvas?.ready && canvas?.stage && canvas?.app) {
                setTimeout(() => {
                    PinDOMElement.updateAllPositions();
                }, 200);
            } else {
                Hooks.once('canvasReady', () => {
                    setTimeout(() => {
                        PinDOMElement.updateAllPositions();
                    }, 200);
                });
            }
        } catch (error) {
            postConsoleAndNotification(MODULE.NAME, 'BLACKSMITH | PINS Error loading scene pins', error?.message ?? error, false, true);
        }
    }

    /**
     * Add a pin to the renderer
     * @param {PinData} pinData
     * @private
     */
    static async _addPin(pinData) {
        PinDOMElement.createOrUpdatePin(pinData.id, pinData);
        await this._applyVisibilityForPin(pinData);
    }

    /**
     * Update an existing pin
     * @param {PinData} pinData
     */
    static async updatePin(pinData) {
        // Check visibility before updating
        const { PinManager } = await import('./manager-pins.js');
        const userId = game.user?.id || '';
        
        if (this._isOnViewedLevel(pinData) && this._canUserSeePin(pinData, userId, PinManager) && !PinManager._isHiddenByFilter(pinData)) {
            // User can see the pin - create or update it
            PinDOMElement.createOrUpdatePin(pinData.id, pinData);
            await this._applyVisibilityForPin(pinData);
        } else {
            // User can no longer see the pin - remove it if it exists
            if (PinDOMElement._pins.has(pinData.id)) {
                PinDOMElement.removePin(pinData.id);
            }
        }
    }

    static async _applyVisibilityForPin(pinData) {
        const pinElement = PinDOMElement._pins.get(pinData.id);
        if (!pinElement) return;
        const { PinManager } = await import('./manager-pins.js');
        const hiddenByFilter = PinManager._isHiddenByFilter(pinData);
        const accessMode = _getPinAccessMode(pinData);
        const userId = game.user?.id || '';
        const canEdit = PinManager._canEdit(pinData, userId);
        pinElement.dataset.interaction = (accessMode === 'private' && !canEdit) ? 'locked' : 'enabled';
        if (hiddenByFilter) {
            pinElement.style.display = 'none';
            pinElement.dataset.hiddenByFilter = 'true';
        } else {
            delete pinElement.dataset.hiddenByFilter;
            pinElement.style.display = '';
        }
        PinDOMElement._scheduleUpdate(); // a filtered-out pin leaves its cluster's count

        if (game.user?.isGM && _isPinHiddenFromPlayers(pinData)) {
            pinElement.dataset.gmHidden = 'true';
        } else {
            delete pinElement.dataset.gmHidden;
        }

        const badge = pinElement.querySelector('.blacksmith-pin-gm-indicator');
        const badgeIcon = badge?.querySelector('i');
        if (badge && badgeIcon) {
            if (!game.user?.isGM) {
                badge.hidden = true;
            } else if (_isPinGmOnlyAccess(pinData)) {
                badgeIcon.className = PIN_ACCESS_ICONS.gm;
                badge.hidden = false;
            } else if (_getPinAccessMode(pinData) === 'private') {
                badgeIcon.className = PIN_ACCESS_ICONS.private;
                badge.hidden = false;
            } else {
                badge.hidden = true;
            }
        }
        pinElement.style.opacity = String(_getPinDisplayOpacity(pinData));
        void this._applyTargetStatus(pinData);
    }

    /**
     * Show the broken-link glyph on a pin whose declared target no longer exists. Only the GM and the pin's
     * owners see it: a player cannot act on it, and a missing document looks the same as one they may not open.
     * @param {PinData} pinData
     * @private
     */
    static async _applyTargetStatus(pinData) {
        const pinElement = PinDOMElement._pins.get(pinData.id);
        if (!pinElement) return;
        try {
            const { PinManager } = await import('./manager-pins.js');
            const canEdit = PinManager._canEdit(pinData, game.user?.id || '');
            const status = canEdit ? await PinManager.resolvePinTarget(pinData) : null;
            // The node may have been replaced or removed while the document resolved
            if (PinDOMElement._pins.get(pinData.id) !== pinElement) return;
            PinDOMElement._setBrokenIndicator(pinElement, !!status?.broken);
        } catch (_err) {
            /* a failed check must never break drawing a pin */
        }
    }

    /**
     * Re-check every drawn pin's target. Runs after a document is deleted.
     */
    static async refreshTargetStatus() {
        const { PinManager } = await import('./manager-pins.js');
        for (const pinId of [...PinDOMElement._pins.keys()]) {
            const pin = PinManager.get(pinId);
            if (pin) await this._applyTargetStatus(pin);
        }
    }

    static _getVisibilityState(pinData) {
        return _getPinVisibilityMode(pinData);
    }

    /**
     * Is the pin on the level this client is looking at. A pin with no level is on every level, and so is one whose
     * level the scene no longer has: a deleted floor must not take its pins out of the world.
     * Kept apart from `_canUserSeePin`, which also answers who may be pinged or panned to, and that is not a level question.
     * @param {PinData} pinData
     * @returns {boolean}
     */
    static _isOnViewedLevel(pinData) {
        const levelId = pinData?.level;
        if (!levelId) return true;
        const viewed = canvas?.level?.id;
        if (!viewed) return true;
        if (!canvas.scene?.levels?.has?.(levelId)) return true;
        return viewed === levelId;
    }

    static _canUserSeePin(pinData, userId, PinManager) {
        if (!pinData || !PinManager?._canView(pinData, userId)) return false;
        if (game.user?.isGM) return true;
        const visibilityMode = _getPinVisibilityMode(pinData);
        if (visibilityMode === 'hidden') {
            return PinManager._canEdit(pinData, userId);
        }
        return true;
    }

    /**
     * Decide which scene to sync against the DOM overlay. Avoids applying one scene's pin list
     * while Foundry's active canvas scene has already changed (v13 / v14 migration-safe `canvas` usage).
     * @returns {{ mode: 'full', sceneId: string } | { mode: 'domOnly' } | { mode: 'skip' }}
     * @private
     */
    static _filterSyncContext() {
        const canvasSceneId = canvas?.ready && canvas.scene?.id ? canvas.scene.id : null;
        const loadedId = this._currentSceneId;
        if (loadedId && canvasSceneId && loadedId !== canvasSceneId) {
            return { mode: 'skip' };
        }
        const sceneId = loadedId || canvasSceneId || null;
        if (sceneId) return { mode: 'full', sceneId };
        return { mode: 'domOnly' };
    }

    static async applyVisibilityFilters() {
        if (!PinDOMElement._isInitialized) return;
        const gen = ++this._visibilityFilterSyncGen;
        const { PinManager } = await import('./manager-pins.js');
        if (gen !== this._visibilityFilterSyncGen) return;

        if (PinDOMElement._container) {
            if (PinManager.isGlobalHidden()) PinDOMElement._container.dataset.hidden = 'true';
            else delete PinDOMElement._container.dataset.hidden;
        }
        if (gen !== this._visibilityFilterSyncGen) return;

        const ctx = this._filterSyncContext();
        if (ctx.mode === 'skip') return;

        if (ctx.mode === 'full') {
            if (PinManager.isGlobalHidden()) {
                for (const pinId of [...PinDOMElement._pins.keys()]) {
                    if (gen !== this._visibilityFilterSyncGen) return;
                    PinDOMElement.removePin(pinId);
                }
                return;
            }

            const allPins = PinManager.list({ sceneId: ctx.sceneId, includeHiddenByFilter: true }) || [];
            if (gen !== this._visibilityFilterSyncGen) return;

            if (allPins.length === 0) {
                for (const pinId of [...PinDOMElement._pins.keys()]) {
                    if (gen !== this._visibilityFilterSyncGen) return;
                    PinDOMElement.forgetPin(pinId);
                }
                return;
            }

            const idsInScene = new Set(allPins.map(p => p?.id).filter(Boolean));
            for (const pinData of allPins) {
                if (!pinData?.id) continue;
                await this.updatePin(pinData);
                if (gen !== this._visibilityFilterSyncGen) return;
            }
            for (const pinId of [...PinDOMElement._pins.keys()]) {
                if (gen !== this._visibilityFilterSyncGen) return;
                if (!idsInScene.has(pinId)) PinDOMElement.forgetPin(pinId);
            }
        } else {
            for (const [pinId] of PinDOMElement._pins.entries()) {
                if (gen !== this._visibilityFilterSyncGen) return;
                const pinData = PinManager.get(pinId);
                if (pinData) {
                    await this._applyVisibilityForPin(pinData);
                }
            }
        }
    }

    /**
     * Play add-to-canvas animation (same as ping: bounce, pulse, etc.) and optional sound. Call after the pin is rendered (e.g. after place() or create() with placement).
     * @param {string} pinId
     * @param {{ animation?: string | null; sound?: string | null }} options
     * @returns {Promise<void>}
     */
    static async playAddAnimation(pinId, options = {}) {
        const { animation, sound } = options;
        if (!animation) return;
        const pinElement = PinDOMElement._pins.get(pinId);
        if (!pinElement) return;
        await this.ping(pinId, { animation, sound: sound ?? null, loops: 1 });
    }

    /**
     * Play delete animation (fade, dissolve, or scale-small) then resolve. Does not remove the pin; caller should call removePin after.
     * @param {string} pinId
     * @param {{ animation: string | null; sound?: string | null }} options - animation: 'fade' | 'dissolve' | 'scale-small', sound: optional
     * @returns {Promise<void>}
     */
    static async playDeleteAnimation(pinId, options = {}) {
        const { animation, sound } = options;
        const validDelete = ['fade', 'dissolve', 'scale-small'];
        if (!animation || !validDelete.includes(animation)) return;
        const pinElement = PinDOMElement._pins.get(pinId);
        if (!pinElement) return;
        if (sound) {
            try {
                const soundPath = this._resolveSoundPath(sound);
                if (soundPath) await foundry.audio.AudioHelper.play({ src: soundPath, volume: 0.8, loop: false }, false);
            } catch (err) {
                console.warn('BLACKSMITH | PINS Delete sound failed:', err);
            }
        }
        pinElement.classList.add(`blacksmith-pin-delete-${animation}`);
        await new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                pinElement.removeEventListener('animationend', onEnd);
                resolve();
            };
            const onEnd = () => finish();
            pinElement.addEventListener('animationend', onEnd);
            const duration = animation === 'scale-small' ? 400 : 350;
            setTimeout(finish, duration);
        });
    }

    /**
     * Remove a pin from the renderer
     * @param {string} pinId
     */
    static removePin(pinId) {
        PinDOMElement.removePin(pinId);
    }

    /**
     * Remove a pin that is gone for good, forgetting any live position it had.
     * @param {string} pinId
     */
    static forgetPin(pinId) {
        PinDOMElement.forgetPin(pinId);
    }

    /**
     * Refresh/re-render a single pin by forcing a rebuild of its icon element.
     * Useful for edge cases where update() doesn't fully refresh the visual.
     * Note: This should rarely be needed as update() now handles icon/image type changes automatically.
     * @param {string} pinId - The pin ID to refresh
     * @param {import('./manager-pins.js').PinGetOptions} [options] - Optional sceneId
     * @returns {Promise<boolean>} - True if pin was refreshed, false if not found
     */
    static async refreshPin(pinId, options = {}) {
        const { PinManager } = await import('./manager-pins.js');
        const pinData = PinManager.get(pinId, options);
        
        if (!pinData) {
            return false;
        }
        
        // Force refresh by removing icon type tracking, then rebuilding
        const pinElement = PinDOMElement._pins.get(pinId);
        if (pinElement) {
            const iconElement = pinElement.querySelector('.blacksmith-pin-icon');
            if (iconElement) {
                // Remove icon type tracking to force rebuild
                delete iconElement.dataset.iconType;
            }
        }
        
        // Rebuild the pin with fresh data
        await this.updatePin(pinData);
        return true;
    }

    /**
     * Draw a pin at a client-local position. See `PinsAPI.setLivePosition`.
     * @param {string} pinId
     * @param {{x: number, y: number}} position
     * @param {{draggable?: boolean}} [options]
     */
    static setLivePosition(pinId, position, options) {
        PinDOMElement.setLivePosition(pinId, position, options);
    }

    /**
     * @param {string} pinId
     * @returns {boolean}
     */
    static clearLivePosition(pinId) {
        return PinDOMElement.clearLivePosition(pinId);
    }

    /**
     * @param {string} pinId
     * @returns {{x: number, y: number}|null}
     */
    static getLivePosition(pinId) {
        return PinDOMElement.getLivePosition(pinId);
    }

    /**
     * Clear all pins
     */
    static clear() {
        PinDOMElement.clear();
        this._currentSceneId = null;
        this._currentLevelId = null;
        this._visibilityFilterSyncGen++;
    }

    /**
     * Get pin element by ID (for compatibility)
     * @param {string} pinId
     * @returns {HTMLElement | null}
     */
    static getPin(pinId) {
        return PinDOMElement._pins.get(pinId) || null;
    }

    /**
     * Resolve sound path - accepts full path or blacksmith sound name
     * @param {string} sound - Full path or sound name (e.g., 'interface-ping-01' or 'modules/.../sound.mp3')
     * @returns {string} - Full sound path
     * @private
     */
    static _resolveSoundPath(sound) {
        if (!sound) return null;
        
        // If it's already a full path (starts with 'modules/' or 'http'), return as-is
        if (sound.startsWith('modules/') || sound.startsWith('http://') || sound.startsWith('https://') || sound.startsWith('/')) {
            return sound;
        }
        
        // Otherwise, treat as blacksmith sound name
        // Add .mp3 if not present
        const soundFile = sound.endsWith('.mp3') ? sound : `${sound}.mp3`;
        return `modules/${MODULE.ID}/sounds/${soundFile}`;
    }

    /**
     * Ping (animate) a pin to draw attention
     * @param {string} pinId
     * @param {Object} options
     * @param {string | string[]} options.animation - Animation type, or array of types to run in sequence (e.g. ['scale-large', 'ripple'] like built-in 'ping')
     * @param {number} [options.loops=1] - Number of times to loop animation (ignored when untilStopped is true)
     * @param {boolean} [options.broadcast=false] - If true, show to all users
     * @param {boolean} [options.untilStopped=false] - If true, run animation until controller.stop() is called; returns { stop, promise } instead of resolving when done
     * @param {string} [options.sound] - Sound path (full path or blacksmith sound name like 'interface-ping-01')
     * @returns {Promise<void> | Promise<{ stop: () => void, promise: Promise<void> }>}
     */
    static async ping(pinId, options = {}) {
        const { animation, loops = 1, broadcast = false, untilStopped = false, sound } = options;
        
        const validAnimations = [
            'ping', 'pulse', 'ripple', 'flash', 'glow', 'bounce',
            'scale-small', 'scale-medium', 'scale-large',
            'rotate', 'shake'
        ];
        
        const animations = Array.isArray(animation) ? animation : [animation];
        if (animations.length === 0 || !animations.every((a) => validAnimations.includes(a))) {
            const invalid = animations.find((a) => !validAnimations.includes(a));
            console.warn(`BLACKSMITH | PINS Invalid animation type: ${invalid ?? animation}. Valid types: ${validAnimations.join(', ')}`);
            return untilStopped ? Promise.resolve({ stop: () => {}, promise: Promise.resolve() }) : undefined;
        }
        
        const effectiveSound = sound ?? (animations.length === 1 && animations[0] === 'ping' ? 'interface-ping-01' : null);
        
        const pinElement = PinDOMElement._pins.get(pinId);
        if (!pinElement) {
            console.warn(`BLACKSMITH | PINS Cannot ping pin ${pinId}: pin element not found`);
            return untilStopped ? Promise.resolve({ stop: () => {}, promise: Promise.resolve() }) : undefined;
        }

        if (untilStopped) {
            const controller = new AbortController();
            const signal = controller.signal;
            const runLoop = async () => {
                try {
                    while (!signal.aborted) {
                        for (const anim of animations) {
                            if (signal.aborted) break;
                            await PinDOMElement._runOneAnimationStep(pinElement, anim, signal);
                        }
                    }
                } catch (e) {
                    if (e?.name !== 'AbortError') console.warn('BLACKSMITH | PINS Ping untilStopped error:', e);
                }
            };
            const promise = runLoop();
            if (effectiveSound && !signal.aborted) {
                try {
                    const soundPath = PinRenderer._resolveSoundPath(effectiveSound);
                    await foundry.audio.AudioHelper.play({ src: soundPath, volume: 0.8, loop: false }, false);
                } catch (err) {
                    console.warn(`BLACKSMITH | PINS Failed to play sound: ${effectiveSound}`, err);
                }
            }
            return Promise.resolve({
                stop: () => controller.abort(),
                promise
            });
        }
        
        // One-shot or fixed loops: run sequence loops times
        if (broadcast) {
            const { PinManager } = await import('./manager-pins.js');
            const userId = game.user?.id || '';
            const pinData = PinManager.get(pinId);
            
            if (!pinData || !this._canUserSeePin(pinData, userId, PinManager)) {
                console.warn(`BLACKSMITH | PINS Cannot broadcast ping for pin ${pinId}: user cannot view pin`);
            } else {
                const { SocketManager } = await import('./manager-sockets.js');
                const socket = SocketManager.getSocket();
                if (socket) {
                    socket.executeForOthers('pingPin', {
                        pinId,
                        animation: animations,
                        loops,
                        sound: effectiveSound || null
                    });
                } else {
                    console.warn('BLACKSMITH | PINS Socket not ready, broadcast ping not sent');
                }
            }
        }
        
        if (effectiveSound) {
            try {
                const soundPath = PinRenderer._resolveSoundPath(effectiveSound);
                await foundry.audio.AudioHelper.play({ src: soundPath, volume: 0.8, loop: false }, false);
            } catch (err) {
                console.warn(`BLACKSMITH | PINS Failed to play sound: ${effectiveSound}`, err);
            }
        }
        
        for (let L = 0; L < loops; L++) {
            for (const anim of animations) {
                await PinDOMElement._runOneAnimationStep(pinElement, anim, null);
            }
        }
    }

    /**
     * Cleanup on module unload
     */
    static cleanup() {
        this.clear();
        PinDOMElement.cleanup();
    }
}
