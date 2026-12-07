// ================================================================== 
// ===== IMPORTS ====================================================
// ================================================================== 

// -- Import MODULE variables --
import { MODULE, BLACKSMITH } from './const.js';
// -- Import the shared GLOBAL variables --
// COFFEEPUB now available globally via window.COFFEEPUB
// -- Load the shared GLOBAL functions --
import { registerBlacksmithUpdatedHook, postConsoleAndNotification, getActorId, resetModuleSettings, getSettingSafely, setSettingSafely } from './api-core.js';
import { CHAT_CARD_THEMES } from './api-chat-cards.js';
import { ChatCardsManager } from './manager-chat-cards.js';
import { getUnknownExcludedUserNames, flushToastChannelSettings } from './api-toast.js';
import { getNamingKeyList, tokenNameTableSettingId, NAMING_TAXONOMY_SETTING, DEFAULT_TAXONOMY_PATH } from './utility-token-naming.js';
import { assetLookup } from './utility-asset-lookup.js';
import {
	SESSION_TIMER_DEFAULT_MODES,
	getSessionEndTimeChoicesObject,
	getSessionTimerDefaultModeChoices
} from './utility-session-timer.js';
// -- Canonical compendium type taxonomy (single source of truth for type -> setting key) --
import {
	getCompendiumSettingPrefix,
	getSelectedArrayName,
	getNumCompendiumsSettingName,
	getChoicesArrayKey,
	getSearchWorldFirstKey,
	getSearchWorldLastKey,
	getTypeLabel,
	getMappedTypes,
	formatPackLabel,
	extractTypeFromCompendiumSetting,
	compendiumOffersType,
	describeCompendiumContents,
	SYNTHETIC_TYPES
} from './utility-compendium-types.js';

// Re-exported for consumers that historically imported it from settings.js.
export { extractTypeFromCompendiumSetting };

const _emptyArr = [];

/** Data from AssetLookup (sync baseline before registerSettings; see blacksmith.js ready order). */
function getNameplateSource() {
    const n = assetLookup?.dataCollections?.nameplates;
    return Array.isArray(n) ? n : _emptyArr;
}
function getBackgroundImagesSource() {
    const n = assetLookup?.dataCollections?.backgroundImages;
    return Array.isArray(n) ? n : _emptyArr;
}
function getIconsSource() {
    const n = assetLookup?.dataCollections?.icons;
    return Array.isArray(n) ? n : _emptyArr;
}
function getSoundsSource() {
    const n = assetLookup?.dataCollections?.sounds;
    return Array.isArray(n) ? n : _emptyArr;
}



// ================================================================== 
// ===== CONSTANTS ====================================================
// ================================================================== 


// ================================================================== 
// ===== WORKFLOW GROUPS ============================================
// ================================================================== 

const WORKFLOW_GROUPS = {
    GETTING_STARTED: 'getting-started',
    THEMES_AND_EXPERIENCE: 'themes-and-experience',
    RUN_THE_GAME: 'run-the-game',
    NOTIFICATIONS: 'notifications',
    MANAGE_CONTENT: 'manage-content',
    ROLLING_AND_PROGRESSION: 'rolling-and-progression',
    AUTOMATION: 'automation',
	DEVELOPER_TOOLS: 'developer-tools'
};

// Delivery channels for feature notifications (the Notifications section). One
// setting per migrated feature; toast-only is the standard default unless a
// feature deliberately chooses otherwise.
const NOTIFICATION_CHANNEL_CHOICES = {
    'toast': 'Toast Only',
    'chat': 'Chat Only',
    'both': 'Toast and Chat',
    'none': 'None'
};

export function ensureCoreLoadingProgressSettingRegistered() {
    const fullKey = `${MODULE.ID}.coreLoadingProgress`;
    if (game?.settings?.settings?.has?.(fullKey)) return;
    game.settings.register(MODULE.ID, 'coreLoadingProgress', {
        name: MODULE.ID + '.coreLoadingProgress-Label',
        hint: MODULE.ID + '.coreLoadingProgress-Hint',
        type: Boolean,
        config: true,
        requiresReload: false,
        scope: 'user',
        default: true,
        onChange: (value) => {
            try {
                localStorage.setItem(`${MODULE.ID}.coreLoadingProgress.bootstrap`, value === false ? 'false' : 'true');
            } catch {
                // Non-fatal.
            }
        },
        group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
    });
}

// ================================================================== 
// ===== HELPER FUNCTIONS ===========================================
// ================================================================== 

/**
 * Helper function to register headers with reduced verbosity while preserving CSS styling
 * @param {string} id - Unique identifier for the header
 * @param {string} labelKey - Localization key for the label
 * @param {string} hintKey - Localization key for the hint
 * @param {string} level - Header level (H1, H2, H3, H4)
 * @param {string} group - Workflow group for collapsible sections
 * @param {string} scope - Setting scope ("world", "client", or "user"), defaults to "world"
 */
function registerHeader(id, labelKey, hintKey, level = 'H2', group = null, scope = 'world') {
    game.settings.register(MODULE.ID, `heading${level}${id}`, {
        name: MODULE.ID + `.${labelKey}`,
        hint: MODULE.ID + `.${hintKey}`,
        scope: scope,
        config: true,
        default: "",
        type: String,
        group: group
    });
}

// ================================================================== 
// ===== FUNCTIONS ==================================================
// ================================================================== 

// -- ENABLED COFFEE PUB MODULES  --
function formatMODULE_ID(strModuleID) {
	let splitName = strModuleID.split('-');
	for (let i = 0; i < splitName.length; i++) {
	  splitName[i] = splitName[i].charAt(0).toUpperCase() + splitName[i].slice(1);
	}
	return splitName.join(' ');
}



// -- CHECK INSTALLED COFFEE PUB MODULES  --
function checkInstalledModules() {
	let coffeePubActive = [];
	let coffeePubMissing = [];
	let arrModuleIDs = [
		'coffee-pub-artificer',
		'coffee-pub-bibliosoph',
		'coffee-pub-blacksmith',
		'coffee-pub-cartographer',
		'coffee-pub-crier',
		'coffee-pub-herald',
		'coffee-pub-curator',
		'coffee-pub-monarch',
		'coffee-pub-regent',
		'coffee-pub-scribe',
		'coffee-pub-squire'
	];

	for(let strModuleID of arrModuleIDs) {
		if(game.modules.has(strModuleID)) {
		coffeePubActive.push(formatMODULE_ID(strModuleID));
		} else {
		coffeePubMissing.push(formatMODULE_ID(strModuleID));
		}
	}

	let strCoffeePubActive = coffeePubActive.length > 0 ? coffeePubActive.join(', ') : 'None';
	let strCoffeePubMissing = coffeePubMissing.length > 0 ? coffeePubMissing.join(', ') : 'None';

	if(coffeePubActive.length > 1) {
		let lastComma = strCoffeePubActive.lastIndexOf(',');
		strCoffeePubActive = `${strCoffeePubActive.slice(0, lastComma)} and${strCoffeePubActive.slice(lastComma + 1)}`;
	}

	if(coffeePubMissing.length > 1) {
		let lastComma = strCoffeePubMissing.lastIndexOf(',');
		strCoffeePubMissing = `${strCoffeePubMissing.slice(0, lastComma)} and${strCoffeePubMissing.slice(lastComma + 1)}`;
	}

	return {
		activeModules: strCoffeePubActive,
		missingModules: strCoffeePubMissing
	};
}

// -- COMPENDIUM CHOICES  --
//
// Every dropdown offers every compendium that can actually supply its type. There is
// no package-level gate and no judgement about whether a pack is a "primary" spell or
// journal compendium: those guesses withheld legitimate compendiums with no way to
// override them, and the priority slots are themselves the curated list. How many
// slots a type gets is the GM's choice (numCompendiums{Type}), so a long dropdown
// costs nothing -- you fill only the slots you asked for.
function getCompendiumChoices() {
    postConsoleAndNotification(MODULE.NAME, "Building Compendium List...", "", false, false);

    const choicesArray = Array.from(game.packs.values())
    .map(compendium => {
        const contents = describeCompendiumContents(compendium);
        return {
            id: compendium.metadata.id,
            label: `${formatPackLabel(compendium, compendium.metadata.id)}${contents ? ` — ${contents}` : ''}`,
            type: compendium.metadata.type
        };
    });

    // Sort array alphabetically by label
    choicesArray.sort((a, b) => a.label.localeCompare(b.label));

    const choices = choicesArray.reduce((choices, compendium) => {
        const identifier = compendium.id;
        choices[identifier] = compendium.label;
        return choices;
    }, {"none": "-- None --"});

    // BLACKSMITH UPDATER - Make the Compendium Array available to ALL Coffee Pub modules

    // Store the full data array with type information
    BLACKSMITH.updateValue('arrCompendiumChoicesData', choicesArray);
    
    // Store the main choices (backward compatible)
    BLACKSMITH.updateValue('arrCompendiumChoices', choices);

    // One rule for every type, real and synthetic: offer the packs that can supply it.
    const choicesFor = (type) => choicesArray
        .filter(compendium => compendiumOffersType(game.packs.get(compendium.id), type))
        .reduce((result, compendium) => {
            result[compendium.id] = compendium.label;
            return result;
        }, {"none": "-- None --"});

    for (const type of new Set(choicesArray.map(c => c.type))) {
        BLACKSMITH.updateValue(`arrCompendiumChoices${type}`, choicesFor(type));
    }

    // Synthetic content-based types live in Item packs and are offered the Item packs
    // whose index actually contains their subtype.
    for (const type of SYNTHETIC_TYPES) {
        BLACKSMITH.updateValue(getChoicesArrayKey(type), choicesFor(type));
    }

    // Make the array available to these settings.
    return choices;
}

// Type -> setting-key mapping now lives in compendium-types.js (imported above),
// so the forward and reverse mappings can't drift apart.

// Track reordering in progress to prevent recursive calls
const _reorderingInProgress = new Set();

/**
 * Priority slots per type. 30 is a deliberate flat ceiling rather than "however many
 * compendiums exist": the number of slots should reflect how many sources a GM wants
 * to search, which is small, not how many are installed, which is not.
 */
const MAX_COMPENDIUM_SLOTS = 30;
const DEFAULT_COMPENDIUM_SLOTS = 3;

/**
 * How many priority slots this type shows. The GM's choice, not a derived number.
 *
 * It used to be the count of eligible compendiums, which is what made automatic
 * mapping so unpleasant to undo: a package with thirty compendiums produced thirty
 * slots, auto-map filled every one, and clearing them meant setting thirty dropdowns
 * to "none" by hand. Asking for the two you want is less work than deleting the
 * twenty-eight you don't.
 */
function getCompendiumSelectorCount(type) {
    const key = getNumCompendiumsSettingName(type);
    if (!game.settings.settings.has(`${MODULE.ID}.${key}`)) return getSeededSelectorCount(type);
    const value = Number(getSettingSafely(MODULE.ID, key, DEFAULT_COMPENDIUM_SLOTS));
    if (!Number.isFinite(value)) return DEFAULT_COMPENDIUM_SLOTS;
    return Math.max(0, Math.min(MAX_COMPENDIUM_SLOTS, Math.floor(value)));
}

/**
 * The slot count an existing world should start at: however many it already has
 * configured, so nobody's mapping disappears the first time they load this build.
 *
 * Read from raw storage because it runs while the slot settings are still being
 * registered. A world with nothing configured starts at DEFAULT_COMPENDIUM_SLOTS
 * rather than 0, so the section is not an empty panel on a fresh install.
 */
function getSeededSelectorCount(type) {
    const prefix = getCompendiumSettingPrefix(type);
    const pattern = new RegExp(`^${MODULE.ID}\\.${prefix}(\\d+)$`);
    const storage = game.settings.storage?.get('world');
    if (!storage) return DEFAULT_COMPENDIUM_SLOTS;

    let highestConfigured = 0;
    for (const setting of storage.values()) {
        const key = setting?.key || setting?._source?.key || '';
        const match = String(key).match(pattern);
        if (!match) continue;
        const value = setting?.value ?? setting?._source?.value;
        const parsed = typeof value === 'string' && value.startsWith('"') ? value.slice(1, -1) : value;
        if (!parsed || parsed === 'none') continue;
        highestConfigured = Math.max(highestConfigured, Number(match[1]) || 0);
    }

    if (!highestConfigured) return DEFAULT_COMPENDIUM_SLOTS;
    return Math.min(MAX_COMPENDIUM_SLOTS, highestConfigured);
}

function getPersistedCompendiumSelectorCount(type) {
    const prefix = getCompendiumSettingPrefix(type);
    const pattern = new RegExp(`^${MODULE.ID}\\.${prefix}(\\d+)$`);
    const storage = game.settings.storage?.get('world');
    if (!storage) return 0;

    let maximum = 0;
    for (const setting of storage.values()) {
        const key = setting?.key || setting?._source?.key || '';
        const match = String(key).match(pattern);
        if (match) maximum = Math.max(maximum, Number(match[1]) || 0);
    }
    return maximum;
}

/**
 * Reorder compendiums for a type so configured ones come first, "none" ones last
 * This shifts configured compendiums up and moves "none" values to the end
 * @param {string} type - Foundry compendium type
 */
export async function reorderCompendiumsForType(type) {
    // Prevent recursive calls
    if (_reorderingInProgress.has(type)) {
        return;
    }
    
    _reorderingInProgress.add(type);
    
    try {
    const settingPrefix = getCompendiumSettingPrefix(type);

    const numCompendiums = getCompendiumSelectorCount(type);
    if (numCompendiums === 0) {
        return; // No compendiums to reorder
    }
    
    // Collect all compendium values in current order
    const currentValues = [];
    for (let i = 1; i <= numCompendiums; i++) {
        const settingKey = `${settingPrefix}${i}`;
        if (game.settings.settings.has(`${MODULE.ID}.${settingKey}`)) {
            const value = game.settings.get(MODULE.ID, settingKey) || 'none';
            currentValues.push(value);
        } else {
            currentValues.push('none');
        }
    }
    
    // Separate configured from "none"
    const configured = currentValues.filter(v => v && v !== 'none' && v !== '');
    const none = currentValues.filter(v => !v || v === 'none' || v === '');
    
    // Check if reordering is needed (if any "none" appears before a configured one)
    let needsReorder = false;
    let firstNoneIndex = -1;
    let lastConfiguredIndex = -1;
    
    for (let i = 0; i < currentValues.length; i++) {
        if (currentValues[i] && currentValues[i] !== 'none' && currentValues[i] !== '') {
            lastConfiguredIndex = i;
            if (firstNoneIndex !== -1) {
                needsReorder = true;
                break;
            }
        } else {
            if (firstNoneIndex === -1) {
                firstNoneIndex = i;
            }
        }
    }
    
    // Also check if last configured comes after first none
    if (!needsReorder && firstNoneIndex !== -1 && lastConfiguredIndex !== -1) {
        needsReorder = firstNoneIndex < lastConfiguredIndex;
    }
    
    if (!needsReorder) {
        return; // Already in correct order
    }
    
    // Build new order: configured first, then none
    const newValues = [...configured, ...none];
    
    // Update all settings (even if value didn't change, to ensure consistency)
    for (let i = 0; i < numCompendiums; i++) {
        const settingKey = `${settingPrefix}${i + 1}`;
        const newValue = newValues[i] || 'none';
        const currentValue = game.settings.get(MODULE.ID, settingKey) || 'none';
        
        // Only update if value actually changed
        if (currentValue !== newValue) {
            await game.settings.set(MODULE.ID, settingKey, newValue);
        }
    }
    } finally {
        _reorderingInProgress.delete(type);
    }
}

/** Compact every saved mapping once during the active GM's load. */
export async function compactCompendiumMappingsOnLoad() {
    if (!game.user?.isGM) return false;
    const activeGM = game.users?.activeGM;
    if (activeGM && activeGM.id !== game.user.id) return false;

    for (const type of getMappedTypes(BLACKSMITH.arrCompendiumChoicesData || [])) {
        await reorderCompendiumsForType(type);
    }
    buildSelectedCompendiumArrays();
    return true;
}

/**
 * Dynamically register compendium settings for ALL types found in the system
 * This replaces all hardcoded compendium registrations
 */
function registerDynamicCompendiumTypes() {
    const allTypes = getMappedTypes(BLACKSMITH.arrCompendiumChoicesData || []);

    // Register settings for each type
    for (const type of allTypes) {
        const settingPrefix = getCompendiumSettingPrefix(type);
        const numSetting = getNumCompendiumsSettingName(type);
        const choicesKey = getChoicesArrayKey(type);

        // Register header (skip if already exists)
        const headerKey = `headingH3${type}Compendiums`;
        if (!game.settings.settings.has(`${MODULE.ID}.${headerKey}`)) {
            registerHeader(`${type}Compendiums`, 
                `headingH3${type}Compendiums-Label`, 
                `headingH3${type}Compendiums-Hint`, 
                'H3', 
                WORKFLOW_GROUPS.MANAGE_CONTENT,
                'world');
        }
        
        // The GM says how many priority slots this type gets. requiresReload because
        // Foundry fixes a setting's `config` flag at registration, so the number of
        // visible dropdowns can only change on the next load.
        if (!game.settings.settings.has(`${MODULE.ID}.${numSetting}`)) {
            game.settings.register(MODULE.ID, numSetting, {
                name: `${getTypeLabel(type)}: ${game.i18n.localize(`${MODULE.ID}.numCompendiums-Label`)}`,
                hint: MODULE.ID + '.numCompendiums-Hint',
                type: Number,
                config: true,
                requiresReload: true,
                scope: 'world',
                range: { min: 0, max: MAX_COMPENDIUM_SLOTS, step: 1 },
                default: getSeededSelectorCount(type),
                group: WORKFLOW_GROUPS.MANAGE_CONTENT
            });
        }
        
        // Register Search World First setting (skip if already exists)
        const searchFirstKey = getSearchWorldFirstKey(type);
        if (!game.settings.settings.has(`${MODULE.ID}.${searchFirstKey}`)) {
            game.settings.register(MODULE.ID, searchFirstKey, {
                name: MODULE.ID + '.searchWorldFirst-Label',
                hint: MODULE.ID + '.searchWorldFirst-Hint',
                type: Boolean,
                config: true,
                scope: 'world',
                default: false,
                group: WORKFLOW_GROUPS.MANAGE_CONTENT
            });
        }
        
        // Register Search World Last setting (skip if already exists)
        const searchLastKey = getSearchWorldLastKey(type);
        if (!game.settings.settings.has(`${MODULE.ID}.${searchLastKey}`)) {
            game.settings.register(MODULE.ID, searchLastKey, {
                name: MODULE.ID + '.searchWorldLast-Label',
                hint: MODULE.ID + '.searchWorldLast-Hint',
                type: Boolean,
                config: true,
                scope: 'world',
                default: false,
                group: WORKFLOW_GROUPS.MANAGE_CONTENT
            });
        }
        
        // Register compendium priority settings. More slots are REGISTERED than shown
        // when a world already has values further down, so lowering the slider hides
        // those picks rather than destroying them -- raise it again and they return.
        const numCompendiums = getCompendiumSelectorCount(type);
        const registeredCompendiums = Math.max(numCompendiums, getPersistedCompendiumSelectorCount(type));
        for (let i = 1; i <= registeredCompendiums; i++) {
            const settingKey = `${settingPrefix}${i}`;
            
            // Skip if already registered
            if (game.settings.settings.has(`${MODULE.ID}.${settingKey}`)) {
                continue;
            }
            
            game.settings.register(MODULE.ID, settingKey, {
                name: `${getTypeLabel(type)}: Priority ${i}`,
                hint: null,
                scope: "world",
                config: i <= numCompendiums,
                requiresReload: false,
                default: "none",
                choices: BLACKSMITH[choicesKey] || {"none": "-- None --"},
                onChange: async (value) => {
                    // Reorder compendiums when one is changed to "none" or configured
                    // Use setTimeout to avoid race conditions with multiple simultaneous changes
                    // and to ensure the setting has been saved before we read all values
                    setTimeout(async () => {
                        await reorderCompendiumsForType(type);
                        // Rebuild arrays after reordering
                        buildSelectedCompendiumArrays();
                    }, 150);
                },
                group: WORKFLOW_GROUPS.MANAGE_CONTENT
            });
        }
    }
}

/**
 * Build arrays of selected/configured compendiums in priority order for each type
 * These arrays contain only compendiums that are actually configured (not "none")
 * Array position = Priority (index 0 = Priority 1, etc.)
 */
export function buildSelectedCompendiumArrays() {
    const allTypes = getMappedTypes(BLACKSMITH.arrCompendiumChoicesData || []);

    // Build arrays for each type
    for (const type of allTypes) {
        const settingPrefix = getCompendiumSettingPrefix(type);
        const arrayName = getSelectedArrayName(type);

        const numCompendiums = getCompendiumSelectorCount(type);
        const selected = [];
        
        for (let i = 1; i <= numCompendiums; i++) {
            const settingKey = `${settingPrefix}${i}`;
            if (!game.settings.settings.has(`${MODULE.ID}.${settingKey}`)) {
                continue; // Skip if setting not registered
            }
            
            // What the GM picked is what gets searched. The only rejection left is a
            // pack that no longer exists.
            const compendiumId = game.settings.get(MODULE.ID, settingKey);
            if (!compendiumId || compendiumId === 'none') continue;
            if (game.packs.get(compendiumId) && !selected.includes(compendiumId)) {
                selected.push(compendiumId);
            }
        }
        
        BLACKSMITH.updateValue(arrayName, selected);
    }
    
    postConsoleAndNotification(MODULE.NAME, "Selected compendium arrays updated", "", false, false);
}

// -- TABLE CHOICES  --
function getTableChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Table List...", "", false, false);
    const choices = { "none":"-- Choose a Table --" };
    const tables = Array.from(game.tables.values())
        .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, {
            sensitivity: 'base',
            numeric: true
        }));
    for (const table of tables) choices[table.name] = table.name;

	// BLACKSMITH UPDATER - Make the Table Array available to ALL Coffee Pub modules

	BLACKSMITH.updateValue('arrTableChoices', choices);
	// Make the array available to these settings.
    return choices;
 }

// -- MACRO CHOICES --
function getMacroChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Macro List...", "", false, false);
    let choiceObject = { "none":"-- Create A New Macro --" };
    let choiceKeys = Array.from(game.macros.values()).map(macro => macro.name);
    choiceKeys.sort((a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, {
        sensitivity: 'base',
        numeric: true
    })).forEach(key => {
        choiceObject[key] = key;
    }); 

	// BLACKSMITH UPDATER - Make the Macro Array available to ALL Coffee Pub modules
	BLACKSMITH.updateValue('arrMacroChoices', choiceObject);
	// Make the array available to these settings.
    return choiceObject;
}

// -- NAMEPLATE CHOICES --
function getNameplateChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Nameplate List...", "", false, false);
	let choices = {};
	const nameplates = [...getNameplateSource()].sort((a, b) =>
		String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, {
			sensitivity: 'base',
			numeric: true
		}) || String(a.id ?? '').localeCompare(String(b.id ?? ''))
	);
	for(const data of nameplates) {
		choices[data.id] = data.name;
	}
	BLACKSMITH.updateValue('arrNameChoices', choices);
	return choices;
}

// -- THEME CHOICES  --
function getThemeChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Theme List...", "", false, false);
	const choices = {};
    const cardThemes = CHAT_CARD_THEMES
        .filter(theme => theme.type === 'card')
        .sort((a, b) => {
            if (a.id === 'default') return -1;
            if (b.id === 'default') return 1;
            return a.name.localeCompare(b.name);
        });

    for (const theme of cardThemes) {
        choices[theme.id] = theme.name;
    }

    BLACKSMITH.updateValue('arrThemeChoices', choices);
    return choices;
}

function getActorChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Party Actor List...", "", false, false);
	const choices = { none: '-- None --' };
	const actors = Array.from(game.actors?.values?.() ?? [])
		.filter(actor => !actor?.isToken)
		.sort((a, b) => a.name.localeCompare(b.name));
	for (const actor of actors) {
		choices[actor.id] = actor.name;
	}
	BLACKSMITH.updateValue('arrPartyActorChoices', choices);
	return choices;
}

function getRulebookCompendiumChoices() {
	postConsoleAndNotification(MODULE.NAME, "Building Rulebook Compendium List...", "", false, false);
	const choices = { none: '-- None --' };
	const packs = Array.from(game.packs?.values?.() ?? [])
		.map(pack => {
			let packageLabel = pack.metadata.packageLabel || pack.metadata.package || pack.metadata.packageName || pack.metadata.system || pack.metadata.id.split('.')[0] || 'Unknown Source';
			if (packageLabel === 'world') packageLabel = 'World';
			return {
				id: pack.metadata.id,
				label: `${packageLabel}: ${pack.metadata.label}`
			};
		})
		.sort((a, b) => a.label.localeCompare(b.label));
	for (const pack of packs) {
		choices[pack.id] = pack.label;
	}
	BLACKSMITH.updateValue('arrRulebookCompendiumChoices', choices);
	return choices;
}

export function buildSelectedCampaignArrays() {
	const selectedPartyMembers = [];
	const partySize = game.settings.get(MODULE.ID, 'defaultPartySize') ?? 0;
	for (let i = 1; i <= partySize; i++) {
		const actorId = game.settings.get(MODULE.ID, `partyMember${i}`) || 'none';
		if (actorId !== 'none' && actorId !== '') {
			selectedPartyMembers.push(actorId);
		}
	}
	BLACKSMITH.updateValue('arrSelectedPartyMembers', selectedPartyMembers);

	const selectedRulebooks = [];
	const numRulebooks = game.settings.get(MODULE.ID, 'numRulebooks') ?? 0;
	for (let i = 1; i <= numRulebooks; i++) {
		const compendiumId = game.settings.get(MODULE.ID, `rulebookCompendium${i}`) || 'none';
		if (compendiumId !== 'none' && compendiumId !== '') {
			selectedRulebooks.push(compendiumId);
		}
	}
	BLACKSMITH.updateValue('arrSelectedRulebookCompendiums', selectedRulebooks);
}

// -- BACKGROUND IMAGE CHOICES --
function getBackgroundImageChoices() {
    postConsoleAndNotification(MODULE.NAME, "Building Background Image List...", "", false, false);
    let choices = {};
    BLACKSMITH.arrBackgroundImageChoicesEnabled = [];
    let sortedImages = [...getBackgroundImagesSource()];
    // Move 'themecolor' to front
    sortedImages.sort((a, b) => {
        if(a.value === 'themecolor') return -1;
        if(b.value === 'themecolor') return 1;
        return a.name.localeCompare(b.name);
    });
    for(let img of sortedImages) { 
        choices[img.value] = img.name;
        // Add the image to arrBackgroundImageChoicesEnabled array
        BLACKSMITH.arrBackgroundImageChoicesEnabled.push(img.name);
    }
    // BLACKSMITH UPDATER
    BLACKSMITH.updateValue('arrBackgroundImageChoices', choices);
    // Return it to this modules settings.
    return choices; 
}

// -- ICON CHOICES --
function getIconChoices() {
    postConsoleAndNotification(MODULE.NAME, "Building Icon List...", "", false, false);
    let choices = {};
    BLACKSMITH.arrIconChoicesEnabled = [];
    
    let sortedIcons = [...getIconsSource()];
    // Move 'none' to front
    sortedIcons.sort((a, b) => {
        if(a.id === 'icon-none') return -1;
        if(b.id === 'icon-none') return 1;
        return a.name.localeCompare(b.name);
    });
    for(let icons of sortedIcons) { 
        choices[icons.value] = icons.name;
        // Add the image to arrBackgroundImageChoicesEnabled array
        BLACKSMITH.arrIconChoicesEnabled.push(icons.name);
    }
    // BLACKSMITH UPDATER 
    BLACKSMITH.updateValue('arrIconChoices', choices);
    // Return it to this modules settings.
    return choices; 

}

// -- SOUND CHOICES --
function getSoundChoices() {
    postConsoleAndNotification(MODULE.NAME, "Building Sound List...", "", false, false);
    let choices = {};
    BLACKSMITH.arrSoundChoicesEnabled = [];
    
    // Add the "No Sound" option second
    choices['sound-none'] = 'No Sound';
    // Then add all the sound choices from data collection (excluding sound-none since we already added it)
    let sortedSounds = getSoundsSource().filter(sound => sound.id !== 'sound-none');
    // Remove duplicates based on ID
    const uniqueSounds = [];
    const seenIds = new Set();
    for(let sound of sortedSounds) {
        if (!seenIds.has(sound.id)) {
            seenIds.add(sound.id);
            uniqueSounds.push(sound);
        }
    }
    uniqueSounds.sort((a, b) => a.name.localeCompare(b.name));
    for(let sounds of uniqueSounds) { 
        choices[sounds.value] = sounds.name;
        BLACKSMITH.arrSoundChoicesEnabled.push(sounds.name);
    }
    // BLACKSMITH UPDATER 
    BLACKSMITH.updateValue('arrSoundChoices', choices);
    // Return it to this modules settings.
    return choices; 
}

/**
 * Rebuild BLACKSMITH dropdown caches from AssetLookup after bundled + JSON merge or Asset Mapping path change.
 */
export function refreshAssetDerivedChoices() {
    getBackgroundImageChoices();
    getIconChoices();
    getSoundChoices();
    getNameplateChoices();
}

/**
 * Populate compendium, roll table, and macro choice caches synchronously at the start of `ready`
 * (before any await). Ensures BLACKSMITH.arrCompendiumChoices* / arrTableChoices / arrMacroChoices exist when
 * other modules' `ready` hooks run and when BlacksmithAPI marks ready.
 */
export function primeCoreChoiceCaches() {
    getCompendiumChoices();
    getTableChoices();
    getMacroChoices();
}

// ====================================================================================================================  
// ===== SETTINGS ===================================================
// ==================================================================================================================== 

export const registerSettings = () => {
    // Settings registration function - called during the 'ready' phase when Foundry is ready

    // Build the Dropdown choices
    getCompendiumChoices();
    getTableChoices();
    getMacroChoices();
    getBackgroundImageChoices();
    getIconChoices();
    getSoundChoices();
    const nameplateChoices = getNameplateChoices();
    

	// ==================================================================================================================== 
	// ==================================================================================================================== 
	// == H1: GETTING STARTED
	// ==================================================================================================================== 
	// ==================================================================================================================== 
	registerHeader('GettingStarted', 'headingH1GettingStarted-Label', 'headingH1GettingStarted-Hint', 'H1', WORKFLOW_GROUPS.GETTING_STARTED, 'user');

	// --------------------------------------
	// -- H4: INTRODUCTION
	// --------------------------------------
	registerHeader('Introduction', 'headingH4Introduction-Label', 'headingH4Introduction-Hint', 'H4', WORKFLOW_GROUPS.GETTING_STARTED, 'user');

	// --------------------------------------
	// -- H2: COFFEE PUB SUITE
	// --------------------------------------
	registerHeader('CoffeePubSuite', 'headingH2CoffeePubSuite-Label', 'headingH2CoffeePubSuite-Hint', 'H2', WORKFLOW_GROUPS.GETTING_STARTED, 'world');

	// --------------------------------------
	// -- H2: COFFEE PUB SUITE
	// --------------------------------------
	registerHeader('CoffeePubSuite', 'headingH2CoffeePubSuite-Label', 'headingH2CoffeePubSuite-Hint', 'H2', WORKFLOW_GROUPS.GETTING_STARTED, 'world');

	let moduleStatus = checkInstalledModules();

	game.settings.register(MODULE.ID, "headingH4BlacksmithInstalled", {
		name: "Activated Coffee Pub Modules",
		hint: "The following Coffee Pub modules are activated: " + moduleStatus.activeModules + ". If you don't see a module you are expecting, check to see if you've activated it.",
		scope: "world",
		config: true,
		default: "",
		type: String,
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	game.settings.register(MODULE.ID, "headingH4BlacksmithMissing", {
		name: "Other Coffee Pub Modules",
		hint: "The following Coffee Pub modules are currently not installed or activated:  " + moduleStatus.missingModules + ".",
		scope: "world",
		config: true,
		default: "",
		type: String,
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	// ==================================================================================================================== 
	// ===== HR Visual Divider
	// ==================================================================================================================== 
	game.settings.register(MODULE.ID, "headingHR", {
		name: "",
		hint: "",
		scope: "world",
		config: true,
		default: "",
		type: String,
	});

	// --------------------------------------
	// -- H1: CAMPAIGN SETTINGS
	// --------------------------------------
	registerHeader('CampaignSettings', 'headingH2CampaignSettings-Label', 'headingH2CampaignSettings-Hint', 'H1', WORKFLOW_GROUPS.GETTING_STARTED, 'world');

	// --------------------------------------
	// -- H2: CAMPAIGN COMMON
	// --------------------------------------
	registerHeader('CampaignCommon', 'headingH3CampaignCommon-Label', 'headingH3CampaignCommon-Hint', 'H2', WORKFLOW_GROUPS.GETTING_STARTED, 'world');

	// -- Default Campaign Name --
	game.settings.register(MODULE.ID, 'defaultCampaignName', {
		name: MODULE.ID + '.defaultCampaignName-Label',
		hint: MODULE.ID + '.defaultCampaignName-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	game.settings.register(MODULE.ID, 'rulesVersion', {
		name: MODULE.ID + '.rulesVersion-Label',
		hint: MODULE.ID + '.rulesVersion-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: '2024',
		choices: {
			'2024': 'Modern Rules (2024)',
			'2014': 'Legacy Rules (2014)'
		},
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	game.settings.register(MODULE.ID, 'numRulebooks', {
		name: MODULE.ID + '.numRulebooks-Label',
		hint: MODULE.ID + '.numRulebooks-Hint',
		type: Number,
		scope: 'world',
		config: true,
		requiresReload: true,
		range: {
			min: 0,
			max: 15,
			step: 1
		},
		default: 0,
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	for (let i = 1; i <= 15; i++) {
		game.settings.register(MODULE.ID, `rulebookCompendium${i}`, {
			name: `Rulebook ${i}`,
			hint: null,
			scope: 'world',
			config: i <= (game.settings.get(MODULE.ID, 'numRulebooks') ?? 0),
			requiresReload: false,
			type: String,
			default: 'none',
			choices: BLACKSMITH.arrRulebookCompendiumChoices || getRulebookCompendiumChoices(),
			group: WORKFLOW_GROUPS.GETTING_STARTED
		});
	}

	game.settings.register(MODULE.ID, 'defaultRulebooks', {
		name: MODULE.ID + '.defaultRulebooks-Label',
		hint: MODULE.ID + '.defaultRulebooks-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	// --------------------------------------
	// -- H2: CAMPAIGN GEOGRAPHY
	// --------------------------------------
	registerHeader('CampaignGeography', 'headingH3CampaignGeography-Label', 'headingH3CampaignGeography-Hint', 'H2', WORKFLOW_GROUPS.GETTING_STARTED, 'world');


	// -- Default Campaign Realm --
	// Records that the one-time habitat migration has run. Not shown: it is a marker, not a preference.
	game.settings.register(MODULE.ID, 'geographyHabitatMigrated', {
		name: 'Habitat migration complete',
		hint: 'Internal marker recording that scene habitats have been migrated onto geography.',
		scope: "world",
		config: false,
		requiresReload: false,
		type: Boolean,
		default: false
	});

	game.settings.register(MODULE.ID, 'defaultCampaignRealm', {
		name: MODULE.ID + '.defaultCampaignRealm-Label',
		hint: MODULE.ID + '.defaultCampaignRealm-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: ''
	});

	// -- Default Campaign Region --
	game.settings.register(MODULE.ID, 'defaultCampaignRegion', {
		name: MODULE.ID + '.defaultCampaignRegion-Label',
		hint: MODULE.ID + '.defaultCampaignRegion-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: ''
	});

	// -- Default Campaign Site --
	game.settings.register(MODULE.ID, 'defaultCampaignSite', {	
		name: MODULE.ID + '.defaultCampaignSite-Label',	
		hint: MODULE.ID + '.defaultCampaignSite-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: ''
	});	

	// -- Default Campaign Area --
	game.settings.register(MODULE.ID, 'defaultCampaignArea', {
		name: MODULE.ID + '.defaultCampaignArea-Label',
		hint: MODULE.ID + '.defaultCampaignArea-Hint',	
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: ''
	});

	// --------------------------------------
	// -- H2: PARTY
	// --------------------------------------
	registerHeader('DefaultPartySettings', 'headingH2DefaultPartySettings-Label', 'headingH2DefaultPartySettings-Hint', 'H2', WORKFLOW_GROUPS.GETTING_STARTED, 'world');

	game.settings.register(MODULE.ID, 'defaultPartyName', {
		name: MODULE.ID + '.defaultPartyName-Label',
		hint: MODULE.ID + '.defaultPartyName-Hint',
		type: String,
		scope: 'world',
		config: true,
		default: 'Adventurers',
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	game.settings.register(MODULE.ID, 'defaultPartySize', {
		name: MODULE.ID + '.defaultPartySize-Label',
		hint: MODULE.ID + '.defaultPartySize-Hint',
		type: Number,
		scope: 'world',
		config: true,
		requiresReload: true,
		range: {
			min: 1,
			max: 20,
			step: 1
		},
		default: 4,
		group: WORKFLOW_GROUPS.GETTING_STARTED
	});

	for (let i = 1; i <= 20; i++) {
		game.settings.register(MODULE.ID, `partyMember${i}`, {
			name: `Party Member ${i}`,
			hint: null,
			scope: 'world',
			config: i <= (game.settings.get(MODULE.ID, 'defaultPartySize') ?? 0),
			requiresReload: false,
			type: String,
			default: 'none',
			choices: BLACKSMITH.arrPartyActorChoices || getActorChoices(),
			group: WORKFLOW_GROUPS.GETTING_STARTED
		});
	}

	// Remembered from the Deploy Party dialog rather than configured here: it is
	// the dialog's memory of the last answer, not a world policy.
	game.settings.register(MODULE.ID, 'partyDeployIncludeOwnedNpcs', {
		name: MODULE.ID + '.partyDeployIncludeOwnedNpcs-Label',
		hint: MODULE.ID + '.partyDeployIncludeOwnedNpcs-Hint',
		scope: 'world',
		config: false,
		requiresReload: false,
		type: Boolean,
		default: false
	});

	game.settings.register(MODULE.ID, 'defaultPartyMakeup', {
		name: MODULE.ID + '.defaultPartyMakeup-Label',
		hint: MODULE.ID + '.defaultPartyMakeup-Hint',
		scope: "world",
		config: false,
		requiresReload: false,
		type: String,
		default: ''
	});

	game.settings.register(MODULE.ID, 'defaultPartyLevel', {
		name: MODULE.ID + '.defaultPartyLevel-Label',
		hint: MODULE.ID + '.defaultPartyLevel-Hint',
		type: Number,
		scope: 'world',
		config: false,
		range: {
			min: 1,
			max: 20,
			step: 1
		},
		default: 1
	});

	// -- Party Leader - HIDDEN SETTING -- 
	game.settings.register(MODULE.ID, 'partyLeader', {
		name: 'Party Leader',
		hint: 'The currently selected party leader',
		scope: 'world',
		config: false,
		type: Object,
		default: { userId: '', actorId: '' }
	});

	// -- Party data (reputation and future per-scene/campaign data) - HIDDEN SETTING --
	// Calendar events: dated things belonging to the WORLD rather than to a person.
	// Not `config`, because they are authored from the calendar window -- a settings
	// row cannot express a recurring date.
	game.settings.register(MODULE.ID, 'calendarEvents', {
		name: 'Blacksmith Calendar Events',
		hint: 'Internal storage for world calendar events',
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	game.settings.register(MODULE.ID, 'blacksmithPartyData', {
		name: 'Blacksmith Party Data',
		hint: 'Internal storage for party reputation and other party data per scene',
		scope: 'world',
		config: false,
		type: Object,
		default: { scenes: {} }
	});

	// ==================================================================================================================== 
	// ==================================================================================================================== 
	// == IMPORTS
	// ==================================================================================================================== 
	// ==================================================================================================================== 
	registerHeader('Imports', 'headingH1Imports-Label', 'headingH1Imports-Hint', 'H1', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	// --------------------------------------
	// -- H2: Item
	// --------------------------------------
	registerHeader('ItemImports', 'headingH2ItemImports-Label', 'headingH2ItemImports-Hint', 'H2', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	// -- Enhanced Image Guessing --
	game.settings.register(MODULE.ID, 'enableEnhancedImageGuessing', {
		name: MODULE.ID + '.enableEnhancedImageGuessing-Label',
		hint: MODULE.ID + '.enableEnhancedImageGuessing-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
	});

	// --------------------------------------
	// -- H2: Journal
	// --------------------------------------
	registerHeader('JournalImports', 'headingH2JournalImports-Label', 'headingH2JournalImports-Hint', 'H2', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	// --------------------------------------
	// -- H3: Narrative
	// --------------------------------------
	registerHeader('NarrativeGenerator', 'headingH2NarrativeGenerator-Label', 'headingH2NarrativeGenerator-Hint', 'H3', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');


	// --------------------------------------
	// -- H4: Narrative Configuration	
	// --------------------------------------
	registerHeader('NarrativeConfiguration', 'headingH3NarrativeConfiguration-Label', 'headingH3NarrativeConfiguration-Hint', 'H4', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');
	
	// -- Default Narrative Folder --
	// -- Remembered per-compendium / world selections for the journal Generate tab (hidden) --
	game.settings.register(MODULE.ID, 'journalPromptCompendiumSelections', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user authoring choices shared by every JSON importer (type, fields,
	// checkboxes, and clean/guided output). Campaign/geography defaults remain
	// in their existing world settings.
	game.settings.register(MODULE.ID, 'jsonImporterAuthoringState', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	game.settings.register(MODULE.ID, 'toastSendPreferences', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Compendium Search palette: last {type, subtype}. Client scope — this is one
	// user's browsing state, not world configuration. The query itself is
	// deliberately not stored; a stale search waiting on open is noise.
	game.settings.register(MODULE.ID, 'compendiumSearchPreferences', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// -- Show Compendium Search in Menubar --
	game.settings.register(MODULE.ID, 'compendiumSearchShowInMenubar', {
		name: MODULE.ID + '.compendiumSearchShowInMenubar-Label',
		hint: MODULE.ID + '.compendiumSearchShowInMenubar-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// -- Players May Add From Compendium Search --
	game.settings.register(MODULE.ID, 'compendiumSearchPlayerAdd', {
		name: MODULE.ID + '.compendiumSearchPlayerAdd-Label',
		hint: MODULE.ID + '.compendiumSearchPlayerAdd-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		// World, not client: who may pull content onto a sheet is a table rule, and a
		// client-scoped permission is one the person being governed can turn off.
		scope: 'world',
		// On, because that is what the palette already did. Turning it off is a decision a
		// table makes, not one an update makes for them.
		default: true,
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// Saved Send Toast templates: { [name]: appearance + target bundle }. World
	// scope — the template library is shared by all GMs; built-in templates are
	// code-side and never stored here.
	game.settings.register(MODULE.ID, 'toastSendTemplates', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	});

	game.settings.register(MODULE.ID, 'defaultNarrativeFolder', {
		name: MODULE.ID + '.defaultNarrativeFolder-Label',
		hint: MODULE.ID + '.defaultNarrativeFolder-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: 'New Narratives',
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// -- Default Narrative Image (optional path) --
	game.settings.register(MODULE.ID, 'narrativeDefaultImagePath', {
		name: MODULE.ID + '.narrativeDefaultImagePath-Label',
		hint: MODULE.ID + '.narrativeDefaultImagePath-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		filePicker: 'image',  // 'image' rather than `true`: a bare true falls through to every
		// file category (client/applications/settings/config.mjs:93-103), so the browse
		// button opened on audio and fonts as readily as on images.
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// -- Default Character Image (optional path) --
	game.settings.register(MODULE.ID, 'narrativeDefaultCharacterImagePath', {
		name: MODULE.ID + '.narrativeDefaultCharacterImagePath-Label',
		hint: MODULE.ID + '.narrativeDefaultCharacterImagePath-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		filePicker: 'image',  // 'image' rather than `true`: a bare true falls through to every
		// file category (client/applications/settings/config.mjs:93-103), so the browse
		// button opened on audio and fonts as readily as on images.
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// --------------------------------------
	// -- H3: Encounter
	// --------------------------------------
	registerHeader('EncounterGenerator', 'headingH2EncounterGenerator-Label', 'headingH2EncounterGenerator-Hint', 'H3', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	// -- Encounter Folder --
	game.settings.register(MODULE.ID, 'encounterFolder', {
		name: MODULE.ID + '.encounterFolder-Label',
		hint: MODULE.ID + '.encounterFolder-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Encounters',
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// -- Default Encounter Card Image Selection --
	game.settings.register(MODULE.ID, 'encounterDefaultCardImage', {
		name: MODULE.ID + '.encounterDefaultCardImage-Label',
		hint: MODULE.ID + '.encounterDefaultCardImage-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'none',
		choices: {
			'none': 'No Image',
			'custom': 'Custom: Paste the Path Below',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-acid-1.webp': 'Damage: Acid 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-acid-2.webp': 'Damage: Acid 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-acid-3.webp': 'Damage: Acid 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-bludgeoning-1.webp': 'Damage: Bludgeoning 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-bludgeoning-2.webp': 'Damage: Bludgeoning 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-bludgeoning-3.webp': 'Damage: Bludgeoning 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-bludgeoning-4.webp': 'Damage: Bludgeoning 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-cold-1.webp': 'Damage: Cold 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-cold-2.webp': 'Damage: Cold 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-cold-3.webp': 'Damage: Cold 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-cold-4.webp': 'Damage: Cold 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-1.webp': 'Damage: Fire 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-2.webp': 'Damage: Fire 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-3.webp': 'Damage: Fire 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-4.webp': 'Damage: Fire 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-5.webp': 'Damage: Fire 5',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-fire-6.webp': 'Damage: Fire 6',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-force-1.webp': 'Damage: Force 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-force-2.webp': 'Damage: Force 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-force-3.webp': 'Damage: Force 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-force-4.webp': 'Damage: Force 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-lightning-1.webp': 'Damage: Lightning 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-lightning-2.webp': 'Damage: Lightning 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-lightning-3.webp': 'Damage: Lightning 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-lightning-4.webp': 'Damage: Lightning 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-necrotic-1.webp': 'Damage: Necrotic 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-necrotic-2.webp': 'Damage: Necrotic 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-necrotic-3.webp': 'Damage: Necrotic 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-necrotic-4.webp': 'Damage: Necrotic 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-necrotic-5.webp': 'Damage: Necrotic 5',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-1.webp': 'Damage: Oops 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-2.webp': 'Damage: Oops 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-3.webp': 'Damage: Oops 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-4.webp': 'Damage: Oops 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-5.webp': 'Damage: Oops 5',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-6.webp': 'Damage: Oops 6',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-7.webp': 'Damage: Oops 7',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-8.webp': 'Damage: Oops 8',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-9.webp': 'Damage: Oops 9',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-10.webp': 'Damage: Oops 10',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-oops-11.webp': 'Damage: Oops 11',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-piercing-1.webp': 'Damage: Piercing 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-piercing-2.webp': 'Damage: Piercing 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-piercing-3.webp': 'Damage: Piercing 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-poison-1.webp': 'Damage: Poison 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-poison-2.webp': 'Damage: Poison 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-poison-3.webp': 'Damage: Poison 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-poison-4.webp': 'Damage: Poison 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-poison-5.webp': 'Damage: Poison 5',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-psychic-1.webp': 'Damage: Psychic 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-psychic-2.webp': 'Damage: Psychic 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-psychic-3.webp': 'Damage: Psychic 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-psychic-4.webp': 'Damage: Psychic 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-radiant-1.webp': 'Damage: Radiant 1',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-radiant-2.webp': 'Damage: Radiant 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-radiant-3.webp': 'Damage: Radiant 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-radiant-4.webp': 'Damage: Radiant 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-slashing-1.webp': 'Damage: Slashing 1',
			'modules/coffee-pub-blacksmith/images/banners-damage-slashing-2.webp': 'Damage: Slashing 2',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-slashing-3.webp': 'Damage: Slashing 3',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-slashing-4.webp': 'Damage: Slashing 4',
			'modules/coffee-pub-blacksmith/images/banners/banners-damage-thunder-1.webp': 'Damage: Thunder 1'
		},
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// -- Default Encounter Image Path (with FilePicker) --
	game.settings.register(MODULE.ID, 'encounterDefaultImagePath', {
		name: MODULE.ID + '.encounterDefaultImagePath-Label',
		hint: MODULE.ID + '.encounterDefaultImagePath-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		filePicker: 'image',  // 'image' rather than `true`: a bare true falls through to every
		// file category (client/applications/settings/config.mjs:93-103), so the browse
		// button opened on audio and fonts as readily as on images.
		group: WORKFLOW_GROUPS.MANAGE_CONTENT
	});

	// --------------------------------------
	// -- H2: Compendiums
	// --------------------------------------
	registerHeader('CompendiumMapping', 'headingH2CompendiumMapping-Label', 'headingH2CompendiumMapping-Hint', 'H2', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	// Every compendium that can supply a type is offered to that type's dropdowns.
	// Choices are fixed at registration, so a newly installed package appears after
	// one reload.
	getCompendiumChoices();

	// Dynamically register settings for ALL compendium types found in the system
	// This includes Actor, Item, Spell, Feature, and any other types (JournalEntry, RollTable, etc.)
	registerDynamicCompendiumTypes();

	// --------------------------------------
	// -- H2: Asset Mapping (shipped asset-defaults JSON; volumes/nameplates/MVP ship under resources/ — not overridable here)
	// --------------------------------------
	registerHeader('AssetMapping', 'headingH2AssetMapping-Label', 'headingH2AssetMapping-Hint', 'H2', WORKFLOW_GROUPS.MANAGE_CONTENT, 'world');

	const assetMapDefaultPath = (fileName) => `modules/${MODULE.ID}/resources/asset-defaults/${fileName}`;

	const assetMapField = (key, labelKey, hintKey, defaultFileName) => {
		game.settings.register(MODULE.ID, key, {
			name: MODULE.ID + labelKey,
			hint: MODULE.ID + hintKey,
			scope: 'world',
			config: true,
			type: String,
			default: assetMapDefaultPath(defaultFileName),
			filePicker: true,
			group: WORKFLOW_GROUPS.MANAGE_CONTENT,
			onChange: () => {
				void import('./utility-asset-loader.js').then(m => m.reloadAssetManifestsFromWorldSettings());
			}
		});
	};
	assetMapField('assetMapBackgroundImagesJson', '.assetMapBackgroundImagesJson-Label', '.assetMapBackgroundImagesJson-Hint', 'assets-background-cards.json');
	assetMapField('assetMapIconsJson', '.assetMapIconsJson-Label', '.assetMapIconsJson-Hint', 'assets-icons.json');
	assetMapField('assetMapSoundsJson', '.assetMapSoundsJson-Label', '.assetMapSoundsJson-Hint', 'assets-sounds.json');
	assetMapField('assetMapBannersJson', '.assetMapBannersJson-Label', '.assetMapBannersJson-Hint', 'assets-banners.json');

	// ==================================================================================================================== 
	// ==================================================================================================================== 
	// == H1: LAYOUT AND EXPERIENCE
	// ==================================================================================================================== 
	// ==================================================================================================================== 
	registerHeader('LayoutAndExperience', 'headingH1LayoutAndExperience-Label', 'headingH1LayoutAndExperience-Hint', 'H1', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');

	// Make live card themes available to other settings and modules.
	getThemeChoices();

	// --------------------------------------
	// -- H2: FOUNDRY ENHANCEMENTS
	// --------------------------------------
	registerHeader('FoundryEnhancements', 'headingH2FoundryEnhancements-Label', 'headingH2FoundryEnhancements-Hint', 'H2', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');

	// No H3 here. There was a Quality of Life heading, but its only member was the
	// object link style, and `coreLoadingProgress` below never rendered under it --
	// it is registered from blacksmith.js during `init`, long before registerSettings()
	// runs in `ready`, so it appears at the very top of Blacksmith's settings above
	// every heading. Removing the link style would have left an empty heading.

	// -- Foundry Loading Progress--
	ensureCoreLoadingProgressSettingRegistered();


	// --------------------------------------
	// -- H3: CANVAS TOOLS
	// --------------------------------------
	registerHeader('CanvasTools', 'headingH3CanvasTools-Label', 'headingH3CanvasTools-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');

	// -- Hide / Show UI: which Foundry regions are affected by the toggle, hotkey, and Apply on Load --
	game.settings.register(MODULE.ID, 'canvasToolsHideUIIncludeToolbar', {
		name: MODULE.ID + '.canvasToolsHideUIIncludeToolbar-Label',
		hint: MODULE.ID + '.canvasToolsHideUIIncludeToolbar-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'canvasToolsHideUIIncludeSceneControls', {
		name: MODULE.ID + '.canvasToolsHideUIIncludeSceneControls-Label',
		hint: MODULE.ID + '.canvasToolsHideUIIncludeSceneControls-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'canvasToolsHideUIIncludePlayers', {
		name: MODULE.ID + '.canvasToolsHideUIIncludePlayers-Label',
		hint: MODULE.ID + '.canvasToolsHideUIIncludePlayers-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'canvasToolsHideUIIncludeHotbar', {
		name: MODULE.ID + '.canvasToolsHideUIIncludeHotbar-Label',
		hint: MODULE.ID + '.canvasToolsHideUIIncludeHotbar-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'canvasToolsHideUIIncludeFloatingChat', {
		name: MODULE.ID + '.canvasToolsHideUIIncludeFloatingChat-Label',
		hint: MODULE.ID + '.canvasToolsHideUIIncludeFloatingChat-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Hide UI On Load --
	game.settings.register(MODULE.ID, 'canvasToolsHideUIOnLoad', {
		name: MODULE.ID + '.canvasToolsHideUIOnLoad-Label',
		hint: MODULE.ID + '.canvasToolsHideUIOnLoad-Hint',
  		type: Boolean,
  		config: true,
  		requiresReload: false,
  		scope: 'user',
  		default: false,
  		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
  	});

	// --------------------------------------
	// -- H3: PINS
	// --------------------------------------
	registerHeader('Pins', 'headingH3Pins-Label', 'headingH3Pins-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'world');

	game.settings.register(MODULE.ID, 'pinsAllowPlayerWrites', {
		name: MODULE.ID + '.pinsAllowPlayerWrites-Label',
		hint: MODULE.ID + '.pinsAllowPlayerWrites-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'pinsClusterWhenZoomedOut', {
		name: MODULE.ID + '.pinsClusterWhenZoomedOut-Label',
		hint: MODULE.ID + '.pinsClusterWhenZoomedOut-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE,
		onChange: () => {
			void import('./manager-pins-renderer.js').then(m => m.PinRenderer.refreshLayout());
		}
	});

	game.settings.register(MODULE.ID, 'pinsRelinkSource', {
		name: MODULE.ID + '.pinsRelinkSource-Label',
		hint: MODULE.ID + '.pinsRelinkSource-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'compendiums',
		choices: {
			'compendiums': 'Compendiums',
			'world': 'This World',
			'both': 'Compendiums, then This World'
		},
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'pinsRelinkAsk', {
		name: MODULE.ID + '.pinsRelinkAsk-Label',
		hint: MODULE.ID + '.pinsRelinkAsk-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'pinsRelinkAllCompendiums', {
		name: MODULE.ID + '.pinsRelinkAllCompendiums-Label',
		hint: MODULE.ID + '.pinsRelinkAllCompendiums-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'pinTaxonomyOverrideJson', {
		name: 'Pin Taxonomy Override JSON',
		hint: 'Optional world-level JSON path to merge over the shipped pin taxonomy. Leave blank to use only the built-in defaults.',
		scope: 'world',
		config: true,
		type: String,
		default: '',
		filePicker: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE,
		onChange: () => {
			void import('./manager-pins.js').then(async ({ PinManager }) => {
				PinManager.invalidateBuiltinTaxonomy();
				await PinManager.ensureBuiltinTaxonomyLoaded();
			});
		}
	});

	// -------------------------------------------------------
	// -- TAGS SYSTEM (internal data settings, no config UI)
	// -------------------------------------------------------

	// Central tag assignment store: { [contextKey]: { [recordId]: string[] } }
	game.settings.register(MODULE.ID, 'tagAssignments', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	});

	// World tag registry: sorted string[] of every tag ever used
	game.settings.register(MODULE.ID, 'tagRegistry', {
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	// Per-user visibility map: { [tag | contextKey.tag]: boolean }
	game.settings.register(MODULE.ID, 'tagVisibility', {
		scope: 'user',
		config: false,
		type: Object,
		default: {}
	});

	// Optional path to a JSON file that overrides tag-taxonomy.json entries
	game.settings.register(MODULE.ID, 'tagTaxonomyOverrideJson', {
		name: 'Tag Taxonomy Override JSON',
		hint: 'Optional world-level JSON path to merge over the shipped tag taxonomy. Leave blank to use only the built-in defaults.',
		scope: 'world',
		config: true,
		type: String,
		default: '',
		filePicker: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE,
		onChange: () => {
			void import('./manager-tags.js').then(async ({ TagManager }) => {
				TagManager.invalidateTaxonomy();
				await TagManager.ensureTaxonomyLoaded();
			});
		}
	});

	// One-time migration sentinel: set true after pinTagRegistry is seeded into tagRegistry
	// One-time sentinel: set true after the assignment rows written by the old pin tag
	// mirror have been removed. Pin tags live in pin data and contribute to the registry;
	// they no longer occupy a row in tagAssignments. See architecture-tags.md.
	game.settings.register(MODULE.ID, 'pinTagRowsPurged', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	});

	game.settings.register(MODULE.ID, 'tagsMigrationComplete', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	});

	// One-time migration sentinel: set true after existing pin.tags[] are backfilled into tagAssignments
	game.settings.register(MODULE.ID, 'tagsAssignmentsMigrated', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	});

	// --------------------------------------
	// -- H3: SIDEBARS
	// --------------------------------------
	registerHeader('Sidebars', 'headingH3Sidebars-Label', 'headingH3Sidebars-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');


	// -- Sidebar UI --
	game.settings.register(MODULE.ID, 'sidebarStyleUI', {
		name: MODULE.ID + '.sidebarStyleUI-Label',
		hint: MODULE.ID + '.sidebarStyleUI-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Sidebar PIN --
	game.settings.register(MODULE.ID, 'sidebarPinUI', {
		name: MODULE.ID + '.sidebarPinUI-Label',
		hint: MODULE.ID + '.sidebarPinUI-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Sidebar Manual Rolls --
	game.settings.register(MODULE.ID, 'sidebarManualRollsEnabled', {
		name: MODULE.ID + '.sidebarManualRollsEnabled-Label',
		hint: MODULE.ID + '.sidebarManualRollsEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});


	// -- Sidebar Player Manual Rolls --
	game.settings.register(MODULE.ID, 'sidebarManualRollsPlayersEnabled', {
		name: MODULE.ID + '.sidebarManualRollsPlayersEnabled-Label',
		hint: MODULE.ID + '.sidebarManualRollsPlayersEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Sidebar Combat Chat --
	game.settings.register(MODULE.ID, 'sidebarCombatChatEnabled', {
		name: MODULE.ID + '.sidebarCombatChatEnabled-Label',
		hint: MODULE.ID + '.sidebarCombatChatEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// --------------------------------------
	// -- H3: NOTES
	// --------------------------------------
	// World: the only setting under it is world-scope, so a 'user' heading would
	// show players a heading with nothing beneath it.
	registerHeader('Notes', 'headingH3Notes-Label', 'headingH3Notes-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'world');

	// -- Notes Journal --
	// Notes are pages inside one journal rather than an entry each, so a world with
	// two hundred notes does not get two hundred sidebar entries. The GM picks it
	// because the ownership is theirs to set: players need OBSERVER on that entry
	// before they can create a note at all.
	game.settings.register(MODULE.ID, 'notesJournal', {
		name: MODULE.ID + '.notesJournal-Label',
		hint: MODULE.ID + '.notesJournal-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'none',
		// Built here rather than as a function: registerSettings runs in `ready`, so
		// game.journal is populated, and Blacksmith's other dropdowns do the same.
		choices: (() => {
			const choices = { 'none': '- Select Journal -' };
			for (const journal of game.journal?.contents ?? []) choices[journal.id] = journal.name;
			return choices;
		})(),
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// --------------------------------------
	// -- H3: MENUBAR TOOLS
	// --------------------------------------
	// User scope: every setting under it is player-visible, so a world-scope heading here
	// would hide the heading from players while leaving its toggles on screen.
	registerHeader('MenubarTools', 'headingH3MenubarTools-Label', 'headingH3MenubarTools-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');

	// -- Health Tool --
	game.settings.register(MODULE.ID, 'showHealthMenubarTool', {
		name: MODULE.ID + '.showHealthMenubarTool-Label',
		hint: MODULE.ID + '.showHealthMenubarTool-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE,
		// Reached through the module api rather than importing MenuBar, to keep settings.js
		// free of a subsystem import it otherwise has no need for.
		onChange: () => {
			try { game.modules.get(MODULE.ID)?.api?.renderMenubar?.(true); } catch (_) {}
		}
	});

	// --------------------------------------
	// -- H3: TOOLBAR
	// --------------------------------------
	registerHeader('Toolbar', 'headingH3Toolbar-Label', 'headingH3Toolbar-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'user');

	// -- Toolbar Display Style --
	game.settings.register(MODULE.ID, 'toolbarDisplayStyle', {
		name: MODULE.ID + '.toolbarDisplayStyle-Label',
		hint: MODULE.ID + '.toolbarDisplayStyle-Hint',
		scope: "user",
		config: true,
		default: 'labels',
		type: String,
		choices: {
			'none': 'Foundry Default',
			'dividers': 'Category Dividers',
			'labels': 'Category Labels'
		},
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Clear All Targets Button --
	game.settings.register(MODULE.ID, 'toolbarShowClearTargets', {
		name: MODULE.ID + '.toolbarShowClearTargets-Label',
		hint: MODULE.ID + '.toolbarShowClearTargets-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE,
		onChange: () => {
			// Rebuild scene controls so the button appears/disappears immediately
			try {
				ui.controls?.render({ reset: true });
			} catch (e) {
				// Controls not ready yet; the next render will pick up the setting
			}
		}
	});

	// --------------------------------------
	// -- H3: SCENES
	// --------------------------------------
	registerHeader('Scenes', 'headingH3Scenes-Label', 'headingH3Scenes-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'world');

	// -- SCENE INTERACTIONS --
	game.settings.register(MODULE.ID, 'enableSceneInteractions', {
		name: MODULE.ID + '.enableSceneInteractions-Label',
		hint: MODULE.ID + '.enableSceneInteractions-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- SCENE BEHAVIORS --
	game.settings.register(MODULE.ID, 'enableSceneClickBehaviors', {
		name: MODULE.ID + '.enableSceneClickBehaviors-Label',
		hint: MODULE.ID + '.enableSceneClickBehaviors-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Scene Text Align --
	game.settings.register(MODULE.ID, 'sceneTextAlign', {
		name: MODULE.ID + '.sceneTextAlign-Label',
		hint: MODULE.ID + '.sceneTextAlign-Hint',
		scope: 'world',
		config: true,
		requiresReload: true,
		type: String,
		default: 'left',
		choices: {
			'center': 'Foundry Default (Center)',
			'left': 'Left Align Scene Title',
			'right': 'Right Align Scene Title',
		},
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});


	// -- Scene Text Size --
	game.settings.register(MODULE.ID, 'sceneFontSize', {
		name: MODULE.ID + '.sceneFontSize-Label',
		hint: MODULE.ID + '.sceneFontSize-Hint',
		scope: "world",
		config: true,
		requiresReload: true,
		type: Number,
		range: {
			min: .5,
			max: 3,
			step: .05,
		},
		default: 1,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Scene Title Padding --
	game.settings.register(MODULE.ID, 'sceneTitlePadding', {
		name: MODULE.ID + '.sceneTitlePadding-Label',
		hint: MODULE.ID + '.sceneTitlePadding-Hint',
		scope: "world",
		config: true,
		requiresReload: true,
		type: Number,
		range: {
			min: -2,
			max: 30,
			step: 1,
		},
		default: 0,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Scene Panel Height --
	game.settings.register(MODULE.ID, 'scenePanelHeight', {
		name: MODULE.ID + '.scenePanelHeight-Label',
		hint: MODULE.ID + '.scenePanelHeight-Hint',
		scope: "world",
		config: true,
		requiresReload: true,
		type: Number,
		range: {
			min: 30,
			max: 300,
			step: 5,
		},
		default: 100,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// --------------------------------------
	// -- H3: CHAT CARDS
	// --------------------------------------
	registerHeader('CardAdjustments', 'headingH3CardAdjustments-Label', 'headingH3CardAdjustments-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'world');

	game.settings.register(MODULE.ID, 'defaultCardTheme', {
		name: MODULE.ID + '.defaultCardTheme-Label',
		hint: MODULE.ID + '.defaultCardTheme-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'default',
		choices: BLACKSMITH.arrThemeChoices,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'cardColorMode', {
		name: MODULE.ID + '.cardColorMode-Label',
		hint: MODULE.ID + '.cardColorMode-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'follow',
		choices: {
			'follow': 'Follow Foundry',
			'light': 'Light Mode',
			'dark': 'Dark Mode'
		},
		onChange: () => ChatCardsManager.applyColorMode(),
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'hideRollTableIcon', {
		name: MODULE.ID + '.hideRollTableIcon-Label',
		hint: MODULE.ID + '.hideRollTableIcon-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// -- Chat Gap --
	game.settings.register(MODULE.ID, 'chatSpacing', {
		name: MODULE.ID + '.chatSpacing-Label',
		hint: MODULE.ID + '.chatSpacing-Hint',
		scope: "world",
		requiresReload: true,
		config: true,
		type: Number,
		range: {
			min: 0,
			max: 20,
			step: 1,
		},
		default: 3,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	game.settings.register(MODULE.ID, 'removeChatCardPadding', {
		name: MODULE.ID + '.removeChatCardPadding-Label',
		hint: MODULE.ID + '.removeChatCardPadding-Hint',
		scope: "world",
		config: true,
		requiresReload: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});


	// --------------------------------------
	// -- H3: JOURNAL TOOLS
	// --------------------------------------
	registerHeader('JournalTools', 'headingH3JournalTools-Label', 'headingH3JournalTools-Hint', 'H3', WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE, 'world');

	// -- Journal Tools --
	game.settings.register(MODULE.ID, 'enableJournalTools', {
		name: MODULE.ID + '.enableJournalTools-Label',
		hint: MODULE.ID + '.enableJournalTools-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
	});

	// -- Enable Journal Double-Click --
	game.settings.register(MODULE.ID, 'enableJournalDoubleClick', {
		name: MODULE.ID + '.enableJournalDoubleClick-Label',
		hint: MODULE.ID + '.enableJournalDoubleClick-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.THEMES_AND_EXPERIENCE
	});

	// ==================================================================================================================== 
	// ==================================================================================================================== 
	// == RUN THE GAME
	// ==================================================================================================================== 
	// ==================================================================================================================== 
	registerHeader('RunTheGame', 'headingH1RunTheGame-Label', 'headingH1RunTheGame-Hint', 'H1', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// --------------------------------------
	// -- H2: Vision (GM Quickview)
	// --------------------------------------
	// World: Quickview is a GM clarity mode -- the keybinding is restricted and the
	// handler returns early for a player -- so the whole section is GM-only.
	registerHeader('Vision', 'headingH2Vision-Label', 'headingH2Vision-Hint', 'H2', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	game.settings.register(MODULE.ID, 'enableQuickViewFeature', {
		name: MODULE.ID + '.enableQuickViewFeature-Label',
		hint: MODULE.ID + '.enableQuickViewFeature-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'quickViewEnabled', {
		name: MODULE.ID + '.quickViewEnabled-Label',
		hint: MODULE.ID + '.quickViewEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME,
		onChange: async (value) => {
			if (!getSettingSafely(MODULE.ID, 'enableQuickViewFeature', true)) return;
			try {
				const { QuickViewUtility } = await import('./utility-quickview.js');
				await QuickViewUtility._onQuickViewEnabledSettingChange(!!value);
			} catch {
				/* module cycling */
			}
		}
	});

	game.settings.register(MODULE.ID, 'quickViewDarknessAlpha', {
		name: MODULE.ID + '.quickViewDarknessAlpha-Label',
		hint: MODULE.ID + '.quickViewDarknessAlpha-Hint',
		type: Number,
		range: { min: 0.2, max: 1, step: 0.05 },
		default: 0.5,
		config: true,
		requiresReload: false,
		scope: 'world',
		group: WORKFLOW_GROUPS.RUN_THE_GAME,
		onChange: async () => {
			if (!getSettingSafely(MODULE.ID, 'enableQuickViewFeature', true)) return;
			try {
				const { QuickViewUtility } = await import('./utility-quickview.js');
				if (QuickViewUtility.isActive()) QuickViewUtility._applyLightingBoost();
			} catch {
				/* module cycling / non-canvas */
			}
		}
	});

	game.settings.register(MODULE.ID, 'quickViewSightHighlightColor', {
		name: MODULE.ID + '.quickViewSightHighlightColor-Label',
		hint: MODULE.ID + '.quickViewSightHighlightColor-Hint',
		type: String,
		default: '#ffcc33',
		config: true,
		requiresReload: false,
		scope: 'world',
		group: WORKFLOW_GROUPS.RUN_THE_GAME,
		onChange: async () => {
			if (!getSettingSafely(MODULE.ID, 'enableQuickViewFeature', true)) return;
			try {
				const { QuickViewUtility } = await import('./utility-quickview.js');
				if (QuickViewUtility.isActive()) QuickViewUtility._showAllTokens();
			} catch {
				/* module cycling / non-canvas */
			}
		}
	});

	// --------------------------------------
	// -- H2: Combat
	// --------------------------------------
	registerHeader('CombatEnhancements', 'headingH2CombatEnhancements-Label', 'headingH2CombatEnhancements-Hint', 'H2', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	
	
	// --------------------------------------
	// -- H3: Combat Tracker Behaviors
	// --------------------------------------
	registerHeader('CombatTrackerBehaviors', 'headingH3CombatTrackerBehaviors-Label', 'headingH3CombatTrackerBehaviors-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// -- Combat Tracker Size Data - HIDDEN SETTING
	game.settings.register(MODULE.ID, 'combatTrackerSize', {
		scope: 'client',
		config: false,
		type: Object,
		default: {},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Open Combat Tracker --
	game.settings.register(MODULE.ID, 'combatTrackerOpen', {
		name: MODULE.ID + '.combatTrackerOpen-Label',
		hint: MODULE.ID + '.combatTrackerOpen-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Make Combat Tracker Resizable --
	game.settings.register(MODULE.ID, 'combatTrackerResizable', {
		name: MODULE.ID + '.combatTrackerResizable-Label',
		hint: MODULE.ID + '.combatTrackerResizable-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// -- Show Health Bar --
	// World, not user: the GM decides whether health bars appear for everyone. A player
	// toggling their own would be deciding what the GM chose to conceal.
	game.settings.register(MODULE.ID, 'combatTrackerShowHealthBar', {
		name: MODULE.ID + '.combatTrackerShowHealthBar-Label',
		hint: MODULE.ID + '.combatTrackerShowHealthBar-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	
	// -- Hide HEalth Bars for Enemy Combatants --
	game.settings.register(MODULE.ID, 'combatTrackerHideHealthBars', {
		name: MODULE.ID + '.combatTrackerHideHealthBars-Label',
		hint: MODULE.ID + '.combatTrackerHideHealthBars-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Show Portraits --
	// World, for the same reason as the health bar: a table-wide presentation choice.
	game.settings.register(MODULE.ID, 'combatTrackerShowPortraits', {
		name: MODULE.ID + '.combatTrackerShowPortraits-Label',
		hint: MODULE.ID + '.combatTrackerShowPortraits-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Combat Tracker Tools
	// --------------------------------------
	registerHeader('CombatTrackerTools', 'headingH3CombatTrackerTools-Label', 'headingH3CombatTrackerTools-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// -- Set Current Combatant Icon --
	game.settings.register(MODULE.ID, 'combatTrackerSetCurrentCombatant', {
		name: MODULE.ID + '.combatTrackerSetCurrentCombatant-Label',
		hint: MODULE.ID + '.combatTrackerSetCurrentCombatant-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});
	
	// -- Clear Initiative --
	game.settings.register(MODULE.ID, 'combatTrackerClearInitiative', {
		name: MODULE.ID + '.combatTrackerClearInitiative-Label',
		hint: MODULE.ID + '.combatTrackerClearInitiative-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});
	
	// -- Auto-Select Current Turn Token --
	game.settings.register(MODULE.ID, 'combatTrackerAutoSelectToken', {
		name: MODULE.ID + '.combatTrackerAutoSelectToken-Label',
		hint: MODULE.ID + '.combatTrackerAutoSelectToken-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Pan To Current Combatant --
	// World, and GM-only in effect: yanking a player's viewport on someone else's turn is
	// disorienting, so only the GM's canvas follows the turn order.
	game.settings.register(MODULE.ID, 'combatTrackerPanToCombatant', {
		name: MODULE.ID + '.combatTrackerPanToCombatant-Label',
		hint: MODULE.ID + '.combatTrackerPanToCombatant-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Set First Combatant --
	game.settings.register(MODULE.ID, 'combatTrackerSetFirstTurn', {
		name: MODULE.ID + '.combatTrackerSetFirstTurn-Label',
		hint: MODULE.ID + '.combatTrackerSetFirstTurn-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});
	
	// -- Announce a Critical Initiative Roll --
	// The scope is a setting rather than a constant because `character` and
	// `playerOwned` genuinely disagree: a player's summons are player-owned NPCs, and
	// a table that wants them counted should not have to patch code.
	game.settings.register(MODULE.ID, 'initiativeCritAnnounce', {
		name: MODULE.ID + '.initiativeCritAnnounce-Label',
		hint: MODULE.ID + '.initiativeCritAnnounce-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'initiativeCritScope', {
		name: MODULE.ID + '.initiativeCritScope-Label',
		hint: MODULE.ID + '.initiativeCritScope-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			'character': 'Player characters only',
			'playerOwned': 'Anything a player owns',
			'all': 'Everyone, monsters included'
		},
		default: 'character',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'initiativeCritPresentation', {
		name: MODULE.ID + '.initiativeCritPresentation-Label',
		hint: MODULE.ID + '.initiativeCritPresentation-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			'toast': 'A toast',
			'card': 'A chat card',
			'both': 'Both'
		},
		default: 'toast',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Mark NPCs Defeated at Zero Hit Points --
	// World scope, and not negotiable: this decides the turn order, and a turn order
	// that differs per client is not a turn order.
	game.settings.register(MODULE.ID, 'combatAutoMarkDefeated', {
		name: MODULE.ID + '.combatAutoMarkDefeated-Label',
		hint: MODULE.ID + '.combatAutoMarkDefeated-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Clear Effects When Defeated --
	// World scope, same GM-write reasoning as the setting above. Cosmetic/hygiene
	// only -- it never touches the `defeated` field or turn order -- but still a
	// world-wide behavior, not a per-client preference.
	game.settings.register(MODULE.ID, 'combatClearEffectsOnDefeat', {
		name: MODULE.ID + '.combatClearEffectsOnDefeat-Label',
		hint: MODULE.ID + '.combatClearEffectsOnDefeat-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Roll Initiative for Monstars and NPCs --
	game.settings.register(MODULE.ID, 'combatTrackerRollInitiativeNonPlayer', {
		name: MODULE.ID + '.combatTrackerRollInitiativeNonPlayer-Label',
		hint: MODULE.ID + '.combatTrackerRollInitiativeNonPlayer-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Roll Initiative for Player Characters --
	game.settings.register(MODULE.ID, 'combatTrackerRollInitiativePlayer', {
		name: MODULE.ID + '.combatTrackerRollInitiativePlayer-Label',
		hint: MODULE.ID + '.combatTrackerRollInitiativePlayer-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Hide Initiative Roll Chat Cards --
	game.settings.register(MODULE.ID, 'combatTrackerHideInitiativeRoll', {
		name: MODULE.ID + '.combatTrackerHideInitiativeRoll-Label',
		hint: MODULE.ID + '.combatTrackerHideInitiativeRoll-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// -- Clear Targets After Turn --
	game.settings.register(MODULE.ID, 'clearTargetsAfterTurn', {
		name: MODULE.ID + '.clearTargetsAfterTurn-Label',
		hint: MODULE.ID + '.clearTargetsAfterTurn-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: false,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Monster/NPC Initiative --
	game.settings.register(MODULE.ID, 'combatTrackerAddInitiative', {
		name: MODULE.ID + '.combatTrackerAddInitiative-Label',
		hint: MODULE.ID + '.combatTrackerAddInitiative-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'none',
		choices: {
			'none': 'Do Nothing: Just add the Monster/NPC to the combat tracker',
			'auto': 'Roll Initiative: Automatically roll initiative for the Monster/NPC',
			'next': 'Set Next: Monster/NPC takes the next available turn',
			'last': 'Last: Monster/NPC gets added to the end of the combat tracker',
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Combat Menubar
	// --------------------------------------
	registerHeader('CombatMenubar', 'headingH3CombatMenubar-Label', 'headingH3CombatMenubar-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// -- Show Combat Menubar Bar --
	game.settings.register(MODULE.ID, 'menubarCombatShow', {
		name: MODULE.ID + '.menubarCombatShow-Label',
		hint: MODULE.ID + '.menubarCombatShow-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Show Active Effects on Combatant Hover Cards --
	game.settings.register(MODULE.ID, 'menubarCombatShowEffects', {
		name: MODULE.ID + '.menubarCombatShowEffects-Label',
		hint: MODULE.ID + '.menubarCombatShowEffects-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Combat Menubar Size --
	game.settings.register(MODULE.ID, 'menubarCombatSize', {
		name: MODULE.ID + '.menubarCombatSize-Label',
		hint: MODULE.ID + '.menubarCombatSize-Hint',
		scope: "user",
		config: true,
		type: Number,
		default: 60,
		range: {
			min: 30,
			max: 120,
			step: 2,
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Combat Menubar Portrait Shape --
	// -- Portrait and its health ring together; they are one figure and always agree.
	// -- The disposition colour is the button behind them and is unaffected by this.
	game.settings.register(MODULE.ID, 'menubarCombatPortraitShape', {
		name: MODULE.ID + '.menubarCombatPortraitShape-Label',
		hint: MODULE.ID + '.menubarCombatPortraitShape-Hint',
		scope: 'user',
		config: true,
		type: String,
		choices: {
			square: 'Square',
			round: 'Round'
		},
		default: 'square',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Hide HEalth Bars for Enemy Combatants --
	game.settings.register(MODULE.ID, 'menubarCombatHideHealthBars', {
		name: MODULE.ID + '.menubarCombatHideHealthBars-Label',
		hint: MODULE.ID + '.menubarCombatHideHealthBars-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Hide Dead Combatants in Combat Menubar --
	game.settings.register(MODULE.ID, 'menubarCombatHideDead', {
		name: MODULE.ID + '.menubarCombatHideDead-Label',
		hint: MODULE.ID + '.menubarCombatHideDead-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H2: Combat Statistics
	// --------------------------------------
	registerHeader('Statistics', 'headingH2Statistics-Label', 'headingH2Statistics-Hint', 'H2', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');


	// --------------------------------------
	// -- H3: Combat Tracker Behaviors
	// --------------------------------------
	registerHeader('StatisticsGeneral', 'headingH3StatisticsGeneral-Label', 'headingH3StatisticsGeneral-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Track Player Statistics --
	game.settings.register(MODULE.ID, 'trackPlayerStats', {
		name: MODULE.ID + '.trackPlayerStats-Label',
		hint: MODULE.ID + '.trackPlayerStats-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Track Combat Statistics --
	game.settings.register(MODULE.ID, 'trackCombatStats', {
		name: MODULE.ID + '.trackCombatStats-Label',
		hint: MODULE.ID + '.trackCombatStats-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Combat History (Internal Storage) --
	game.settings.register(MODULE.ID, 'combatHistory', {
		name: 'Combat History',
		hint: 'Internal storage for combat summaries. Every combat is kept — not pruned — so lifetime stats stay verifiable. Grows without bound; see StatsAPI.clearHistory() / removeCombat().',
		scope: 'world',
		config: false,  // Hidden setting - internal use only
		type: Object,
		default: []
	});

	// -- Party Stats Aggregate (Internal Storage) --
	// Published by the active GM's client, whose `game.actors` is guaranteed
	// complete; read by every other client instead of each reducing the party
	// from its own (possibly permission-restricted) view. See the header of
	// scripts/stats-party.js for why a per-client reduction cannot be trusted.
	game.settings.register(MODULE.ID, 'partyStatsAggregate', {
		name: 'Party Stats Aggregate',
		hint: 'Internal storage: the GM-published party aggregate other clients read instead of computing their own. See PartyStats.',
		scope: 'world',
		config: false,  // Hidden setting - internal use only
		type: Object,
		// `null`, not `{}`, made registration itself throw here: a bare `type:
		// Object` infers Foundry's ObjectField, which rejects a null default
		// unless the field is explicitly marked nullable -- not something a plain
		// `game.settings.register` call can express. `combatHistory` above only
		// works because its default ([]) is a real object, not null. This threw
		// "... is not a registered game setting" for every reader, discovered
		// live 2026-09. PartyStats.getAggregate() checks the shape (`totalCombats`
		// is a number), not mere truthiness, so this empty default is
		// distinguishable from a real published aggregate.
		default: {}
	});

	// --------------------------------------
	// -- H3: Statistics Tracking
	// --------------------------------------
	registerHeader('StatisticsSharing', 'headingH3StatisticsSharing-Label', 'headingH3StatisticsSharing-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Share Combat Statistics --
	game.settings.register(MODULE.ID, 'shareCombatStats', {
		name: MODULE.ID + '.shareCombatStats-Label',
		hint: MODULE.ID + '.shareCombatStats-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// --------------------------------------
	// -- H3: Round Summary Sharing
	// --------------------------------------
	registerHeader('RoundSummarySharing', 'headingH3RoundSummarySharing-Label', 'headingH3RoundSummarySharing-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');


	// -- Show Round Summary --
	game.settings.register(MODULE.ID, 'showRoundSummary', {
		name: MODULE.ID + '.showRoundSummary-Label',
		hint: MODULE.ID + '.showRoundSummary-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Round MVP --
	game.settings.register(MODULE.ID, 'showRoundMVP', {
		name: MODULE.ID + '.showRoundMVP-Label',
		hint: MODULE.ID + '.showRoundMVP-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Notable Moments --
	game.settings.register(MODULE.ID, 'showNotableMoments', {
		name: MODULE.ID + '.showNotableMoments-Label',
		hint: MODULE.ID + '.showNotableMoments-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Party Breakdown --
	game.settings.register(MODULE.ID, 'showPartyBreakdown', {
		name: MODULE.ID + '.showPartyBreakdown-Label',
		hint: MODULE.ID + '.showPartyBreakdown-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// --------------------------------------
	// -- H3: Combat Summary Sharing
	// --------------------------------------
	registerHeader('CombatSummarySharing', 'headingH3CombatSummarySharing-Label', 'headingH3CombatSummarySharing-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');


	// -- Show Round Summary --
	game.settings.register(MODULE.ID, 'showCombatSummary', {
		name: MODULE.ID + '.showCombatSummary-Label',
		hint: MODULE.ID + '.showCombatSummary-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Round MVP --
	game.settings.register(MODULE.ID, 'showCombatMVP', {
		name: MODULE.ID + '.showCombatMVP-Label',
		hint: MODULE.ID + '.showCombatMVP-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Notable Moments --
	game.settings.register(MODULE.ID, 'showCombatNotableMoments', {
		name: MODULE.ID + '.showCombatNotableMoments-Label',
		hint: MODULE.ID + '.showCombatNotableMoments-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	}); 

	// -- Show Party Breakdown --
	game.settings.register(MODULE.ID, 'showCombatPartyBreakdown', {
		name: MODULE.ID + '.showCombatPartyBreakdown-Label',
		hint: MODULE.ID + '.showCombatPartyBreakdown-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// --------------------------------------
	// -- H3: MVP Tuning
	// --------------------------------------
	registerHeader('MVPTuning', 'headingH3MVPTuning-Label', 'headingH3MVPTuning-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');
	
	// -- Normalize MVP Scoring (By Party Max) --
	game.settings.register(MODULE.ID, 'mvpNormalizeByPartyMax', {
		name: MODULE.ID + '.mvpNormalizeByPartyMax-Label',
		hint: MODULE.ID + '.mvpNormalizeByPartyMax-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Healing (per 10) --
	game.settings.register(MODULE.ID, 'mvpHealingPer10Weight', {
		name: MODULE.ID + '.mvpHealingPer10Weight-Label',
		hint: MODULE.ID + '.mvpHealingPer10Weight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 2.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Damage (per 10) --
	game.settings.register(MODULE.ID, 'mvpDamagePer10Weight', {
		name: MODULE.ID + '.mvpDamagePer10Weight-Label',
		hint: MODULE.ID + '.mvpDamagePer10Weight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 1.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Hits --
	game.settings.register(MODULE.ID, 'mvpHitWeight', {
		name: MODULE.ID + '.mvpHitWeight-Label',
		hint: MODULE.ID + '.mvpHitWeight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 2.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Misses --
	game.settings.register(MODULE.ID, 'mvpMissWeight', {
		name: MODULE.ID + '.mvpMissWeight-Label',
		hint: MODULE.ID + '.mvpMissWeight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: -2.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Crits --
	game.settings.register(MODULE.ID, 'mvpCritWeight', {
		name: MODULE.ID + '.mvpCritWeight-Label',
		hint: MODULE.ID + '.mvpCritWeight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 1.2,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Fumbles --
	game.settings.register(MODULE.ID, 'mvpFumbleWeight', {
		name: MODULE.ID + '.mvpFumbleWeight-Label',
		hint: MODULE.ID + '.mvpFumbleWeight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: -3.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- MVP Weight: Kills --
	game.settings.register(MODULE.ID, 'mvpKillWeight', {
		name: MODULE.ID + '.mvpKillWeight-Label',
		hint: MODULE.ID + '.mvpKillWeight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.0,
		range: { min: -3, max: 3, step: 0.1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H2: Token Enhancements
	// --------------------------------------
	registerHeader('TokenEnhancements', 'headingH2TokenEnhancements-Label', 'headingH2TokenEnhancements-Hint', 'H2', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// --------------------------------------
	// -- H3: GeneralIndicatorSettings	
	// --------------------------------------
	registerHeader('GeneralIndicatorSettings', 'headingH3GeneralIndicatorSettings-Label', 'headingH3GeneralIndicatorSettings-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Turn Indicator Enabled --
	game.settings.register(MODULE.ID, 'generalIndicatorsEnabled', {
		name: MODULE.ID + '.generalIndicatorsEnabled-Label',
		hint: MODULE.ID + '.generalIndicatorsEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Thickness --
	game.settings.register(MODULE.ID, 'generalIndicatorsThickness', {
		name: MODULE.ID + '.generalIndicatorsThickness-Label',
		hint: MODULE.ID + '.generalIndicatorsThickness-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 10,
		range: {
			min: 5,
			max: 30,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Offset --
	game.settings.register(MODULE.ID, 'generalIndicatorsOffset', {
		name: MODULE.ID + '.generalIndicatorsOffset-Label',
		hint: MODULE.ID + '.generalIndicatorsOffset-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 8,
		range: {
			min: 0,
			max: 50,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Min Opacity --
	game.settings.register(MODULE.ID, 'generalIndicatorsOpacityMin', {
		name: MODULE.ID + '.generalIndicatorsOpacityMin-Label',
		hint: MODULE.ID + '.generalIndicatorsOpacityMin-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.3,
		range: {
			min: 0,
			max: 1,
			step: 0.05
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Max Opacity --
	game.settings.register(MODULE.ID, 'generalIndicatorsOpacityMax', {
		name: MODULE.ID + '.generalIndicatorsOpacityMax-Label',
		hint: MODULE.ID + '.generalIndicatorsOpacityMax-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.8,
		range: {
			min: 0,
			max: 1,
			step: 0.05
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Inner Fill Opacity --
	game.settings.register(MODULE.ID, 'generalIndicatorsOpacityInner', {
		name: MODULE.ID + '.generalIndicatorsOpacityInner-Label',
		hint: MODULE.ID + '.generalIndicatorsOpacityInner-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.3,
		range: {
			min: 0,
			max: 1,
			step: 0.05
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Turn Indicators
	// --------------------------------------
	registerHeader('TurnIndicators', 'headingH3TurnIndicators-Label', 'headingH3TurnIndicators-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Turn Indicator Style --
	game.settings.register(MODULE.ID, 'turnIndicatorCurrentStyle', {
		name: MODULE.ID + '.turnIndicatorCurrentStyle-Label',
		hint: MODULE.ID + '.turnIndicatorCurrentStyle-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			solid: "Solid Circle",
			dashed: "Dashed Circle",
			spikes: "Circle with Spikes",
			spikesIn: "Circle with Inward Spikes",
			roundedSquare: "Rounded Square"
		},
		default: 'solid',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Animation --
	game.settings.register(MODULE.ID, 'turnIndicatorCurrentAnimation', {
		name: MODULE.ID + '.turnIndicatorCurrentAnimation-Label',
		hint: MODULE.ID + '.turnIndicatorCurrentAnimation-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			pulse: "Pulse (Opacity)",
			rotate: "Rotate",
			wobble: "Wobble (Scale)",
			fixed: "Fixed (No Animation)"
		},
		default: 'pulse',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Animation Speed --
	game.settings.register(MODULE.ID, 'turnIndicatorCurrentAnimationSpeed', {
		name: MODULE.ID + '.turnIndicatorCurrentAnimationSpeed-Label',
		hint: MODULE.ID + '.turnIndicatorCurrentAnimationSpeed-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 5,
		range: {
			min: 1,
			max: 10,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Border Color --
	game.settings.register(MODULE.ID, 'turnIndicatorCurrentBorderColor', {
		name: MODULE.ID + '.turnIndicatorCurrentBorderColor-Label',
		hint: MODULE.ID + '.turnIndicatorCurrentBorderColor-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '#03c602',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Turn Indicator Inner Fill Color --
	game.settings.register(MODULE.ID, 'turnIndicatorCurrentBackgroundColor', {
		name: MODULE.ID + '.turnIndicatorCurrentBackgroundColor-Label',
		hint: MODULE.ID + '.turnIndicatorCurrentBackgroundColor-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '#03c602',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Target Indicators
	// --------------------------------------
	registerHeader('TargetedIndicator', 'headingH3TargetedIndicator-Label', 'headingH3TargetedIndicator-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Targeted Indicator Enabled --
	game.settings.register(MODULE.ID, 'targetedIndicatorEnabled', {
		name: MODULE.ID + '.targetedIndicatorEnabled-Label',
		hint: MODULE.ID + '.targetedIndicatorEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Portraits Enabled --
	game.settings.register(MODULE.ID, 'targetedPortraitsEnabled', {
		name: MODULE.ID + '.targetedPortraitsEnabled-Label',
		hint: MODULE.ID + '.targetedPortraitsEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Portraits Shape --
	game.settings.register(MODULE.ID, 'targetedPortraitsShape', {
		name: MODULE.ID + '.targetedPortraitsShape-Label',
		hint: MODULE.ID + '.targetedPortraitsShape-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			circle: 'Circle',
			roundedSquare: 'Rounded Square'
		},
		default: 'circle',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Portraits Size --
	game.settings.register(MODULE.ID, 'targetedPortraitsSize', {
		name: MODULE.ID + '.targetedPortraitsSize-Label',
		hint: MODULE.ID + '.targetedPortraitsSize-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 5,
		range: {
			min: 1,
			max: 10,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Portraits Portrait Type --
	game.settings.register(MODULE.ID, 'targetedPortraitsPortraitType', {
		name: MODULE.ID + '.targetedPortraitsPortraitType-Label',
		hint: MODULE.ID + '.targetedPortraitsPortraitType-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			portrait: 'Character Portrait',
			character: 'Character Token',
			player: 'Player Avatar'
		},
		default: 'portrait',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Hide Foundry Default Target Indicators
	game.settings.register(MODULE.ID, 'hideDefaultTargetIndicators', {
		name: 'Hide Default Target Indicators',
		hint: 'Hide Foundry\'s default target indicators (reticles, brackets, pips) to use only custom indicators.',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false
	});

	// -- Targeted Indicator Style --
	game.settings.register(MODULE.ID, 'targetedIndicatorStyle', {
		name: MODULE.ID + '.targetedIndicatorStyle-Label',
		hint: MODULE.ID + '.targetedIndicatorStyle-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			solid: "Solid Circle",
			dashed: "Dashed Circle",
			spikes: "Circle with Spikes",
			spikesIn: "Circle with Inward Spikes",
			roundedSquare: "Rounded Square"
		},
		default: 'solid',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Indicator Animation --
	game.settings.register(MODULE.ID, 'targetedIndicatorAnimation', {
		name: MODULE.ID + '.targetedIndicatorAnimation-Label',
		hint: MODULE.ID + '.targetedIndicatorAnimation-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			pulse: "Pulse (Opacity)",
			rotate: "Rotate",
			wobble: "Wobble (Scale)",
			fixed: "Fixed (No Animation)"
		},
		default: 'pulse',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Targeted Indicator Animation Speed --
	game.settings.register(MODULE.ID, 'targetedIndicatorAnimationSpeed', {
		name: MODULE.ID + '.targetedIndicatorAnimationSpeed-Label',
		hint: MODULE.ID + '.targetedIndicatorAnimationSpeed-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 5,
		range: {
			min: 1,
			max: 10,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Targeted ring border width (does not use General Indicators thickness)
	game.settings.register(MODULE.ID, 'targetedIndicatorBorderThickness', {
		name: MODULE.ID + '.targetedIndicatorBorderThickness-Label',
		hint: MODULE.ID + '.targetedIndicatorBorderThickness-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 3,
		range: {
			min: 1,
			max: 10,
			step: 1
		},
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Use each player's User Configuration color for target ring borders (Foundry synced targets)
	game.settings.register(MODULE.ID, 'targetedIndicatorUsePlayerColor', {
		name: MODULE.ID + '.targetedIndicatorUsePlayerColor-Label',
		hint: MODULE.ID + '.targetedIndicatorUsePlayerColor-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// COLOUR SETTINGS ARE `String`, AND THE PICKER IS INJECTED. Do not "fix" this by
	// registering `foundry.data.fields.ColorField` as the `type`: it renders a native picker,
	// which is why it keeps being proposed, but it can stall or error during world load --
	// `registerSettings` runs early in `ready`, outside any try/catch. `ColorField` validates
	// on read (`_validateType` throws for anything `isColorString` rejects), so ONE world that
	// already holds an empty or legacy value in one of these keys fails to load, and it fails
	// before anything that could report it. Tried and reverted twice now: a78c5a0a, and again
	// 2026-08-29.
	//
	// `scripts/ui-settings-controls.js` adds a colour swatch beside each of these instead,
	// discovering them by their hex default. Injection cannot break world load; a bad value
	// just means no swatch. Reads go through `coerceColorToHex` in `utility-color.js`.

	// -- Default targeted colors (hex string; Foundry may still render a color control in module settings UI) --
	game.settings.register(MODULE.ID, 'targetedIndicatorBorderColor', {
		name: MODULE.ID + '.targetedIndicatorBorderColor-Label',
		hint: MODULE.ID + '.targetedIndicatorBorderColor-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '#a51214',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'targetedIndicatorBackgroundColor', {
		name: MODULE.ID + '.targetedIndicatorBackgroundColor-Label',
		hint: MODULE.ID + '.targetedIndicatorBackgroundColor-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '#a51214',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Health Indicators
	// --------------------------------------
	registerHeader('HealthIndicators', 'headingH3HealthIndicators-Label', 'headingH3HealthIndicators-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Token Blood Enabled --
	game.settings.register(MODULE.ID, 'tokenBloodEnabled', {
		name: MODULE.ID + '.tokenBloodEnabled-Label',
		hint: MODULE.ID + '.tokenBloodEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Hit Bursts --
	game.settings.register(MODULE.ID, 'tokenBloodHitEnabled', {
		name: MODULE.ID + '.tokenBloodHitEnabled-Label',
		hint: MODULE.ID + '.tokenBloodHitEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Hit Trigger --
	game.settings.register(MODULE.ID, 'tokenBloodHitTrigger', {
		name: MODULE.ID + '.tokenBloodHitTrigger-Label',
		hint: MODULE.ID + '.tokenBloodHitTrigger-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			damage: 'When Damage Is Applied',
			attack: 'On a Successful Attack Roll'
		},
		default: 'damage',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Hit Sound --
	game.settings.register(MODULE.ID, 'tokenBloodHitSound', {
		name: MODULE.ID + '.tokenBloodHitSound-Label',
		hint: MODULE.ID + '.tokenBloodHitSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: BLACKSMITH.arrSoundChoices,
		default: 'sound-none',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Cleanup --
	game.settings.register(MODULE.ID, 'tokenBloodCleanupSeconds', {
		name: MODULE.ID + '.tokenBloodCleanupSeconds-Label',
		hint: MODULE.ID + '.tokenBloodCleanupSeconds-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0,
		range: { min: 0, max: 300, step: 5 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Mop The Dead --
	// -- A SECOND cleanup timer, for tokens at the `dead` tier only. Blood Cleanup
	// -- defaults to never, which is right for a fight in progress and wrong for the
	// -- bodies left behind it; this is what lets a table keep live blood permanently
	// -- and still clear corpses. 0 means never, same as Blood Cleanup.
	game.settings.register(MODULE.ID, 'tokenBloodMopDeadSeconds', {
		name: MODULE.ID + '.tokenBloodMopDeadSeconds-Label',
		hint: MODULE.ID + '.tokenBloodMopDeadSeconds-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 30,
		range: { min: 0, max: 60, step: 5 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Token Blood Clear Request (hidden relay: GM "Remove All Blood" writes a nonce here;
	// -- every client's settingChange watcher clears its local splatter) --
	game.settings.register(MODULE.ID, 'tokenBloodClearRequest', {
		scope: 'world',
		config: false,
		type: Number,
		default: 0
	});

	// -- Token Blood Restore Request (hidden relay: GM "Restore All Blood" writes a nonce here;
	// -- every client lifts suppression and redraws blood from current HP) --
	game.settings.register(MODULE.ID, 'tokenBloodRestoreRequest', {
		scope: 'world',
		config: false,
		type: Number,
		default: 0
	});

	// -- Token Blood Visibility --
	game.settings.register(MODULE.ID, 'tokenBloodVisibility', {
		name: MODULE.ID + '.tokenBloodVisibility-Label',
		hint: MODULE.ID + '.tokenBloodVisibility-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			everyone: 'Everyone',
			gmOnly: 'GM Only'
		},
		default: 'everyone',
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- HEALTH SEVERITY THRESHOLDS --
	// The percentages that divide healthy from injured, bloodied, and critical. One
	// definition, read by everything that colours by health: the blood indicators above,
	// the combat bar portrait rings, and the health window. See scripts/utility-health.js.
	// Defaults are the values those tiers were previously hardcoded to.
	game.settings.register(MODULE.ID, 'healthThresholdInjured', {
		name: MODULE.ID + '.healthThresholdInjured-Label',
		hint: MODULE.ID + '.healthThresholdInjured-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 75,
		range: { min: 0, max: 100, step: 1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'healthThresholdBloodied', {
		name: MODULE.ID + '.healthThresholdBloodied-Label',
		hint: MODULE.ID + '.healthThresholdBloodied-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 50,
		range: { min: 0, max: 100, step: 1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'healthThresholdCritical', {
		name: MODULE.ID + '.healthThresholdCritical-Label',
		hint: MODULE.ID + '.healthThresholdCritical-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 25,
		range: { min: 0, max: 100, step: 1 },
		requiresReload: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H2: Timers
	// --------------------------------------
	registerHeader('Timers', 'headingH2Timers-Label', 'headingH2Timers-Hint', 'H2', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// --------------------------------------
	// -- H3: Session Timer Settings	
	// --------------------------------------
	registerHeader('GlobalTimerSettings', 'headingH3GlobalTimerSettings-Label', 'headingH3GlobalTimerSettings-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'user');

	// -- Timer Visibility --
	game.settings.register(MODULE.ID, 'combatTimerGMOnly', {
		name: MODULE.ID + '.combatTimerGMOnly-Label',
		hint: MODULE.ID + '.combatTimerGMOnly-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// (Pause/resume message checkboxes live in the NOTIFICATIONS section above,
	// split per timer: timerChatPlanningPause / timerChatTurnPause)

	// -- Timer Show Notifications --
	game.settings.register(MODULE.ID, 'timerShowNotifications', {
		name: MODULE.ID + '.timerShowNotifications-Label',
		hint: MODULE.ID + '.timerShowNotifications-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	});

	// -- Notification Override List --
	game.settings.register(MODULE.ID, 'timerNotificationOverride', {
		name: MODULE.ID + '.timerNotificationOverride-Label',
		hint: MODULE.ID + '.timerNotificationOverride-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Timer Pause/Resume Sound --
	game.settings.register(MODULE.ID, 'timerPauseResumeSound', {
		name: MODULE.ID + '.timerPauseResumeSound-Label',
		hint: MODULE.ID + '.timerPauseResumeSound-Hint',
		scope: "world",
		config: true,
		type: String,
		choices: BLACKSMITH.arrSoundChoices,
		default: "none",
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Timer Sound Volume --
	game.settings.register(MODULE.ID, 'timerSoundVolume', {
		name: MODULE.ID + '.timerSoundVolume-Label',
		hint: MODULE.ID + '.timerSoundVolume-Hint',
		scope: "user",
		config: true,
		type: Number,
		default: 0.5,
		range: {
			min: 0,
			max: 1,
			step: 0.1
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// --------------------------------------
	// -- H3: Session Timer Settings	
	// --------------------------------------
	registerHeader('SessionTimers', 'headingH3SessionTimers-Label', 'headingH3SessionTimers-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');


	// Session Start Time - HIDDEN SETTINGS
	game.settings.register(MODULE.ID, 'sessionStartTime', {
		scope: 'world',
		config: false,
		type: Number,
		default: 0,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});
	
	// Session End Time - HIDDEN SETTINGS
	game.settings.register(MODULE.ID, 'sessionEndTime', {
		scope: 'world',
		config: false,
		type: Number,
		default: 0,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Session Timer Date - HIDDEN SETTINGS
	game.settings.register(MODULE.ID, 'sessionTimerDate', {
		scope: 'world',
		config: false,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Session Timer Last Used - HIDDEN SETTINGS
	game.settings.register(MODULE.ID, 'sessionTimerLastUsed', {
		scope: 'world',
		config: false,
		type: Object,
		default: { mode: '', minutes: 0, endTime: '' },
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'sessionTimerDefaultMode', {
		name: MODULE.ID + '.sessionTimerDefaultMode-Label',
		hint: MODULE.ID + '.sessionTimerDefaultMode-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: SESSION_TIMER_DEFAULT_MODES.DURATION,
		choices: getSessionTimerDefaultModeChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'sessionTimerDefault', {
		name: MODULE.ID + '.sessionTimerDefault-Label',
		hint: MODULE.ID + '.sessionTimerDefault-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 60,
		range: {
			min: 15,
			max: 600,
			step: 1
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'sessionTimerSpecificTime', {
		name: MODULE.ID + '.sessionTimerSpecificTime-Label',
		hint: MODULE.ID + '.sessionTimerSpecificTime-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '20:00',
		choices: getSessionEndTimeChoicesObject,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Menubar Settings
	game.settings.register(MODULE.ID, 'sessionTimerWarningThreshold', {
		name: MODULE.ID + '.sessionTimerWarningThreshold-Label',
		hint: MODULE.ID + '.sessionTimerWarningThreshold-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 15,
		range: {
			min: 1,
			max: 60,
			step: 1
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Session Timer Warning Sound --
	game.settings.register(MODULE.ID, 'sessionTimerWarningSound', {
		name: MODULE.ID + '.sessionTimerWarningSound-Label',
		hint: MODULE.ID + '.sessionTimerWarningSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Session Timer Warning Message --
	game.settings.register(MODULE.ID, 'sessionTimerWarningMessage', {
		name: MODULE.ID + '.sessionTimerWarningMessage-Label',
		hint: MODULE.ID + '.sessionTimerWarningMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Time is running out in the session. We have about {time} remaining in our session.',
		group: WORKFLOW_GROUPS.RUN_THE_GAME	
	});

	// -- Session Timer Expired Sound --
	game.settings.register(MODULE.ID, 'sessionTimerExpiredSound', {
		name: MODULE.ID + '.sessionTimerExpiredSound-Label',
		hint: MODULE.ID + '.sessionTimerExpiredSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Session Timer Expired Message --
	game.settings.register(MODULE.ID, 'sessionTimerExpiredMessage', {
		name: MODULE.ID + '.sessionTimerExpiredMessage-Label',
		hint: MODULE.ID + '.sessionTimerExpiredMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Time has run out in this session. Bummer. We can pick up here next time.',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// --------------------------------------
	// -- H3: World Clock Settings
	// --------------------------------------
	// 'world' scope: everything beneath is GM-only. Players see the clock in the
	// menubar but cannot move it, so a player has nothing to configure here.
	registerHeader('WorldClock', 'headingH3WorldClock-Label', 'headingH3WorldClock-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Time Mode --
	// Which speed the clock runs at. World scope, because every client must agree
	// about what time it is; only the active GM actually ticks. The mode is normally
	// changed from the clock's context menu rather than here — this registration is
	// what makes it persist and what broadcasts the change.
	game.settings.register(MODULE.ID, 'worldClockTimeMode', {
		name: MODULE.ID + '.worldClockTimeMode-Label',
		hint: MODULE.ID + '.worldClockTimeMode-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			combat: 'Combat — core advances time by the round',
			paused: 'Paused — nothing moves the clock',
			slow: 'Slow — decelerated',
			real: 'Real-time — one second per second',
			medium: 'Medium — quickened',
			fast: 'Fast — accelerated',
			veryfast: 'Very Fast — greatly accelerated'
		},
		default: 'paused',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// What double-clicking the clock returns to when it un-pauses. Not `config`: it
	// is a memory of the GM's last mode, not a preference anyone sets. A world
	// setting rather than a static so it survives the reload that would otherwise
	// make un-pausing land somewhere the GM did not leave from.
	game.settings.register(MODULE.ID, 'worldClockPreviousTimeMode', {
		name: 'Blacksmith Previous Time Mode',
		hint: 'Internal: the mode to restore when the clock is un-paused',
		scope: 'world',
		config: false,
		type: String,
		default: 'real'
	});

	// -- Slow / Fast speeds --
	// World seconds per real second. A DROPDOWN rather than a slider, and every
	// option says what it does at the table rather than only what it multiplies.
	// A slider could not: it shows a bare number with no unit, and "60" does not
	// tell a GM whether that is an hour a minute or a minute an hour. That question
	// was asked out loud, which is the evidence this needed changing.
	//
	// Stored as String so the option keys survive round-tripping; every reader goes
	// through Number(), which is why `TimeModes.rateFor` already coerces.
	game.settings.register(MODULE.ID, 'worldClockSlowMultiplier', {
		name: MODULE.ID + '.worldClockSlowMultiplier-Label',
		hint: MODULE.ID + '.worldClockSlowMultiplier-Hint',
		scope: 'world',
		config: true,
		type: String,
		// One framing for the whole ladder -- an hour of play -- because a list that
		// switched units partway ("ten minutes of play is one minute" next to "an hour
		// of play is fifteen") makes the reader do the conversion the labels exist to
		// spare them.
		choices: {
			'0.05': '0.05x - an hour of play is three in-world minutes',
			'0.1': '0.1x - an hour of play is six in-world minutes',
			'0.2': '0.2x - an hour of play is twelve in-world minutes',
			'0.25': '0.25x - an hour of play is fifteen in-world minutes',
			'0.4': '0.4x - an hour of play is twenty-four in-world minutes',
			'0.5': '0.5x - an hour of play is thirty in-world minutes',
			'0.75': '0.75x - an hour of play is forty-five in-world minutes',
			'0.9': '0.9x - an hour of play is fifty-four in-world minutes'
		},
		default: '0.25',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Medium, Fast and Very Fast share one ladder, so a GM can set any of them to any
	// rung. Only the defaults differ.
	const quickSpeedChoices = {
		'2': '2x - a minute of play is two in-world minutes',
		'5': '5x - a minute of play is five in-world minutes',
		'10': '10x - a minute of play is ten in-world minutes',
		'15': '15x - a minute of play is fifteen in-world minutes',
		'30': '30x - a minute of play is thirty in-world minutes',
		'60': '60x - a minute of play is one in-world hour',
		'120': '120x - a minute of play is two in-world hours',
		'240': '240x - a minute of play is four in-world hours',
		'360': '360x - a minute of play is six in-world hours',
		'720': '720x - a minute of play is twelve in-world hours'
	};

	for (const [key, fallback] of [
		['worldClockMediumMultiplier', '30'],
		['worldClockFastMultiplier', '60'],
		['worldClockVeryFastMultiplier', '240']
	]) {
		game.settings.register(MODULE.ID, key, {
			name: MODULE.ID + '.' + key + '-Label',
			hint: MODULE.ID + '.' + key + '-Hint',
			scope: 'world',
			config: true,
			type: String,
			choices: quickSpeedChoices,
			default: fallback,
			group: WORKFLOW_GROUPS.RUN_THE_GAME
		});
	}

	// -- Minimum update interval --
	// The driver writes one world MINUTE per update, so the clock ticks over minute
	// by minute rather than leaping. This is the floor that stops that costing too
	// much: `game.time.advance` writes a world setting and wakes every connected
	// client, and at 60x a world minute arrives every real second. Only Fast reaches
	// this floor; Real-time writes once a minute and Slow once every four.
	game.settings.register(MODULE.ID, 'worldClockMinUpdateSeconds', {
		name: MODULE.ID + '.worldClockMinUpdateSeconds-Label',
		hint: MODULE.ID + '.worldClockMinUpdateSeconds-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.5,
		range: {
			min: 0.25,
			max: 10,
			step: 0.25
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Small Step --
	// Minutes, applied with the CALENDAR's secondsPerMinute rather than 60 — see
	// WorldClockManager.step().
	game.settings.register(MODULE.ID, 'worldClockStepSmall', {
		name: MODULE.ID + '.worldClockStepSmall-Label',
		hint: MODULE.ID + '.worldClockStepSmall-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 10,
		range: {
			min: 1,
			max: 120,
			step: 1
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Large Step --
	game.settings.register(MODULE.ID, 'worldClockStepLarge', {
		name: MODULE.ID + '.worldClockStepLarge-Label',
		hint: MODULE.ID + '.worldClockStepLarge-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 60,
		range: {
			min: 5,
			max: 720,
			step: 5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Sunrise / Sunset --
	// In HOURS, converted to a fraction of the day with the calendar's own
	// hoursPerDay — so hour 5 of a 20-hour day is the same quarter-past-dawn as hour
	// 6 of a 24-hour one. These drive BOTH the sky panel and the darkness curve; the
	// painted dawn and the real one must not be able to drift apart.
	game.settings.register(MODULE.ID, 'worldClockSunrise', {
		name: MODULE.ID + '.worldClockSunrise-Label',
		hint: MODULE.ID + '.worldClockSunrise-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 6,
		range: {
			min: 0,
			max: 23.5,
			step: 0.5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'worldClockSunset', {
		name: MODULE.ID + '.worldClockSunset-Label',
		hint: MODULE.ID + '.worldClockSunset-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 18,
		range: {
			min: 0,
			max: 23.5,
			step: 0.5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Twilight length --
	// How long the ramp between day and night takes, centred on the horizon. At the
	// 10-minute default step this gives six visible increments; at half an hour it is
	// three and reads as a jump.
	game.settings.register(MODULE.ID, 'worldClockTwilightMinutes', {
		name: MODULE.ID + '.worldClockTwilightMinutes-Label',
		hint: MODULE.ID + '.worldClockTwilightMinutes-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 60,
		range: {
			min: 0,
			max: 240,
			step: 10
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Darkness at night / by day --
	// Foundry's darkness scale: 0 is full daylight, 1 is pitch black. 1 makes torches
	// the only light source, so an outdoor night scene with none shows the players
	// nothing — 0.85 keeps moonlight.
	game.settings.register(MODULE.ID, 'worldClockDarknessNight', {
		name: MODULE.ID + '.worldClockDarknessNight-Label',
		hint: MODULE.ID + '.worldClockDarknessNight-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.85,
		range: {
			min: 0,
			max: 1,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Ask about undecided scenes --
	// The opt-in is per scene and cannot be defaulted: driving every scene blacks out
	// every cellar, driving none leaves the feature off for everyone. So a scene nobody
	// has answered for is a QUESTION, not a "no", and this is the GM's switch for whether
	// it gets asked. 'world': the answer is stored on the scene, so every GM shares it.
	game.settings.register(MODULE.ID, 'worldClockDarknessAskPerScene', {
		name: MODULE.ID + '.worldClockDarknessAskPerScene-Label',
		hint: MODULE.ID + '.worldClockDarknessAskPerScene-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'worldClockDarknessDay', {
		name: MODULE.ID + '.worldClockDarknessDay-Label',
		hint: MODULE.ID + '.worldClockDarknessDay-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0,
		range: {
			min: 0,
			max: 1,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Rest and Recovery
	// --------------------------------------
	// 'world': everything here is GM-facing. Blacksmith does NOT implement resting --
	// the game system does. These are the two things it has no opinion on: how long a
	// rest takes in world time, and whether the party eats.
	registerHeader('Rest', 'headingH3Rest-Label', 'headingH3Rest-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');

	// -- Rests move the clock --
	// dnd5e can do this itself (`advanceTime` in its rest config) but defaults it
	// off, so it is a decision the GM re-makes at every rest dialog. This makes it a
	// table decision made once. If the system's own option is enabled as well,
	// Blacksmith stands down rather than advancing twice.
	game.settings.register(MODULE.ID, 'restAdvancesTime', {
		name: MODULE.ID + '.restAdvancesTime-Label',
		hint: MODULE.ID + '.restAdvancesTime-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- The rest card --
	// Two settings rather than one, because they fail in opposite directions. Turning
	// ours off leaves the system's, which is what a table that dislikes our card
	// wants. Turning the system's off without ours would leave a rest reporting
	// nothing at all, so that one is gated on ours being on.
	game.settings.register(MODULE.ID, 'restPostCard', {
		name: MODULE.ID + '.restPostCard-Label',
		hint: MODULE.ID + '.restPostCard-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'restSkipRequestDialog', {
		name: MODULE.ID + '.restSkipRequestDialog-Label',
		hint: MODULE.ID + '.restSkipRequestDialog-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'restSuppressSystemCard', {
		name: MODULE.ID + '.restSuppressSystemCard-Label',
		hint: MODULE.ID + '.restSuppressSystemCard-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		// ON. Ours now carries everything the system's did -- recovery, hit dice,
		// slots, uses, exhaustion -- and a rest that posts two cards saying the same
		// thing is the problem this feature exists to remove.
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Food and water --
	// Off by default: a table that has never tracked rations should not discover it
	// by having the party go hungry on the first long rest after an update.
	game.settings.register(MODULE.ID, 'restTrackFood', {
		name: MODULE.ID + '.restTrackFood-Label',
		hint: MODULE.ID + '.restTrackFood-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// A comma-separated list rather than one name, because the same thing is called
	// different things across the PHB, the SRD and homebrew, and a GM should not have
	// to rename items to match us. Searched IN ORDER, so the first entry is the
	// preferred one.
	game.settings.register(MODULE.ID, 'restFoodItems', {
		name: MODULE.ID + '.restFoodItems-Label',
		hint: MODULE.ID + '.restFoodItems-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Rations',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'restTrackWater', {
		name: MODULE.ID + '.restTrackWater-Label',
		hint: MODULE.ID + '.restTrackWater-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'restWaterItems', {
		name: MODULE.ID + '.restWaterItems-Label',
		hint: MODULE.ID + '.restWaterItems-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Waterskin, Water (Pint)',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Item names the GM refused in the rest window's Scan Player Inventories, lower-cased,
	// so a later scan does not offer them as new again. Not shown: it is the scan's memory,
	// and the window is where it is changed. See utility-rest-provisions.js.
	game.settings.register(MODULE.ID, 'restProvisionIgnored', {
		name: 'Rest: refused provisions',
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	// Listed provisions a character uses only by choosing them: a rare herb they may rather
	// keep and forage instead. Everything else on the lists is automatic, so an empty list
	// is how the rest always behaved. Set from the window's Provisions tab.
	game.settings.register(MODULE.ID, 'restProvisionAsk', {
		name: 'Rest: provisions that ask first',
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	// What the GM last chose in the rest window, so it opens where they left it.
	//
	// PER USER rather than per device: this is a preference about how someone runs
	// their table, and following them to another machine is the point. `client` scope
	// would put it in one browser's storage.
	//
	// The world settings above stay the DEFAULT -- what this remembers is a departure
	// from them, and a GM who has never opened the window gets the table's own answer.
	game.settings.register(MODULE.ID, 'restWindowOptions', {
		scope: 'user',
		config: false,
		type: Object,
		default: {}
	});

	// WHETHER FORAGING HAPPENS AT ALL, which is a different question from who rolls
	// it. Off means there is no check, no DC and no button: a character short of food
	// simply goes without. It is not "forage and always fail" -- a table that has
	// turned this off has said searching for food is not something that happens here.
	game.settings.register(MODULE.ID, 'restForageEnabled', {
		name: MODULE.ID + '.restForageEnabled-Label',
		hint: MODULE.ID + '.restForageEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// WHETHER GOING WITHOUT COSTS A LEVEL. Independent of foraging, so the four
	// combinations are all reachable: a check that costs a level, a check that is only
	// about whether they ate, no check with a penalty, and no check with none.
	//
	// Off does NOT hide the shortage. The card still shows a cross against what the
	// character could not consume, because what they ate is a fact and the penalty is
	// a rule -- with this off, the GM decides what the cross means.
	game.settings.register(MODULE.ID, 'restExhaustionEnabled', {
		name: MODULE.ID + '.restExhaustionEnabled-Label',
		hint: MODULE.ID + '.restExhaustionEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// Who rolls the foraging check. On: the card carries a Forage button and the
	// player rolls it themselves, with the system's dialog and their own dice. Off:
	// it is rolled for them silently, which is faster and gives them no say in a
	// check that can cost a level of exhaustion.
	game.settings.register(MODULE.ID, 'restForagePlayerRolls', {
		name: MODULE.ID + '.restForagePlayerRolls-Label',
		hint: MODULE.ID + '.restForagePlayerRolls-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	game.settings.register(MODULE.ID, 'restForageDC', {
		name: MODULE.ID + '.restForageDC-Label',
		hint: MODULE.ID + '.restForageDC-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 12,
		range: {
			min: 1,
			max: 30,
			step: 1
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Round Timer Settings
	// --------------------------------------
	registerHeader('RoundTimer', 'headingH3RoundTimer-Label', 'headingH3RoundTimer-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');
	
	// -- Show Round Timer --
	game.settings.register(MODULE.ID, 'showRoundTimer', {
		name: MODULE.ID + '.showRoundTimer-Label',
		hint: MODULE.ID + '.showRoundTimer-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// --------------------------------------
	// -- H3: Planning Timer Settings	
	// --------------------------------------
	registerHeader('PlanningTimer', 'headingH3PlanningTimer-Label', 'headingH3PlanningTimer-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');
	
	// Planning Timer Settings
	game.settings.register(MODULE.ID, 'planningTimerEnabled', {
		name: MODULE.ID + '.planningTimerEnabled-Label',
		hint: MODULE.ID + '.planningTimerEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Auto Start --
	game.settings.register(MODULE.ID, 'planningTimerAutoStart', {
		name: MODULE.ID + '.planningTimerAutoStart-Label',
		hint: MODULE.ID + '.planningTimerAutoStart-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Label --
	game.settings.register(MODULE.ID, 'planningTimerLabel', {
		name: MODULE.ID + '.planningTimerLabel-Label',
		hint: MODULE.ID + '.planningTimerLabel-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Planning',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Duration --
	game.settings.register(MODULE.ID, 'planningTimerDuration', {
		name: MODULE.ID + '.planningTimerDuration-Label',
		hint: MODULE.ID + '.planningTimerDuration-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 120,
		range: {
			min: 5,
			max: 900,
			step: 5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// (Planning start / ending-soon / ended message checkboxes live in the
	// NOTIFICATIONS section above)

	// -- Planning Timer Ending Soon Threshold --
	game.settings.register(MODULE.ID, 'planningTimerEndingSoonThreshold', {
		name: MODULE.ID + '.planningTimerEndingSoonThreshold-Label',
		hint: MODULE.ID + '.planningTimerEndingSoonThreshold-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 20,
		range: {
			min: 1,
			max: 100,
			step: 1
		},	
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Ending Soon Message --
	game.settings.register(MODULE.ID, 'planningTimerEndingSoonMessage', {
		name: MODULE.ID + '.planningTimerEndingSoonMessage-Label',
		hint: MODULE.ID + '.planningTimerEndingSoonMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Planning phase ending soon!',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Ending Soon Sound --
	game.settings.register(MODULE.ID, 'planningTimerEndingSoonSound', {
		name: MODULE.ID + '.planningTimerEndingSoonSound-Label',
		hint: MODULE.ID + '.planningTimerEndingSoonSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Ended --
	game.settings.register(MODULE.ID, 'timerChatPlanningEnded', {
		name: MODULE.ID + '.timerChatPlanningEnded-Label',
		hint: MODULE.ID + '.timerChatPlanningEnded-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Expired Message --
	game.settings.register(MODULE.ID, 'planningTimerExpiredMessage', {
		name: MODULE.ID + '.planningTimerExpiredMessage-Label',
		hint: MODULE.ID + '.planningTimerExpiredMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Planning phase has ended!',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Planning Timer Expired Sound --
	game.settings.register(MODULE.ID, 'planningTimerExpiredSound', {
		name: MODULE.ID + '.planningTimerExpiredSound-Label',
		hint: MODULE.ID + '.planningTimerExpiredSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// --------------------------------------
	// -- H3: Combat Timer Settings	
	// --------------------------------------
	registerHeader('CombatTimer', 'headingH3CombatTimer-Label', 'headingH3CombatTimer-Hint', 'H3', WORKFLOW_GROUPS.RUN_THE_GAME, 'world');
	
	// -- Combat Timer Enabled --
	game.settings.register(MODULE.ID, 'combatTimerEnabled', {
		name: MODULE.ID + '.combatTimerEnabled-Label',
		hint: MODULE.ID + '.combatTimerEnabled-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		requiresReload: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Combat Timer Label --
	game.settings.register(MODULE.ID, 'combatTimerLabel', {
		name: MODULE.ID + '.combatTimerLabel-Label',
		hint: MODULE.ID + '.combatTimerLabel-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'Turn',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Auto Start Timer --
	game.settings.register(MODULE.ID, 'combatTimerAutoStart', {
		name: MODULE.ID + '.combatTimerAutoStart-Label',
		hint: MODULE.ID + '.combatTimerAutoStart-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Activity Starts Timer --
	game.settings.register(MODULE.ID, 'combatTimerActivityStart', {
		name: MODULE.ID + '.combatTimerActivityStart-Label',
		hint: MODULE.ID + '.combatTimerActivityStart-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	game.settings.register(MODULE.ID, 'combatTimerDuration', {
		name: MODULE.ID + '.combatTimerDuration-Label',
		hint: MODULE.ID + '.combatTimerDuration-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 120,
		range: {
			min: 10,
			max: 900,
			step: 5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// (Turn start / critical / ended message checkboxes live in the
	// NOTIFICATIONS section above)

	// Combat Timer Settings
	game.settings.register(MODULE.ID, 'combatTimerStartSound', {
		name: MODULE.ID + '.combatTimerStartSound-Label',
		hint: MODULE.ID + '.combatTimerStartSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// -- End Turn on Timer Expiration --
	game.settings.register(MODULE.ID, 'combatTimerEndTurn', {
		name: MODULE.ID + '.combatTimerEndTurn-Label',
		hint: MODULE.ID + '.combatTimerEndTurn-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});


	// -- Auto End Turn Message --
	game.settings.register(MODULE.ID, 'combatTimerAutoAdvanceMessage', {
		name: MODULE.ID + '.combatTimerAutoAdvanceMessage-Label',
		hint: MODULE.ID + '.combatTimerAutoAdvanceMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '{name}\'s turn was automatically ended.',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});	

	// -- Critical Threshold --
	game.settings.register(MODULE.ID, 'combatTimerCriticalThreshold', {
		name: MODULE.ID + '.combatTimerCriticalThreshold-Label',
		hint: MODULE.ID + '.combatTimerCriticalThreshold-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 20,
		range: {
			min: 5,
			max: 40,
			step: 5
		},
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Critical Message --
	game.settings.register(MODULE.ID, 'combatTimerCriticalMessage', {
		name: MODULE.ID + '.combatTimerCriticalMessage-Label',
		hint: MODULE.ID + '.combatTimerCriticalMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '{name} is running out of time!',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Critical Sound --
	game.settings.register(MODULE.ID, 'combatTimerCriticalSound', {
		name: MODULE.ID + '.combatTimerCriticalSound-Label',
		hint: MODULE.ID + '.combatTimerCriticalSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
	});

	// -- Expired Message --
	game.settings.register(MODULE.ID, 'combatTimerExpiredMessage', {
		name: MODULE.ID + '.combatTimerExpiredMessage-Label',
		hint: MODULE.ID + '.combatTimerExpiredMessage-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: '{name}\'s time has expired!',
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});

	// -- Expired Sound --
	game.settings.register(MODULE.ID, 'combatTimeisUpSound', {
		name: MODULE.ID + '.combatTimerExpiredSound-Label',
		hint: MODULE.ID + '.combatTimerExpiredSound-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'none',
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.RUN_THE_GAME
	});



	// Per-user default pin design per module (Configure Pin "Use as Default"). Client scope so players can save their own.
	game.settings.register(MODULE.ID, 'clientPinDefaultDesigns', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Last-used journal "Pin Page" toolbar choices (placement mode, access, visibility, icon, tags).
	game.settings.register(MODULE.ID, 'clientJournalPinToolbarPrefs', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Configure Pin window size and position (client scope so each player/device remembers their own).
	game.settings.register(MODULE.ID, 'pinConfigWindowBounds', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user pin visibility: global hide/show
	game.settings.register(MODULE.ID, 'pinsHideAll', {
		scope: 'client',
		config: false,
		type: Boolean,
		default: false
	});

	// Per-user pin visibility: hidden modules map
	game.settings.register(MODULE.ID, 'pinsHiddenModules', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user pin visibility: hidden (moduleId|type) map, e.g. { "squire|sticky-notes": true }
	game.settings.register(MODULE.ID, 'pinsHiddenModuleTypes', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user pin visibility: hidden group map
	game.settings.register(MODULE.ID, 'pinsHiddenGroups', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user pin visibility: hidden tag map (global/orphan tags)
	game.settings.register(MODULE.ID, 'pinsHiddenTags', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Per-user pin visibility: hidden type-tag map keyed by 'moduleId|type|tag'
	game.settings.register(MODULE.ID, 'pinsHiddenTypeTags', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// World-level tag registry — master list of all known tags across all scenes.
	// GM-writable. Auto-populated when pins are created/updated by GMs.
	game.settings.register(MODULE.ID, 'pinTagRegistry', {
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	// Pin Layers window bounds (client scope so each player/device remembers their own).
	game.settings.register(MODULE.ID, 'pinLayersWindowBounds', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Named per-user pin filter profiles.
	game.settings.register(MODULE.ID, 'pinsFilterProfiles', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// Last applied pin filter profile for this user/device.
	game.settings.register(MODULE.ID, 'pinsActiveFilterProfile', {
		scope: 'client',
		config: false,
		type: String,
		default: ''
	});

	// ====================================================================================================================
	// ====================================================================================================================
	// == NOTIFICATIONS
	// ====================================================================================================================
	// ====================================================================================================================
	registerHeader('Notifications', 'headingH1Notifications-Label', 'headingH1Notifications-Hint', 'H1', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	// --------------------------------------
	// -- H2: TOASTS
	// --------------------------------------
	registerHeader('NotifyToasts', 'headingH2NotifyToasts-Label', 'headingH2NotifyToasts-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	// Comma-separated Foundry user names whose clients never render toasts —
	// e.g. a camera/stream account that cannot click a toast closed. Enforced
	// receipt-side in ToastManager.show() (api-toast.js), so it covers every
	// delivery path: local shows, broadcasts, and targeted sends.
	game.settings.register(MODULE.ID, 'toastExcludedUsers', {
		name: MODULE.ID + '.toastExcludedUsers-Label',
		hint: MODULE.ID + '.toastExcludedUsers-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.NOTIFICATIONS,
		// Warn the GM about a name matching no user. Unlike a channel name -- which may be a
		// typo or may belong to a module Blacksmith knows nothing about, so flagging it would
		// be a guess -- users are enumerable, so this is a fact. The failure is silent and the
		// wrong way round: the account meant to be excluded quietly keeps receiving everything.
		// On change only, not at startup: a GM may legitimately list a user who has not joined
		// yet, and nagging every launch would train them to ignore it.
		onChange: () => {
			if (!game.user?.isGM) return;
			const unknown = getUnknownExcludedUserNames();
			if (!unknown.length) return;
			ui.notifications.warn(`Excluded Users: no user named ${unknown.map(n => `"${n}"`).join(', ')} — that account is NOT excluded. Use Foundry user names, not character names.`);
		}
	});

	// One checkbox per declared toast channel, so exclusion stops being all-or-nothing — a
	// camera account should not get party chatter but should get "CRITICAL!". Each is an
	// ordinary Boolean setting created by `registerToastChannel` (api-toast.js) from the label
	// and description the SENDING module supplies, never enumerated here — which is what keeps
	// Blacksmith from needing to know what a critical is. Modules declare at `init`, which can
	// precede this pass, so anything already declared gets its setting now.
	flushToastChannelSettings();

	// --------------------------------------
	// -- H2: LEADER
	// --------------------------------------
	registerHeader('NotifyLeader', 'headingH2NotifyLeader-Label', 'headingH2NotifyLeader-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	game.settings.register(MODULE.ID, 'notifyLeaderChange', {
		name: MODULE.ID + '.notifyLeaderChange-Label',
		hint: MODULE.ID + '.notifyLeaderChange-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'toast',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// --------------------------------------
	// -- H2: MOVEMENT
	// --------------------------------------
	registerHeader('NotifyMovement', 'headingH2NotifyMovement-Label', 'headingH2NotifyMovement-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	game.settings.register(MODULE.ID, 'notifyMovementChange', {
		name: MODULE.ID + '.notifyMovementChange-Label',
		hint: MODULE.ID + '.notifyMovementChange-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'toast',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	game.settings.register(MODULE.ID, 'notifyMarchingOrder', {
		name: MODULE.ID + '.notifyMarchingOrder-Label',
		hint: MODULE.ID + '.notifyMarchingOrder-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// --------------------------------------
	// -- H2: SESSION TIMER
	// --------------------------------------
	registerHeader('NotifySessionTimer', 'headingH2NotifySessionTimer-Label', 'headingH2NotifySessionTimer-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	game.settings.register(MODULE.ID, 'notifySessionTimer', {
		name: MODULE.ID + '.notifySessionTimer-Label',
		hint: MODULE.ID + '.notifySessionTimer-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'toast',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// --------------------------------------
	// -- H2: PLANNING TIMER
	// --------------------------------------
	registerHeader('NotifyPlanningTimer', 'headingH2NotifyPlanningTimer-Label', 'headingH2NotifyPlanningTimer-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	game.settings.register(MODULE.ID, 'notifyPlanningTimer', {
		name: MODULE.ID + '.notifyPlanningTimer-Label',
		hint: MODULE.ID + '.notifyPlanningTimer-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'toast',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Moved from the planning timer section — which message kinds fire
	game.settings.register(MODULE.ID, 'timerChatPlanningStart', {
		name: MODULE.ID + '.timerChatPlanningStart-Label',
		hint: MODULE.ID + '.timerChatPlanningStart-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Split from the old shared timerChatPauseUnpause (planning half)
	game.settings.register(MODULE.ID, 'timerChatPlanningPause', {
		name: MODULE.ID + '.timerChatPlanningPause-Label',
		hint: MODULE.ID + '.timerChatPlanningPause-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Previously registered but never read (the warning gate used the legacy
	// timerShowNotifications master); now wired as the threshold-message gate in
	// timer-planning.js. Default true preserves the effective prior behavior.
	game.settings.register(MODULE.ID, 'timerChatPlanningRunningOut', {
		name: MODULE.ID + '.timerChatPlanningRunningOut-Label',
		hint: MODULE.ID + '.timerChatPlanningRunningOut-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// New — the ended message previously always sent; default true preserves that
	game.settings.register(MODULE.ID, 'timerChatPlanningEnded', {
		name: MODULE.ID + '.timerChatPlanningEnded-Label',
		hint: MODULE.ID + '.timerChatPlanningEnded-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// --------------------------------------
	// -- H2: COMBAT TIMER
	// --------------------------------------
	registerHeader('NotifyCombatTimer', 'headingH2NotifyCombatTimer-Label', 'headingH2NotifyCombatTimer-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	game.settings.register(MODULE.ID, 'notifyCombatTimer', {
		name: MODULE.ID + '.notifyCombatTimer-Label',
		hint: MODULE.ID + '.notifyCombatTimer-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'toast',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Moved from the combat timer section — which message kinds fire
	game.settings.register(MODULE.ID, 'timerChatTurnStart', {
		name: MODULE.ID + '.timerChatTurnStart-Label',
		hint: MODULE.ID + '.timerChatTurnStart-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Split from the old shared timerChatPauseUnpause (combat half)
	game.settings.register(MODULE.ID, 'timerChatTurnPause', {
		name: MODULE.ID + '.timerChatTurnPause-Label',
		hint: MODULE.ID + '.timerChatTurnPause-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	game.settings.register(MODULE.ID, 'combatTimerCriticalEnabled', {
		name: MODULE.ID + '.combatTimerCriticalEnabled-Label',
		hint: MODULE.ID + '.combatTimerCriticalEnabled-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	game.settings.register(MODULE.ID, 'timerChatTurnEnded', {
		name: MODULE.ID + '.timerChatTurnEnded-Label',
		hint: MODULE.ID + '.timerChatTurnEnded-Hint',
		scope: "world",
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// --------------------------------------
	// -- H2: HURRY UP
	// --------------------------------------
	registerHeader('NotifyHurryUp', 'headingH2NotifyHurryUp-Label', 'headingH2NotifyHurryUp-Hint', 'H2', WORKFLOW_GROUPS.NOTIFICATIONS, 'world');

	// Hurry Up nudge delivery — the toast half is a shaking billboard wearing
	// the slow combatant's portrait, sent direct (only that combatant's
	// players) or as a blast (everyone) per the trigger (shared helper in
	// timer-notifications.js); chat is the public banter card. The setting is
	// absolute: a direct toast with no owner online is not delivered (local
	// sender notice, never a chat fallback).
	game.settings.register(MODULE.ID, 'notifyHurryUp', {
		name: MODULE.ID + '.notifyHurryUp-Label',
		hint: MODULE.ID + '.notifyHurryUp-Hint',
		scope: 'world',
		config: true,
		type: String,
		choices: NOTIFICATION_CHANNEL_CHOICES,
		default: 'both',
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// Moved from the combat timer section (2026-07-24) — the nudge sound is
	// part of notification delivery, so it lives with the channel setting.
	game.settings.register(MODULE.ID, 'hurryUpSound', {
		name: MODULE.ID + '.hurryUpSound-Label',
		hint: MODULE.ID + '.hurryUpSound-Hint',
		scope: "world",
		config: true,
		type: String,
		choices: BLACKSMITH.arrSoundChoices,
		default: "none",
		group: WORKFLOW_GROUPS.NOTIFICATIONS
	});

	// ====================================================================================================================
	// ====================================================================================================================
	// == ROLLING AND PROGRESSION
	// ====================================================================================================================
	// ====================================================================================================================
	registerHeader('RollingAndProgression', 'headingH1RollingAndProgression-Label', 'headingH1RollingAndProgression-Hint', 'H1', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// --------------------------------------
	// -- H2: ROLL SYSTEM
	// --------------------------------------
	registerHeader('diceRollTool', 'headingH2diceRollTool-Label', 'headingH2diceRollTool-Hint', 'H2', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');




	registerHeader('headingH3RequestRolls', 'headingH3RequestRolls-Label', 'headingH3RequestRolls-Hint', 'H3', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');


	// -- Show Request Roll in Foundry Toolbar --
	game.settings.register(MODULE.ID, 'requestRollShowInFoundryToolbar', {
		name: MODULE.ID + '.requestRollShowInFoundryToolbar-Label',
		hint: MODULE.ID + '.requestRollShowInFoundryToolbar-Hint',
		type: Boolean,
	config: true,
	requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Show Request Roll in Menubar --
	game.settings.register(MODULE.ID, 'requestRollShowInMenubar', {
		name: MODULE.ID + '.requestRollShowInMenubar-Label',
		hint: MODULE.ID + '.requestRollShowInMenubar-Hint',
		type: Boolean,
	config: true,
	requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Quick Rolls: the table's own roll library --
	//
	// WORLD-scoped and config:false. It is content rather than a preference -- the
	// rolls a table has built, edited through the Roll Builder rather than through
	// the settings sheet, and shared so a second GM does not start from an empty
	// tab. Favourites stay `user`, because a favourite is a personal shortcut to
	// one of these.
	game.settings.register(MODULE.ID, 'requestRollQuickRolls', {
		name: 'Quick Rolls',
		hint: "The Request a Roll window's quick roll library. Edited in the window, not here.",
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	// Records that the built-in rolls have been planted, so an empty library that a
	// GM emptied on purpose is not refilled on the next launch. Without this there
	// is no way to tell "never seeded" from "cleared".
	game.settings.register(MODULE.ID, 'requestRollQuickRollsSeeded', {
		name: 'Quick Rolls Seeded',
		hint: 'Internal. Whether the built-in quick rolls have been added to this world.',
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	});

	// -- NPC Scaling: the template library --
	// WORLD-scoped and config:false, like Quick Rolls above: content the table builds, edited in the Scale NPC
	// window. The seeded flag records that the built-in templates were planted, so a library a GM emptied on
	// purpose is not refilled.
	game.settings.register(MODULE.ID, 'npcScalingTemplates', {
		name: 'NPC Scaling Templates',
		hint: "The Scale NPC window's template library. Edited in the window, not here.",
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	game.settings.register(MODULE.ID, 'npcScalingTemplatesSeeded', {
		name: 'NPC Scaling Templates Seeded',
		hint: 'Internal. Whether the built-in scaling templates have been added to this world.',
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	});

	// -- NPC Scaling: the guidelines table --
	// WORLD-scoped and config:false. Empty means "use the bundled DMG 2014 table"; otherwise a table the GM
	// built from a compendium in the Scale NPC window, with where it came from.
	game.settings.register(MODULE.ID, 'npcScalingGuidelines', {
		name: 'NPC Scaling Guidelines',
		hint: "The challenge rating table Scale NPC reads. Built in the window, not here.",
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	});

	// -- Request Roll Theme File --
	game.settings.register(MODULE.ID, 'requestRollThemeJson', {
		name: MODULE.ID + '.requestRollThemeJson-Label',
		hint: MODULE.ID + '.requestRollThemeJson-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: `modules/${MODULE.ID}/themes/request-roll/theme-requestroll.json`,
		filePicker: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION,
		onChange: () => {
			void import('./utility-theme-request-roll.js').then(m => m.invalidateRequestRollThemeCache());
		}
	});


	// -- Skill Check Preferences - HIDDEN SETTING --
	game.settings.register(MODULE.ID, 'skillCheckPreferences', {
		name: 'Skill Check Preferences',
		hint: 'Default preferences for skill check dialog',
		scope: 'user',
		config: false,
		type: Object,
		default: {
			showRollExplanation: true,
			showDC: true,
			groupRoll: true,
			isCinematic: false,
			requestRollFavorites: [],
			// Remembered dice builds. Separate from favourites on purpose: a remembered
			// roll lives on the DICE tab, and only the ones hearted there are promoted
			// to the Quick tab beside skills and saves.
			requestRollSavedDice: []
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	registerHeader('headingH3diceRollSystem', 'headingH3diceRollSystem-Label', 'headingH3diceRollSystem-Hint', 'H3', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// -- Chat Roll System Choice --
	game.settings.register(MODULE.ID, 'diceRollToolSystem', {
		name: 'Chat Roll System',
		hint: 'Set the system you wish to use when rolling from the chat card. Note: The Foundry Roll system includes per-player roll cards that can\'t be suppressed.',
		scope: 'world',
		config: true,
		type: String,
		choices: {
			'blacksmith': 'Blacksmith Roll System (Default)',
			'foundry': 'Foundry Roll System'
		},
		default: 'blacksmith',
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Roll modifier presets - HIDDEN SETTING --
	//
	// The named bonuses offered under the roll window's modifier field. Stored
	// rather than hardcoded so a table can carry its own house rules.
	//
	// WORLD SCOPE, so the list is the TABLE's and not each player's -- a house rule
	// that only one person can see is not a house rule. The consequence is that only
	// a GM can add to it, which is why the roll window shows its Add control to GMs
	// only; everyone uses the list, and anyone can still type anything into the
	// field itself, so a player is never blocked by not owning the list.
	//
	// `config: false` because it is edited from the roll window, where the context
	// is, rather than from a settings sheet listing bonuses out of context.
	game.settings.register(MODULE.ID, 'rollModifierPresets', {
		name: 'Roll Modifier Presets',
		hint: 'Named bonuses offered under the roll window modifier field',
		scope: 'world',
		config: false,
		type: Array,
		default: [
			{ label: 'Guidance', value: '1d4' },
			{ label: 'Bless', value: '1d4' },
			{ label: 'Bardic', value: '1d6' },
			{ label: 'Cover', value: '+2' },
			{ label: 'Obscured', value: '-2' }
		]
	});

	registerHeader('diceRollToolIntegrations', 'headingH3diceRollToolIntegrations-Label', 'headingH3diceRollToolIntegrations-Hint', 'H3', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// -- Enable Dice So Nice Integration --
	game.settings.register(MODULE.ID, 'diceRollToolEnableDiceSoNice', {
		name: MODULE.ID + '.diceRollToolEnableDiceSoNice-Label',
		hint: MODULE.ID + '.diceRollToolEnableDiceSoNice-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Enable Midi-QOL Integration --
	// Blacksmith is fully functional without Midi-QOL; when the module is
	// active this toggle decides whether Blacksmith leverages its workflows
	// (rolls API, combat/player stats) or ignores them and uses its own core
	// dnd5e detection. Checked at runtime (isMidiIntegrationEnabled in
	// utility-midi-resolution.js) — applies live, like the Dice So Nice toggle.
	game.settings.register(MODULE.ID, 'enableMidiIntegration', {
		name: MODULE.ID + '.enableMidiIntegration-Label',
		hint: MODULE.ID + '.enableMidiIntegration-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- `enableTimesUpIntegration` WAS REGISTERED HERE and is deleted (2026-09-06).
	// -- It chose whether Blacksmith yielded effect expiry to Times Up. Blacksmith now
	// -- expires effects unconditionally, so both positions of the switch did the same
	// -- thing and its hint described behaviour that no longer existed. A registered
	// -- setting that controls nothing is worse than no setting: it tells a GM something
	// -- false about how their world works.
	// -- Existing worlds keep an orphaned value in their settings collection, which
	// -- Foundry ignores harmlessly. Do not re-register this to "read it back".


	// --------------------------------------
	// -- H2: XP DISTRIBUTION
	// --------------------------------------
	registerHeader('XpDistribution', 'headingH2XpDistribution-Label', 'headingH2XpDistribution-Hint', 'H2', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// --------------------------------------
	// -- H3: XP Configuration
	// --------------------------------------
	registerHeader('XpConfiguration', 'headingH3XpConfiguration-Label', 'headingH3XpConfiguration-Hint', 'H3', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// -- Enable XP Distribution --
	game.settings.register(MODULE.ID, 'enableXpDistribution', {
		name: MODULE.ID + '.enableXpDistribution-Label',
		hint: MODULE.ID + '.enableXpDistribution-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Auto-distribute XP --
	game.settings.register(MODULE.ID, 'autoDistributeXp', {
		name: MODULE.ID + '.autoDistributeXp-Label',
		hint: MODULE.ID + '.autoDistributeXp-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Share XP Results --
	game.settings.register(MODULE.ID, 'shareXpResults', {
		name: MODULE.ID + '.shareXpResults-Label',
		hint: 	MODULE.ID + '.shareXpResults-Hint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- XP Calculation Method --
	game.settings.register(MODULE.ID, 'xpCalculationMethod', {
		name: MODULE.ID + '.xpCalculationMethod-Label',
		hint: MODULE.ID + '.xpCalculationMethod-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'dnd5e',
		choices: {
			'dnd5e': 'D&D 5e RAW (CR-based XP Calculations)',
			'narrative': 'Narrative/Goal-Based XP (Manual Entry)',
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Party Size Handling --
	game.settings.register(MODULE.ID, 'xpPartySizeHandling', {
		name: MODULE.ID + '.xpPartySizeHandling-Label',
		hint: MODULE.ID + '.xpPartySizeHandling-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: 'dnd5e',
		choices: {
			'dnd5e': 'D&D 5e RAW (No Multipliers)',
			'multipliers': 'House Rules (Scale for Party Size)'
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// --------------------------------------
	// -- H3: XP Multipliers
	// --------------------------------------
	registerHeader('XpMultipliers', 'headingH3XpMultipliers-Label', 'headingH3XpMultipliers-Hint', 'H3', WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION, 'world');

	// -- Resolution Type XP Multipliers --
	game.settings.register(MODULE.ID, 'xpMultiplierDefeated', {
		name: MODULE.ID + '.xpMultiplierDefeated-Label',
		hint: MODULE.ID + '.xpMultiplierDefeated-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 1.0,
		range: {
			min: 0,
			max: 3,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Negotiated XP Multiplier --
	game.settings.register(MODULE.ID, 'xpMultiplierNegotiated', {
		name: MODULE.ID + '.xpMultiplierNegotiated-Label',
		hint: MODULE.ID + '.xpMultiplierNegotiated-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 1.0,
		range: {
			min: 0,
			max: 3,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Captured XP Multiplier --
	game.settings.register(MODULE.ID, 'xpMultiplierCaptured', {
		name: MODULE.ID + '.xpMultiplierCaptured-Label',
		hint: MODULE.ID + '.xpMultiplierCaptured-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 1.0,
		range: {
		min: 0,
			max: 3,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Escaped XP Multiplier --
	game.settings.register(MODULE.ID, 'xpMultiplierEscaped', {
		name: MODULE.ID + '.xpMultiplierEscaped-Label',
		hint: MODULE.ID + '.xpMultiplierEscaped-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.5,
		range: {
		min: 0,
			max: 3,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});

	// -- Ignored XP Multiplier --
	game.settings.register(MODULE.ID, 'xpMultiplierIgnored', {
		name: MODULE.ID + '.xpMultiplierIgnored-Label',
		hint: MODULE.ID + '.xpMultiplierIgnored-Hint',
		scope: 'world',
		config: true,
		type: Number,
		default: 0.0,
		range: {
		min: 0,
			max: 3,
			step: 0.05
		},
		group: WORKFLOW_GROUPS.ROLLING_AND_PROGRESSION
	});





	// ==================================================================================================================== 
	// ==================================================================================================================== 
	// == AUTOMATION
	// ==================================================================================================================== 
	// ==================================================================================================================== 
	registerHeader('Automation', 'headingH1Automation-Label', 'headingH1Automation-Hint', 'H1', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// --------------------------------------
	// -- H2: TOKENS
	// --------------------------------------
	registerHeader('Tokens', 'headingH2Tokens-Label', 'headingH2Tokens-Hint', 'H2', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// --------------------------------------
	// -- H3: Rotation
	// --------------------------------------
	registerHeader('TokenRotationOptions', 'headingH3TokenRotationOptions-Label', 'headingH3TokenRotationOptions-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');

	game.settings.register(MODULE.ID, 'enableTokenRotation', {
		name: MODULE.ID + '.enableTokenRotation-Label',
		hint: MODULE.ID + '.enableTokenRotation-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	game.settings.register(MODULE.ID, 'tokenRotationMinDistance', {
		name: MODULE.ID + '.tokenRotationMinDistance-Label',
		hint: MODULE.ID + '.tokenRotationMinDistance-Hint',
		type: Number,
		config: true,
		requiresReload: false,
		scope: 'world',
		range: {
			min: 0.1,
			max: 2.0,
			step: 0.1,
		},
		default: 0.5,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	game.settings.register(MODULE.ID, 'tokenRotationMode', {
		name: MODULE.ID + '.tokenRotationMode-Label',
		hint: MODULE.ID + '.tokenRotationMode-Hint',
		type: String,
		config: true,
		requiresReload: false,
		scope: 'world',
		choices: {
			'all': 'All Tokens',
			'playerOnly': 'Player Tokens Only',
			'npcOnly': 'NPC Tokens Only',
			'combatOnly': 'Combat Tokens Only'
		},
		default: 'all',	
		group: WORKFLOW_GROUPS.AUTOMATION
	});


	// --------------------------------------
	// -- H3: Token Movement
	// --------------------------------------
	registerHeader('TokenMovementOptions', 'headingH3TokenMovementOptions-Label', 'headingH3TokenMovementOptions-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// -- Follow Movement Type - HIDDEN SETTING --
	game.settings.register(MODULE.ID, 'movementType', {
		name: MODULE.ID + '.movementType-Label',
		hint: MODULE.ID + '.movementType-Hint',
		scope: 'world',
		config: false,
		type: String,
		default: 'normal-movement',
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Follow Distance Threshold --
	game.settings.register(MODULE.ID, 'movementFollowDistanceThreshold', {
		name: MODULE.ID + '.movementFollowDistanceThreshold-Label',
		hint: MODULE.ID + '.movementFollowDistanceThreshold-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: Number,
		range: {
			min: 8,
			max: 20,
			step: 1,
		},
		default: 10,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Token Spacing --
	game.settings.register(MODULE.ID, 'tokenSpacing', {
		name: MODULE.ID + '.tokenSpacing-Label',
		hint: MODULE.ID + '.tokenSpacing-Hint',
		hint: 'Number of grid spaces to maintain between tokens in formation',
		scope: 'world',
		config: true,
		type: Number,
		range: {
			min: 0,
			max: 3,
			step: 1,
		},
		default: 0,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Pre-Combat Movement Mode Storage - HIDDEN SETTING --
	game.settings.register(MODULE.ID, 'preCombatMovementMode', {
		type: String,
		config: false,
		scope: 'world',
		default: null,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// --------------------------------------
	// -- H3: Token Sound
	// --------------------------------------
	registerHeader('TokenMovementSounds', 'headingH3TokenMovementSounds-Label', 'headingH3TokenMovementSounds-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// Enable Movement Sounds
	game.settings.register(MODULE.ID, 'movementSoundsEnabled', {
		name: MODULE.ID + '.movementSoundsEnabled-Label',
		hint: MODULE.ID + '.movementSoundsEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// Player Movement Sound
	game.settings.register(MODULE.ID, 'movementSoundPlayer', {
		name: MODULE.ID + '.movementSoundPlayer-Label',
		hint: MODULE.ID + '.movementSoundPlayer-Hint',
		type: String,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: 'SOUNDEFFECTGENERAL01', // Rustling Grass
		choices: BLACKSMITH.arrSoundChoices,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// Monster Movement Sound
	game.settings.register(MODULE.ID, 'movementSoundMonster', {
		name: MODULE.ID + '.movementSoundMonster-Label',
		hint: MODULE.ID + '.movementSoundMonster-Hint',
		type: String,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: 'SOUNDEFFECTGENERAL06', // Clatter
		choices: BLACKSMITH.arrSoundChoices,	
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// Movement Sound Volume
	game.settings.register(MODULE.ID, 'movementSoundVolume', {
		name: MODULE.ID + '.movementSoundVolume-Label',
		hint: MODULE.ID + '.movementSoundVolume-Hint',
		type: Number,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: 0.3,
		range: {
			min: 0.0,
			max: 1.0,
			step: 0.1
		},
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// Movement Sound Distance Threshold
	game.settings.register(MODULE.ID, 'movementSoundDistanceThreshold', {
		name: MODULE.ID + '.movementSoundDistanceThreshold-Label',
		hint: MODULE.ID + '.movementSoundDistanceThreshold-Hint',
		type: Number,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: 5,
		range: {
			min: 1,
			max: 50,
			step: 1
		},
		group: WORKFLOW_GROUPS.AUTOMATION
	});




	// --------------------------------------
	// -- H2: DROPPED TOKENS
	// --------------------------------------
	registerHeader('DroppedTokens', 'headingH2DroppedTokens-Label', 'headingH2DroppedTokens-Hint', 'H2', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// --------------------------------------
	// -- H3: Token Overrides
	// --------------------------------------
	registerHeader('TokenOverrides', 'headingH3TokenOverrides-Label', 'headingH3TokenOverrides-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// -- Unlock Token Rotation --
	game.settings.register(MODULE.ID, 'unlockTokenRotation', {
		name: MODULE.ID + '.unlockTokenRotation-Label',
		hint: MODULE.ID + '.unlockTokenRotation-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Disable Token Ring --
	game.settings.register(MODULE.ID, 'disableTokenRing', {
		name: MODULE.ID + '.disableTokenRing-Label',
		hint: MODULE.ID + '.disableTokenRing-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Set Token Scale --
	game.settings.register(MODULE.ID,'setTokenScaleEnabled', {
		name: MODULE.ID + '.setTokenScaleEnabled-Label',
		hint: MODULE.ID + '.setTokenScaleEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	game.settings.register(MODULE.ID,'setTokenScale', {
		name: MODULE.ID + '.setTokenScale-Label',
		hint: MODULE.ID + '.setTokenScale-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: Number,
		range: {
		min: 0.2,
		max: 3,
		step: 0.1,
		},
		default: 1,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Fit Mode --
	game.settings.register(MODULE.ID, 'setTokenImageFitModeEnabled', {
		name: MODULE.ID + '.setTokenImageFitModeEnabled-Label',
		hint: MODULE.ID + '.setTokenImageFitModeEnabled-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	game.settings.register(MODULE.ID, 'setTokenImageFitMode', {
		name: MODULE.ID + '.setTokenImageFitMode-Label',
		hint: MODULE.ID + '.setTokenImageFitMode-Hint',
		type: String,
		choices: {
			"fill": "Fill",
			"contain": "Contain",
			"cover": "Cover",
			"fullwidth": "Full Width",
			"fullheight": "Full Height"
		},
		config: true,
		scope: 'world',
		default: "contain",
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// --------------------------------------
	// -- H3: Nameplate Style
	// --------------------------------------
	registerHeader('TokenRenamingOptions', 'headingH3TokenRenamingOptions-Label', 'headingH3TokenRenamingOptions-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');
	
	// -- Name Format --
	game.settings.register(MODULE.ID, 'tokenNameFormat', {
		name: MODULE.ID + '.tokenNameFormat-Label',
		hint: MODULE.ID + '.tokenNameFormat-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: 'none',
		choices: nameplateChoices,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Ignored Tokens --
	game.settings.register(MODULE.ID, 'ignoredTokens', {
		name: MODULE.ID + '.ignoredTokens-Label',
		hint: MODULE.ID + '.ignoredTokens-Hint',
		scope: "world",
		config: true,
		requiresReload: false,
		type: String,
		default: '',
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Fuzzy Match --
	game.settings.register(MODULE.ID, 'fuzzyMatch', {
		name: MODULE.ID + '.fuzzyMatch-Label',
		hint: MODULE.ID + '.fuzzyMatch-Hint',
		type: Boolean,
		config: true,
		requiresReload: false,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Rename Table --
	game.settings.register(MODULE.ID, 'tokenNameTable', {
		name: MODULE.ID + '.tokenNameTable-Label',
		hint: MODULE.ID + '.tokenNameTable-Hint',
		scope: 'world',
		config: true,
		requiresReload: false,
		type: String,
		default: '-- Select A Table for Names --',
		choices: BLACKSMITH.arrTableChoices,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// --------------------------------------
	// -- H3: Names by Creature Type
	// --------------------------------------
	// One optional RollTable per creature type / distinct subtype (generated from
	// resources/naming-taxonomy.json). Unset entries cascade: subtype → type →
	// the global Random Name Table above. See utility-token-naming.js.
	const namingKeys = getNamingKeyList();
	registerHeader('TokenNamesByType', 'headingH3TokenNamesByType-Label', 'headingH3TokenNamesByType-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');
	// -- Custom taxonomy source (defaults to the bundled JSON; browse to use your own) --
	game.settings.register(MODULE.ID, NAMING_TAXONOMY_SETTING, {
		name: MODULE.ID + '.namingTaxonomyJson-Label',
		hint: MODULE.ID + '.namingTaxonomyJson-Hint',
		scope: 'world',
		config: true,
		type: String,
		default: DEFAULT_TAXONOMY_PATH,
		filePicker: true,
		requiresReload: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});
	if (namingKeys.length) {
		for (const { key, label } of namingKeys) {
			game.settings.register(MODULE.ID, tokenNameTableSettingId(key), {
				name: `${label} Names`,
				hint: '',
				scope: 'world',
				config: true,
				requiresReload: false,
				type: String,
				default: 'none',
				choices: BLACKSMITH.arrTableChoices,
				group: WORKFLOW_GROUPS.AUTOMATION
			});
		}
	}


	// --------------------------------------
	// -- H2: Encounters
	// --------------------------------------
	registerHeader('AutomatedEncounters', 'headingH2AutomatedEncounters-Label', 'headingH2AutomatedEncounters-Hint', 'H2', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// --------------------------------------
	// -- H3: Journal Toolbar
	// --------------------------------------
	registerHeader('JournalEncounterToolbar', 'headingH3JournalEncounterToolbar-Label', 'headingH3JournalEncounterToolbar-Hint', 'H3', WORKFLOW_GROUPS.AUTOMATION, 'world');

	// -- Enable Journal Encounter Toolbar --
	game.settings.register(MODULE.ID, 'enableJournalEncounterToolbar', {
		name: MODULE.ID + '.enableJournalEncounterToolbar-Label',
		hint: MODULE.ID + '.enableJournalEncounterToolbar-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Content Scanning --
	game.settings.register(MODULE.ID, 'enableEncounterContentScanning', {
		name: MODULE.ID + '.enableEncounterContentScanning-Label',
		hint: MODULE.ID + '.enableEncounterContentScanning-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Real-time CR Updates --
	game.settings.register(MODULE.ID, 'enableJournalEncounterToolbarRealTimeUpdates', {
		name: MODULE.ID + '.enableJournalEncounterToolbarRealTimeUpdates-Label',
		hint: MODULE.ID + '.enableJournalEncounterToolbarRealTimeUpdates-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: true,
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Deployment Pattern --
	game.settings.register(MODULE.ID, 'encounterToolbarDeploymentPattern', {
		name: MODULE.ID + '.encounterToolbarDeploymentPattern-Label',
		hint: MODULE.ID + '.encounterToolbarDeploymentPattern-Hint',
		type: String,
		choices: {
			"circle": "Circle Formation",
			"line": "Line Formation",
			"scatter": "Scatter Positioning",
			"grid": "Grid Positioning",
			"sequential": "Sequential Positioning"
		},
		config: true,
		scope: 'world',
		default: "grid",
		group: WORKFLOW_GROUPS.AUTOMATION
	});

	// -- Deployment Hidden --
	game.settings.register(MODULE.ID, 'encounterToolbarDeploymentHidden', {
		name: MODULE.ID + '.encounterToolbarDeploymentHidden-Label',
		hint: MODULE.ID + '.encounterToolbarDeploymentHidden-Hint',
		type: Boolean,
		config: true,
		scope: 'world',
		default: false,
		group: WORKFLOW_GROUPS.AUTOMATION
	});




	// ====================================================================================================================
	// ====================================================================================================================
	// == H1: DEVELOPER TOOLS
	// ====================================================================================================================
	// ====================================================================================================================
	registerHeader('DeveloperTools', 'headingH1DeveloperTools-Label', 'headingH1DeveloperTools-Hint', 'H1', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');

	// --------------------------------------
	// -- H2: CSS CUSTOMIZATION
	// --------------------------------------
	registerHeader('CSS', 'headingH2CSS-Label', 'headingH2CSS-Hint', 'H2', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'world');

	game.settings.register(MODULE.ID, "customCSS", {
		scope: "world",
		config: false,
		type: String,
		default: "",
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	game.settings.register(MODULE.ID, "cssTransition", {
		name: MODULE.ID + ".cssTransition-Label",
		hint: MODULE.ID + ".cssTransition-Hint",
		scope: "world",
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	game.settings.register(MODULE.ID, "cssDarkMode", {
		name: MODULE.ID + ".cssDarkMode-Label",
		hint: MODULE.ID + ".cssDarkMode-Hint",
		scope: "world",
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// --------------------------------------
	// -- H2: SYSTEM (menubar, performance monitor, latency)
	// --------------------------------------
	registerHeader('System', 'headingH2System-Label', 'headingH2System-Hint', 'H2', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');

	// Encumbrance Guard -- mitigates a dnd5e bug, not a Blacksmith feature. See
	// scripts/manager-encumbrance-guard.js. World-scoped because it patches a system method for
	// every client, so it is one decision per world.
	game.settings.register(MODULE.ID, 'enableEncumbranceGuard', {
		name: MODULE.ID + '.enableEncumbranceGuard-Label',
		hint: MODULE.ID + '.enableEncumbranceGuard-Hint',
		scope: 'world',
		config: true,
		requiresReload: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// -- H3: Menubar ---------------
	registerHeader('SystemMenubar', 'headingH3SystemMenubar-Label', 'headingH3SystemMenubar-Hint', 'H3', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');

	// Show Settings Tool
	game.settings.register(MODULE.ID, 'menubarShowSettings', {
		name: MODULE.ID + '.menubarShowSettings-Label',
		hint: MODULE.ID + '.menubarShowSettings-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// Show Refresh Tool
	game.settings.register(MODULE.ID, 'menubarShowRefresh', {
		name: MODULE.ID + '.menubarShowRefresh-Label',
		hint: MODULE.ID + '.menubarShowRefresh-Hint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// -- H3: Performance Monitor ---------------
	registerHeader('PerformanceMonitor', 'headingH3PerformanceMonitor-Label', 'headingH3PerformanceMonitor-Hint', 'H3', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');

	game.settings.register(MODULE.ID, 'enablePerformanceMonitor', {
		name: MODULE.ID + '.enablePerformanceMonitor-Label',
		hint: MODULE.ID + '.enablePerformanceMonitor-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	game.settings.register(MODULE.ID, 'menubarPerformancePollInterval', {
		name: MODULE.ID + '.menubarPerformancePollInterval-Label',
		hint: MODULE.ID + '.menubarPerformancePollInterval-Hint',
		scope: 'user',
		config: true,
		type: Number,
		default: 60,
		range: {
			min: 5,
			max: 300,
			step: 5
		},
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// -- H3: System Latency ---------------
	registerHeader('Latency', 'headingH3Latency-Label', 'headingH3Latency-Hint', 'H3', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'world');

	game.settings.register(MODULE.ID, 'enableLatency', {
		name: MODULE.ID + '.enableLatency-Label',
		hint: MODULE.ID + '.enableLatency-Hint',
		type: Boolean,
		scope: 'world',
		config: true,
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS,
		onChange: async (value) => {
			try {
				if (value) {
					const { SocketManager } = await import('./manager-sockets.js');
					SocketManager.ensureLatencySocketHandlers();
					const { LatencyChecker } = await import('./manager-latency-checker.js');
					await LatencyChecker.initialize();
				} else {
					const { LatencyChecker } = await import('./manager-latency-checker.js');
					LatencyChecker.cleanupChecker();
				}
			} catch {
				/* module cycling */
			}
		}
	});

	game.settings.register(MODULE.ID, 'latencyCheckInterval', {
		name: MODULE.ID + '.latencyCheckInterval-Label',
		hint: MODULE.ID + '.latencyCheckInterval-Hint',
		type: Number,
		scope: 'world',
		config: true,
		range: {
			min: 5,
			max: 300,
			step: 5
		},
		default: 120,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// --------------------------------------
	// -- H2: CONSOLE SETTINGS
	// --------------------------------------
	registerHeader('ConsoleSettings', 'headingH2ConsoleSettings-Label', 'headingH2ConsoleSettings-Hint', 'H2', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');


	// -- H3: CONSOLE SETTINGS ---------------
	registerHeader('Console', 'headingH3Console-Label', 'headingH3Console-Hint', 'H3', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');
	// -------------------------------------

	// -- LOG FANCY CONSOLE --
	game.settings.register(MODULE.ID, 'globalFancyConsole', {
		name: MODULE.ID + '.globalFancyConsole-Label',
		hint: MODULE.ID + '.globalFancyConsole-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: true,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// -- H3: DEBUG SETTINGS ---------------
	registerHeader('DebugSettings', 'headingH3DebugSettings-Label', 'headingH3DebugSettings-Hint', 'H3', WORKFLOW_GROUPS.DEVELOPER_TOOLS, 'user');

	// -- LOG DEBUG SETTINGS --
	game.settings.register(MODULE.ID, 'globalDebugMode', {
		name: MODULE.ID + '.globalDebugMode-Label',
		hint: MODULE.ID + '.globalDebugMode-Hint',
		type: Boolean,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: false,
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// -- LOG DEBUG STYLE--
	game.settings.register(MODULE.ID, 'globalConsoleDebugStyle', {
		name: MODULE.ID + '.globalConsoleDebugStyle-Label',
		hint: MODULE.ID + '.globalConsoleDebugStyle-Hint',
		type: String,
		config: true,
		requiresReload: true,
		scope: 'user',
		default: "fancy",
		choices: {
			'fancy': 'Fancy Pants: Large Font and Boxes',
			'simple': 'Simply Delightful: Colorful Text and Variables',
			'plain': 'Boring and Lame: Default console styles',
		},
		group: WORKFLOW_GROUPS.DEVELOPER_TOOLS
	});

	// ====================================================================================================================
	// == INTERNAL - NOT SHOWN IN THE SETTINGS SHEET
	// ====================================================================================================================

	// -- STAGE MANAGER STATE --
	// Which scene each player is held on, and the scenes the GM added to the Stage Manager by hand.
	// World scope so every client can read its own assignment at load; only a GM writes it. Not shown in the
	// settings sheet: the Stage Manager window is the only place it is edited. See scripts/manager-stage.js.
	game.settings.register(MODULE.ID, 'stageState', {
		scope: 'world',
		config: false,
		type: Object,
		default: { assignments: {}, extras: [], order: [], favorites: [], sets: [], lobbyScene: null, lobby: false }
	});

	// -- STAGE MANAGER: COLLAPSED CARDS --
	// { sceneId: boolean } -- which cards this GM folded to their title bar, or opened. Client scope: it is a way of
	// looking, not state the table shares. A scene with no entry follows the default in scripts/window-stage.js.
	game.settings.register(MODULE.ID, 'stageCollapsed', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	});

	// -- CHARACTER DELEGATION DEFAULTS --
	// { actorId: [userId] }: who owned each character when the GM pressed Set as Default, for Reset to return to. World
	// scope, only a GM writes it, and not shown in the settings sheet: the Character Delegation window is the only
	// place it is edited. See scripts/manager-delegation.js.
	game.settings.register(MODULE.ID, 'delegationDefaults', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	});

	// -- SETTINGS ADOPTION LEDGERS --
	// Which sibling-module settings have already been adopted, so adoption never runs
	// twice and cannot overwrite a value the user changed afterwards. One ledger per
	// scope because "already adopted" has a different answer per world, per user, and
	// per browser -- see scripts/manager-settings-adoption.js. The client-scope ledger
	// is not a setting at all; it lives in localStorage alongside the values it tracks.
	game.settings.register(MODULE.ID, 'adoptedSettingsWorld', {
		scope: 'world',
		config: false,
		type: Array,
		default: []
	});

	game.settings.register(MODULE.ID, 'adoptedSettingsUser', {
		scope: 'user',
		config: false,
		type: Array,
		default: []
	});

	// -- DICE TRAY --
	// Toggled from inside the window's own titlebar, not the settings sheet.
	game.settings.register(MODULE.ID, 'diceTrayShowRecentRolls', {
		scope: 'client',
		config: false,
		type: Boolean,
		default: true
	});

	// -- MACROS --
	// Both hold user data rather than preferences. `userMacros` is the ordered list the
	// window shows, as {id, name, img} pointers to Macro documents; `userFavoriteMacros`
	// is the id list behind the menubar tool's right-click menu. Favourites are client
	// scope, so they are per browser -- a user on a second machine starts empty.
	game.settings.register(MODULE.ID, 'userMacros', {
		scope: 'user',
		config: false,
		type: Array,
		default: []
	});

	game.settings.register(MODULE.ID, 'userFavoriteMacros', {
		scope: 'client',
		config: false,
		type: Array,
		default: []
	});

	// -- HEALTH --
	// Last amount typed into the health window's adjust field, remembered between opens.
	game.settings.register(MODULE.ID, 'healthAdjustmentAmount', {
		scope: 'client',
		config: false,
		type: Number,
		default: 1
	});

	getActorChoices();
	getRulebookCompendiumChoices();

	// Build selected compendium arrays after all settings are registered
	buildSelectedCompendiumArrays();
	buildSelectedCampaignArrays();

} // END OF "export const registerSettings"
