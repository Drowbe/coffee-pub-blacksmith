// ==================================================================
// ===== PINS SCHEMA – data model, validation, migration ============
// ==================================================================
// Phase 1.1: Pin data structure, defaults, validation, migration.
// Used by manager-pins.js. No rendering or canvas logic here.
// ==================================================================

import { MODULE } from './const.js';
import { postConsoleAndNotification } from './api-core.js';

// ------------------------------------------------------------------
// Types (JSDoc only)
// ------------------------------------------------------------------

/**
 * @typedef {Object} PinData
 * @property {string} id
 * @property {number} [x] - Omit for unplaced pins
 * @property {number} [y] - Omit for unplaced pins
 * @property {string} [sceneId] - Returned by API for placed pins; storage remains implicit via containing scene flags
 * @property {string} [level] - The id of the scene level (Foundry v14) the pin sits on. Absent means every level: a pin made on a scene with one level, any pin from before levels, and any pin whose level the scene no longer has. Placing a pin on a scene with more than one level stamps the level being viewed.
 * @property {{ w: number; h: number }} size
 * @property {{ fill?: string; stroke?: string; strokeWidth?: number; alpha?: number; iconColor?: string }} style
 * @property {string} [text] - Text content to display
 * @property {string} [image] - Font Awesome class string, image URL, or (when iconText is not set) used for pin center
 * @property {string} [iconText] - Text to display in pin center instead of icon/image; inherits icon styling (iconColor, scaling)
 * @property {'circle' | 'square' | 'none' | 'rectangle'} [shape] - Pin shape: 'circle' (default), 'square' (rounded corners, forced square), 'rectangle' (rounded corners, free aspect ratio), or 'none' (icon only, no background)
 * @property {boolean} [dropShadow] - Whether to show drop shadow (default: true)
 * @property {'under' | 'over' | 'above' | 'right' | 'left' | 'arc-above' | 'arc-below'} [textLayout] - Text layout: 'under' (below), 'over' (centered over), 'above' (above pin), 'right' (right of pin, left-aligned), 'left' (left of pin, right-aligned), 'arc-above' (curved above pin), 'arc-below' (curved below pin). Legacy 'around' is treated as 'arc-below'.
 * @property {'always' | 'hover' | 'never' | 'gm'} [textDisplay] - Text display mode: 'always' (default), 'hover', 'never', or 'gm' (GM only)
 * @property {boolean} [calloutInheritAction] - Whether pressing the pin's callout does what a double-click on the pin does. Default false.
 * @property {'never' | 'hover'} [calloutDisplay] - Whether a data box (api.callout) opens while the pointer is on the pin: 'never' (default) or 'hover'. Its content is the pin's own data plus `config.callout` ({ subtitle, badges, body, rows, footer }).
 * @property {{ width?: number; fill?: string; stroke?: string; strokeWidth?: number; iconColor?: string; dropShadow?: boolean; textColor?: string; textSize?: number }} [calloutStyle] - How the pin's callout looks: the pin's own design options (size as `width`, background, border, icon colour, drop shadow) and its text options (colour, size). Colours are hex.
 * @property {{ mode?: 'pin' | 'none' | 'custom'; src?: string; fit?: string; zoom?: number }} [calloutImage] - The callout's picture: 'pin' (default) mirrors the pin's own image or icon, 'none' shows no picture, 'custom' shows `src` with the pin image's fit and zoom options.
 * @property {string} [textColor] - Text color (default: '#ffffff')
 * @property {number} [textSize] - Text size in pixels (default: 12)
 * @property {number} [textMaxLength] - Maximum text length before ellipsis (default: 0 = no limit)
 * @property {number} [textMaxWidth] - Max characters per line before wrap (default: 0 = single line); break at word boundary
 * @property {boolean} [textScaleWithPin] - Whether text scales with pin size based on zoom (default: true). If false, text stays fixed size.
 * @property {boolean} [rotatable] - Whether this pin can be turned with Shift + wheel. Absent means follow the pin's type (its taxonomy `rotatable` flag); an explicit true or false overrides the type for this pin.
 * @property {number} [rotation] - How far the pin's icon or image is turned, in degrees clockwise, 0 facing down the screen like a Foundry tile. Normalised to [0, 360). Absent means 0; the text label never turns.
 * @property {string} [type] - Pin category key (e.g., 'note', 'quest', 'location', 'npc'). Defaults to 'default' if not specified. Used for filtering and organization.
 * @property {string[]} [tags] - User-facing classification tags. Supports registered and freeform values. Defaults to [].
 * @property {boolean} [allowDuplicatePins] - If true, the same source (e.g. one journal page) may have multiple pins on the map; if false (default), one pin per source (creating replaces existing).
 * @property {number} [order] - Stack order for CSS z-index. Higher values render on top. Default 0. Adjusted via Bring to Front / Send to Back.
 * @property {{ hover?: { animation?: string | null; sound?: string | null }; click?: { animation?: string | null; sound?: string | null }; doubleClick?: { animation?: string | null; sound?: string | null }; delete?: { animation?: string | null; sound?: string | null }; add?: { animation?: string | null; sound?: string | null } }} [eventAnimations] - Optional animations and sounds for hover, click, double-click, delete, and add (when pin is placed on canvas). Default: all none.
 * @property {Record<string, unknown>} config
 * @property {string} moduleId
 * @property {{ default: number; users?: Record<string, number> }} ownership
 * @property {number} version
 */

// ------------------------------------------------------------------
// Icon normalization (Notes-compatible contract: store FA as class string, images as URL; no HTML)
// ------------------------------------------------------------------

/**
 * Normalize Font Awesome class list: dedupe tokens, no repeated fa-solid, extract from <i> if needed.
 * @param {string} value - Raw value (HTML or class string)
 * @returns {string} - Deduplicated class string e.g. "fa-solid fa-book-open", or ""
 */
export function normalizeFaClassList(value) {
    if (typeof value !== 'string') return '';
    const classMatch = value.trim().startsWith('<i')
        ? value.match(/class=["']([^"']+)["']/i)?.[1]
        : value;
    const tokens = String(classMatch || '')
        .split(/\s+/)
        .map((token) => token.trim())
        .filter(Boolean);
    const deduped = Array.from(new Set(tokens));
    if (!deduped.some((token) => token.startsWith('fa-') || token.startsWith('fa'))) {
        return '';
    }
    return deduped.join(' ');
}

/**
 * Normalize pin image for storage: FA → class string only, image → URL only. No HTML in storage.
 * @param {string} value - Raw value (HTML, class string, or URL)
 * @returns {string} - "fa-solid fa-book-open" or "icons/svg/book.svg", or "" if empty/invalid
 */
export function normalizePinImageForStorage(value) {
    if (!value) return '';
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('<img')) {
        const match = trimmed.match(/src=["']([^"']+)["']/i);
        return (match?.[1] || '').trim();
    }
    if (trimmed.startsWith('<i')) {
        return normalizeFaClassList(trimmed);
    }
    if (trimmed.includes('fa-') || trimmed.startsWith('fa')) {
        return normalizeFaClassList(trimmed);
    }
    return trimmed;
}

/**
 * Normalize text layout values to canonical tokens.
 * @param {string} value
 * @returns {'under' | 'over' | 'above' | 'right' | 'left' | 'arc-above' | 'arc-below' | ''} - Empty string if invalid.
 */
export function normalizeTextLayout(value) {
    if (value == null) return '';
    const raw = String(value).trim().toLowerCase();
    if (!raw) return '';
    const normalized = raw.replace(/_/g, '-').replace(/\s+/g, '-');
    if (normalized === 'below' || normalized === 'bottom') return 'under';
    if (normalized === 'top') return 'above';
    if (normalized === 'around') return 'arc-below';
    if (normalized === 'arcabove' || normalized === 'arc-above') return 'arc-above';
    if (normalized === 'arcbelow' || normalized === 'arc-below') return 'arc-below';
    if (normalized.includes('arc') && normalized.includes('above')) return 'arc-above';
    if (normalized.includes('arc') && normalized.includes('below')) return 'arc-below';
    if (normalized === 'under' || normalized === 'over' || normalized === 'above' || normalized === 'right' || normalized === 'left') {
        return /** @type {'under' | 'over' | 'above' | 'right' | 'left'} */ (normalized);
    }
    return '';
}

/**
 * Normalize a pin group key for storage and filtering.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizePinGroup(value) {
    if (value == null) return '';
    const raw = String(value).trim();
    if (!raw) return '';
    return raw.toLowerCase().replace(/\s+/g, '-');
}

/**
 * Normalize tag array for storage and filtering.
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizePinTags(value) {
    const arr = Array.isArray(value)
        ? value
        : (typeof value === 'string' ? value.split(',') : []);
    const normalized = arr
        .map((entry) => normalizePinGroup(entry))
        .filter(Boolean);
    return Array.from(new Set(normalized));
}

// ------------------------------------------------------------------
// Constants
// ------------------------------------------------------------------

/** Current pin data schema version. Bump when format changes and add migration. */
/**
 * Normalise a rotation to degrees in [0, 360), rounded to two decimals so repeated steps do not drift.
 * @param {unknown} value
 * @returns {number | null} null when the value is not a finite number
 */
export function normalizePinRotation(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const turned = ((value % 360) + 360) % 360;
    const rounded = Math.round(turned * 100) / 100;
    return rounded >= 360 ? 0 : rounded;
}

export const PIN_SCHEMA_VERSION = 7;

/** Canonical pin-editing tokens in `config.blacksmithAccess`. */
export const PIN_ACCESS_CANONICAL = Object.freeze(['gm', 'private', 'public']);

/** Canonical pin-visibility tokens in `config.blacksmithVisibility`. */
export const PIN_VISIBILITY_CANONICAL = Object.freeze(['visible', 'hidden']);

/**
 * Normalize `config.blacksmithAccess` (pin editing).
 * @param {unknown} value
 * @returns {'gm' | 'private' | 'public'}
 */
export function normalizeBlacksmithAccess(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'gm' || raw === 'private' || raw === 'public') return raw;
    if (raw === 'none' || raw === 'read') return 'gm';
    if (raw === 'pin') return 'private';
    if (raw === 'full') return 'public';
    return 'gm';
}

/**
 * Normalize `config.blacksmithVisibility` (pin visibility).
 * @param {unknown} value
 * @returns {'visible' | 'hidden'}
 */
export function normalizeBlacksmithVisibility(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'visible' || raw === 'hidden') return raw;
    if (raw === 'owner') return 'visible';
    return 'visible';
}

/** Default values per architecture (apply when creating/validating, not stored if omitted). */
export const PIN_DEFAULTS = Object.freeze({
    size: { w: 32, h: 32 },
    style: { fill: '#000000', stroke: '#ffffff', strokeWidth: 2, alpha: 1, iconColor: '#ffffff' },
    shape: 'circle', // 'circle' | 'square' | 'rectangle' | 'none'
    dropShadow: true,
    textLayout: 'under', // 'under' | 'over' | 'above' | 'right' | 'left' | 'arc-above' | 'arc-below'
    textDisplay: 'hover', // 'always' | 'hover' | 'never' | 'gm'
    calloutInheritAction: false, // pressing the callout runs the pin's double-click action (utility-pin-callout.js)
    calloutDisplay: 'never', // 'never' | 'hover': the data box shown while the pointer is on the pin (utility-pin-callout.js)
    calloutStyle: { width: 280, fill: '#222222', stroke: '#3d3d3d', strokeWidth: 1, iconColor: '#ffffff', dropShadow: true, textColor: '#ffffff', textSize: 12 },
    calloutImage: { mode: 'pin', src: '', fit: 'cover', zoom: 1 },
    textColor: '#ffffff',
    textSize: 12,
    textMaxLength: 0, // 0 = no limit
    textMaxWidth: 0, // 0 = single line; >0 = max chars per line, break at word
    textScaleWithPin: true, // If true, text scales with zoom; if false, text stays fixed size
    type: 'default', // Pin category key - defaults to 'default' if not specified
    tags: [], // User-facing classification tags
    allowDuplicatePins: false, // If true, same source (e.g. journal page) can have multiple pins on the map
    order: 0, // Stack order: higher values render on top; adjusted via Bring to Front / Send to Back
    version: PIN_SCHEMA_VERSION,
    ownership: { default: 0 },
    imageFit: 'cover', // 'fill' | 'contain' | 'cover' | 'none' | 'scale-down' | 'zoom'
    imageZoom: 1, // When imageFit is 'zoom': 1 = same as cover, 1.5 = 50% zoom in (clamped 1–2)
    config: {}
});

/**
 * A pin's callout picture, checked field by field over `base` like the style is. `fit` and `zoom` are the pin image's own options.
 * @param {object} value
 * @param {object} [base]
 * @returns {NonNullable<PinData['calloutImage']>}
 */
export function normalizeCalloutImage(value, base = PIN_DEFAULTS.calloutImage) {
    const out = { ...PIN_DEFAULTS.calloutImage, ...base };
    if (!value || typeof value !== 'object') return out;
    if (value.mode === 'pin' || value.mode === 'none' || value.mode === 'custom') out.mode = value.mode;
    if (typeof value.src === 'string') out.src = value.src.trim();
    if (['cover', 'contain', 'fill', 'none', 'scale-down', 'zoom'].includes(value.fit)) out.fit = value.fit;
    const zoom = Number(value.zoom);
    if (value.zoom !== '' && value.zoom != null && Number.isFinite(zoom)) out.zoom = Math.max(1, Math.min(2, zoom));
    return out;
}

/**
 * A pin's callout style, checked field by field over `base`: a value that is not valid is dropped and the
 * earlier one kept, so a half-typed colour never reaches the callout. Colours are hex only -- the callout
 * API accepts nothing else.
 * @param {object} value - The style, or a part of it
 * @param {object} [base] - What it is merged over
 * @returns {NonNullable<PinData['calloutStyle']>}
 */
export function normalizeCalloutStyle(value, base = PIN_DEFAULTS.calloutStyle) {
    const out = { ...PIN_DEFAULTS.calloutStyle, ...base };
    if (!value || typeof value !== 'object') return out;
    const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim())) ? v.trim() : null;
    const whole = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null; };
    for (const key of ['fill', 'stroke', 'iconColor', 'textColor']) {
        const colour = hex(value[key]);
        if (colour) out[key] = colour;
    }
    const width = value.width === '' ? null : whole(value.width, 160, 480);
    if (width != null) out.width = width;
    const strokeWidth = value.strokeWidth === '' ? null : whole(value.strokeWidth, 0, 8);
    if (strokeWidth != null) out.strokeWidth = strokeWidth;
    const textSize = value.textSize === '' ? null : whole(value.textSize, 8, 32);
    if (textSize != null) out.textSize = textSize;
    if (typeof value.dropShadow === 'boolean') out.dropShadow = value.dropShadow;
    return out;
}

// ------------------------------------------------------------------
// Migration map: version -> (pin) => migrated pin
// ------------------------------------------------------------------

const MIGRATION_MAP = new Map();

// Migration from v1 to v2: Add type field with default 'default'
MIGRATION_MAP.set(2, (pin) => {
    const migrated = { ...pin };
    // If type doesn't exist, set to 'default'
    if (migrated.type == null || migrated.type === '') {
        migrated.type = 'default';
    }
    return migrated;
});

// Migration from v2 to v3: Add group/tags fields
MIGRATION_MAP.set(3, (pin) => {
    const migrated = { ...pin };
    if (migrated.group == null) migrated.group = '';
    if (!Array.isArray(migrated.tags)) migrated.tags = [];
    return migrated;
});

// Migration from v3 to v4: Remove group field — promote non-empty group values into tags
MIGRATION_MAP.set(4, (pin) => {
    const migrated = { ...pin };
    const group = typeof migrated.group === 'string' ? migrated.group.trim().toLowerCase() : '';
    if (group) {
        const tags = Array.isArray(migrated.tags) ? [...migrated.tags] : [];
        if (!tags.includes(group)) tags.push(group);
        migrated.tags = tags;
    }
    delete migrated.group;
    return migrated;
});

// Migration from v4 to v5: Rename type 'journal-page' → 'journal-pin' (type describes what pin represents, not source)
MIGRATION_MAP.set(5, (pin) => {
    const migrated = { ...pin };
    if (migrated.type === 'journal-page') migrated.type = 'journal-pin';
    return migrated;
});

// Migration from v5 to v6: Decouple legacy access presets from visibility — canonical `blacksmithAccess` + preserved `blacksmithVisibility`
MIGRATION_MAP.set(6, (pin) => {
    const migrated = foundry.utils.deepClone(pin);
    const NONE = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
    const LIMITED = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.LIMITED ?? 1;
    const OBSERVER = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2;
    const OWNER = foundry.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
    const cfg = typeof migrated.config === 'object' && migrated.config && !Array.isArray(migrated.config)
        ? { ...migrated.config }
        : {};
    const rawDefault = typeof migrated.ownership?.default === 'number' ? migrated.ownership.default : NONE;
    const ownershipDefault = rawDefault === LIMITED ? OBSERVER : rawDefault;
    const rawAccess = String(cfg.blacksmithAccess || '').trim().toLowerCase();
    let legacyAccess = 'read';
    if (ownershipDefault <= NONE) legacyAccess = 'none';
    else if (ownershipDefault >= OWNER) legacyAccess = 'full';
    else if (rawAccess === 'pin') legacyAccess = 'pin';

    let vis = String(cfg.blacksmithVisibility || 'visible').trim().toLowerCase();
    if (!['visible', 'hidden', 'owner'].includes(vis)) vis = 'visible';

    if (legacyAccess === 'none') {
        cfg.blacksmithAccess = 'gm';
        cfg.blacksmithVisibility = 'hidden';
    } else if (legacyAccess === 'read') {
        cfg.blacksmithAccess = 'gm';
        cfg.blacksmithVisibility = vis;
    } else if (legacyAccess === 'pin') {
        cfg.blacksmithAccess = 'private';
        cfg.blacksmithVisibility = vis;
    } else {
        cfg.blacksmithAccess = 'public';
        cfg.blacksmithVisibility = vis;
    }

    migrated.config = cfg;
    return migrated;
});

// Migration from v6 to v7: Drop `owner` visibility — map to `visible` (solo pins use ownership instead)
MIGRATION_MAP.set(7, (pin) => {
    const migrated = foundry.utils.deepClone(pin);
    const cfg = typeof migrated.config === 'object' && migrated.config && !Array.isArray(migrated.config)
        ? { ...migrated.config }
        : {};
    cfg.blacksmithVisibility = normalizeBlacksmithVisibility(cfg.blacksmithVisibility);
    migrated.config = cfg;
    return migrated;
});

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

function _log(msg, detail = '') {
    // Silent - validation messages not needed in production
}

/**
 * Apply defaults to partial pin data. Does not mutate input.
 * @param {Partial<PinData>} partial
 * @returns {PinData}
 */
export function applyDefaults(partial) {
    const config = (partial && typeof partial === 'object' && partial.config && typeof partial.config === 'object' && !Array.isArray(partial.config))
        ? partial.config
        : null;
    const normalizedTextLayout = normalizeTextLayout(partial?.textLayout);
    const configTextLayout = normalizeTextLayout(
        config?.blacksmithTextLayout
        ?? config?._blacksmithTextLayout
        ?? config?.pinTextConfig?.textLayout
        ?? config?.textLayout
        ?? config?.notePinTextLayout
    );
    const textLayoutCandidate = (() => {
        if (configTextLayout && (!normalizedTextLayout || (normalizedTextLayout === 'under' && configTextLayout !== 'under'))) {
            return configTextLayout;
        }
        return normalizedTextLayout;
    })();
    const base = {
        id: '',
        x: undefined,
        y: undefined,
        size: { ...PIN_DEFAULTS.size },
        style: { ...PIN_DEFAULTS.style },
        shape: PIN_DEFAULTS.shape,
        text: undefined,
        image: undefined,
        iconText: undefined,
        type: PIN_DEFAULTS.type, // Always set default type
        tags: [...PIN_DEFAULTS.tags],
        config: { ...(PIN_DEFAULTS.config) },
        moduleId: '',
        ownership: { ...PIN_DEFAULTS.ownership },
        version: PIN_SCHEMA_VERSION,
        // Optional design fields so returned pin always has them (persists arc-above/arc-below after refresh)
        dropShadow: PIN_DEFAULTS.dropShadow,
        textLayout: PIN_DEFAULTS.textLayout,
        textDisplay: PIN_DEFAULTS.textDisplay,
        calloutDisplay: PIN_DEFAULTS.calloutDisplay,
        calloutInheritAction: PIN_DEFAULTS.calloutInheritAction,
        calloutStyle: { ...PIN_DEFAULTS.calloutStyle },
        calloutImage: { ...PIN_DEFAULTS.calloutImage },
        textColor: PIN_DEFAULTS.textColor,
        textSize: PIN_DEFAULTS.textSize,
        textMaxLength: PIN_DEFAULTS.textMaxLength,
        textMaxWidth: PIN_DEFAULTS.textMaxWidth,
        textScaleWithPin: PIN_DEFAULTS.textScaleWithPin,
        imageFit: PIN_DEFAULTS.imageFit,
        imageZoom: PIN_DEFAULTS.imageZoom,
        allowDuplicatePins: PIN_DEFAULTS.allowDuplicatePins,
        order: PIN_DEFAULTS.order
    };
    if (partial.imageFit != null && ['fill', 'contain', 'cover', 'none', 'scale-down', 'zoom'].includes(String(partial.imageFit).toLowerCase())) {
        base.imageFit = String(partial.imageFit).toLowerCase();
    }
    if (typeof partial.imageZoom === 'number' && Number.isFinite(partial.imageZoom)) {
        base.imageZoom = Math.max(1, Math.min(2, partial.imageZoom));
    } else if (base.imageZoom === undefined) {
        base.imageZoom = PIN_DEFAULTS.imageZoom;
    }
    if (partial.id != null) base.id = String(partial.id).trim();
    if (typeof partial.x === 'number' && Number.isFinite(partial.x)) base.x = partial.x;
    if (typeof partial.y === 'number' && Number.isFinite(partial.y)) base.y = partial.y;
    // Stored only when stated: a pin with no level is on every level, so the key is not a default to fill in.
    if (typeof partial.level === 'string' && partial.level.trim()) base.level = partial.level.trim();
    if (partial.size != null && typeof partial.size === 'object') {
        if (typeof partial.size.w === 'number') base.size.w = partial.size.w;
        if (typeof partial.size.h === 'number') base.size.h = partial.size.h;
    }
    if (partial.style != null && typeof partial.style === 'object') {
        if (partial.style.fill != null) base.style.fill = String(partial.style.fill);
        if (partial.style.stroke != null) base.style.stroke = String(partial.style.stroke);
        if (typeof partial.style.strokeWidth === 'number') base.style.strokeWidth = partial.style.strokeWidth;
        if (typeof partial.style.alpha === 'number') base.style.alpha = partial.style.alpha;
        if (partial.style.iconColor != null) base.style.iconColor = String(partial.style.iconColor);
    }
    if (partial.shape != null) {
        const shape = String(partial.shape).toLowerCase();
        if (shape === 'circle' || shape === 'square' || shape === 'rectangle' || shape === 'none') {
            base.shape = shape;
        } else {
            base.shape = PIN_DEFAULTS.shape;
        }
    }
    if (typeof partial.dropShadow === 'boolean') {
        base.dropShadow = partial.dropShadow;
    }
    if (partial.text != null) base.text = String(partial.text).trim() || undefined;
    if (partial.image != null) {
        const stored = normalizePinImageForStorage(partial.image);
        base.image = stored || undefined;
    }
    if (partial.iconText !== undefined) {
        base.iconText = partial.iconText ? String(partial.iconText).trim() : undefined;
    }
    if (textLayoutCandidate) {
        base.textLayout = textLayoutCandidate;
    } else if (partial.textLayout != null) {
        const normalized = normalizeTextLayout(partial.textLayout);
        if (normalized) base.textLayout = normalized;
    }
    if (partial.textDisplay != null) {
        const display = String(partial.textDisplay).toLowerCase();
        if (display === 'always' || display === 'hover' || display === 'never' || display === 'gm') {
            base.textDisplay = display;
        }
    }
    if (partial.calloutDisplay != null) {
        const callout = String(partial.calloutDisplay).toLowerCase();
        if (callout === 'never' || callout === 'hover') base.calloutDisplay = callout;
    }
    if (typeof partial.calloutInheritAction === 'boolean') base.calloutInheritAction = partial.calloutInheritAction;
    if (partial.calloutStyle != null) base.calloutStyle = normalizeCalloutStyle(partial.calloutStyle, base.calloutStyle);
    if (partial.calloutImage != null) base.calloutImage = normalizeCalloutImage(partial.calloutImage, base.calloutImage);
    if (partial.textColor != null) base.textColor = String(partial.textColor);
    if (typeof partial.textSize === 'number' && partial.textSize > 0) base.textSize = partial.textSize;
    if (partial.textMaxLength !== undefined) {
        if (partial.textMaxLength === '' || partial.textMaxLength == null) base.textMaxLength = 0;
        else {
            const n = Math.max(0, parseInt(String(partial.textMaxLength), 10) | 0);
            if (Number.isFinite(n)) base.textMaxLength = n;
        }
    }
    if (partial.textMaxWidth !== undefined) {
        if (partial.textMaxWidth === '' || partial.textMaxWidth == null) base.textMaxWidth = 0;
        else {
            const n = Math.max(0, parseInt(String(partial.textMaxWidth), 10) | 0);
            if (Number.isFinite(n)) base.textMaxWidth = n;
        }
    }
    if (typeof partial.textScaleWithPin === 'boolean') base.textScaleWithPin = partial.textScaleWithPin;
    // Stored only when stated: absent means follow the type, so false is a real answer and not the same as unset.
    if (typeof partial.rotatable === 'boolean') base.rotatable = partial.rotatable;
    // Stored only when turned: a pin at 0 carries no key. Dropped here would mean dropped on every load.
    const rotation = normalizePinRotation(partial.rotation);
    if (rotation) base.rotation = rotation;
    if (partial.type != null) {
        base.type = String(partial.type).trim() || PIN_DEFAULTS.type;
    } else {
        base.type = PIN_DEFAULTS.type; // Always set default type
    }
    if (partial.tags !== undefined) {
        base.tags = normalizePinTags(partial.tags);
    }
    if (typeof partial.allowDuplicatePins === 'boolean') base.allowDuplicatePins = partial.allowDuplicatePins;
    if (typeof partial.order === 'number' && Number.isFinite(partial.order)) base.order = partial.order;
    if (partial.config != null && typeof partial.config === 'object' && !Array.isArray(partial.config)) {
        base.config = foundry.utils.deepClone(partial.config);
        if (Object.prototype.hasOwnProperty.call(base.config, 'blacksmithAccess')) {
            base.config.blacksmithAccess = normalizeBlacksmithAccess(base.config.blacksmithAccess);
        }
        if (Object.prototype.hasOwnProperty.call(base.config, 'blacksmithVisibility')) {
            base.config.blacksmithVisibility = normalizeBlacksmithVisibility(base.config.blacksmithVisibility);
        }
    }
    if (partial.moduleId != null) base.moduleId = String(partial.moduleId).trim();
    if (partial.ownership != null && typeof partial.ownership === 'object') {
        base.ownership = { ...PIN_DEFAULTS.ownership };
        if (typeof partial.ownership.default === 'number') base.ownership.default = partial.ownership.default;
        if (partial.ownership.users != null && typeof partial.ownership.users === 'object' && !Array.isArray(partial.ownership.users)) {
            base.ownership.users = { ...partial.ownership.users };
        }
    }
    if (typeof partial.version === 'number') base.version = partial.version;
    if (partial.eventAnimations != null && typeof partial.eventAnimations === 'object' && !Array.isArray(partial.eventAnimations)) {
        const ev = /** @type {Record<string, { animation?: string | null; sound?: string | null }>} */ (partial.eventAnimations);
        const eventKeys = ['hover', 'click', 'doubleClick', 'delete', 'add'];
        const interactionAnimations = ['ping', 'pulse', 'ripple', 'flash', 'glow', 'bounce', 'scale-small', 'scale-medium', 'scale-large', 'rotate', 'shake'];
        const deleteAnimations = ['fade', 'dissolve', 'scale-small'];
        base.eventAnimations = {};
        for (const key of eventKeys) {
            const entry = ev[key];
            const anim = entry?.animation != null && entry.animation !== '' ? String(entry.animation) : null;
            const snd = entry?.sound != null && entry.sound !== '' ? String(entry.sound).trim() : null;
            const validAnim = key === 'delete'
                ? (anim && deleteAnimations.includes(anim) ? anim : null)
                : (anim && interactionAnimations.includes(anim) ? anim : null);
            base.eventAnimations[key] = { animation: validAnim, sound: snd || null };
        }
    }
    return base;
}

/**
 * Validate a single pin after defaults applied. Returns { ok, pin, error }.
 * @param {unknown} raw
 * @param {{ allowUnplaced?: boolean }} [opts] - If allowUnplaced, x/y are not required (unplaced pins).
 * @returns {{ ok: true; pin: PinData } | { ok: false; error: string }}
 */
export function validatePinData(raw, opts = {}) {
    const allowUnplaced = !!opts.allowUnplaced;
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'Pin must be a non-null object.' };
    }
    const o = /** @type {Record<string, unknown>} */ (raw);
    if (typeof o.id !== 'string' || !o.id.trim()) {
        return { ok: false, error: 'Pin id must be a non-empty string (UUID).' };
    }
    if (!allowUnplaced) {
        if (typeof o.x !== 'number' || !Number.isFinite(o.x)) {
            return { ok: false, error: 'Pin x must be a finite number (or create as unplaced with no x/y).' };
        }
        if (typeof o.y !== 'number' || !Number.isFinite(o.y)) {
            return { ok: false, error: 'Pin y must be a finite number (or create as unplaced with no x/y).' };
        }
    }
    if (typeof o.moduleId !== 'string' || !o.moduleId.trim()) {
        return { ok: false, error: 'Pin moduleId must be a non-empty string.' };
    }
    if (o.size != null && (typeof o.size !== 'object' || Array.isArray(o.size))) {
        return { ok: false, error: 'Pin size must be an object { w, h }.' };
    }
    if (o.style != null && (typeof o.style !== 'object' || Array.isArray(o.style))) {
        return { ok: false, error: 'Pin style must be an object.' };
    }
    if (o.config != null && (typeof o.config !== 'object' || Array.isArray(o.config))) {
        return { ok: false, error: 'Pin config must be a plain object.' };
    }
    if (o.ownership != null && (typeof o.ownership !== 'object' || Array.isArray(o.ownership))) {
        return { ok: false, error: 'Pin ownership must be an object.' };
    }
    const pin = applyDefaults(o);
    return { ok: true, pin };
}

/**
 * Run migrations for a single pin, then validate. Mutates pin in-place during migration.
 * @param {Record<string, unknown>} pin
 * @returns {{ ok: true; pin: PinData } | { ok: false; error: string }}
 */
export function migrateAndValidatePin(pin) {
    const working = foundry.utils.deepClone(pin);
    let current = /** @type {Record<string, unknown>} */ (working);
    let fromVersion = typeof current.version === 'number' ? current.version : 0;
    if (fromVersion < 0) fromVersion = 0;

    while (fromVersion < PIN_SCHEMA_VERSION) {
        const nextVersion = fromVersion + 1;
        const fn = MIGRATION_MAP.get(nextVersion);
        if (fn) {
            try {
                current = fn(current);
                if (current == null || typeof current !== 'object') {
                    return { ok: false, error: `Migration v${nextVersion} returned invalid pin.` };
                }
                current.version = nextVersion;
                fromVersion = nextVersion;
            } catch (e) {
                const err = e instanceof Error ? e.message : String(e);
                return { ok: false, error: `Migration v${nextVersion} failed: ${err}` };
            }
        } else {
            fromVersion = nextVersion;
        }
    }

    // Detect unplaced pins (no x/y) so validation doesn't reject them for missing coordinates.
    const isUnplaced = (current.x == null) && (current.y == null);
    return validatePinData(current, { allowUnplaced: isUnplaced });
}

/**
 * Migrate and validate a raw pins array from scene flags. Drops invalid entries; never throws.
 * @param {unknown} rawArray
 * @returns {{ pins: PinData[]; dropped: number; errors: string[] }}
 */
export function migrateAndValidatePins(rawArray) {
    const pins = [];
    const errors = [];
    let dropped = 0;

    if (!Array.isArray(rawArray)) {
        _log('Pins flags value is not an array; treating as empty.', String(rawArray));
        return { pins: [], dropped: 0, errors: ['Pins value was not an array.'] };
    }

    for (let i = 0; i < rawArray.length; i++) {
        const raw = rawArray[i];
        const obj = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
            ? foundry.utils.deepClone(/** @type {Record<string, unknown>} */ (raw))
            : {};
        const migrated = migrateAndValidatePin(/** @type {Record<string, unknown>} */ (obj));
        if (migrated.ok) {
            pins.push(migrated.pin);
        } else {
            dropped++;
            const rawObj = /** @type {Record<string, unknown>} */ (raw);
            const rawId = typeof raw === 'object' && raw !== null && typeof rawObj.id === 'string' ? rawObj.id : '?';
            const msg = `Pin index ${i} (id=${rawId}): ${migrated.error}`;
            errors.push(msg);
            _log('Dropped invalid pin', msg);
        }
    }

    if (dropped > 0) {
        _log(`Dropped ${dropped} invalid pin(s).`, errors.join('; '));
    }
    return { pins, dropped, errors };
}

/**
 * Whether migrated pins should replace stored scene/unplaced data (GM persist on load).
 * Avoids deep-comparing full defaulted pins; keys off schema version and known legacy fields.
 * @param {unknown} raw
 * @param {PinData[]} pins
 * @param {number} [dropped]
 * @returns {boolean}
 */
export function pinsNeedStorageUpdate(raw, pins, dropped = 0) {
    if (dropped > 0) return true;
    if (!Array.isArray(raw)) return raw != null && raw !== undefined;
    if (raw.length !== pins.length) return true;
    for (let i = 0; i < raw.length; i++) {
        const r = raw[i];
        if (typeof r !== 'object' || r == null || Array.isArray(r)) return true;
        const ro = /** @type {Record<string, unknown>} */ (r);
        const v = typeof ro.version === 'number' ? ro.version : 0;
        if (v < PIN_SCHEMA_VERSION) return true;
        if (Object.prototype.hasOwnProperty.call(ro, 'group')) return true;
        if (ro.type === 'journal-page') return true;
        const cfg = ro.config;
        if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
            const vis = String(/** @type {Record<string, unknown>} */ (cfg).blacksmithVisibility ?? '').toLowerCase();
            if (vis === 'owner') return true;
        }
    }
    return false;
}
