// ==================================================================
// Journal JSON import — prompts, options, and registry kind
// ==================================================================

import { MODULE } from './const.js';
import { CampaignManager } from './manager-campaign.js';
import { postConsoleAndNotification } from './api-core.js';
import { createJournalEntry } from './utility-common.js';
import { GEOGRAPHY_FIELD_LIST } from './manager-geography.js';
import { getDeclaration, getDeclarationsForKind } from './registry-declarations.js';
import { validateEntryDeep, buildDocumentData, buildPromptSchemaText } from './manager-declarations.js';
// Side-effect import: registers the declared Journal profiles.
import './declarations/declaration-journal.js';
import { upsertJournalEntry } from './utility-journal-destination.js';
import { issue } from './utility-import-issues.js';
import { registerJsonImportKind } from './registry-json-import.js';
import {
    fetchPromptText,
    composePrompt,
    applyCampaignPlaceholders
} from './utility-json-import-prompts.js';
import {
    getCompendiumActorsList,
    getCompendiumItemsList,
    getWorldActorsList,
    getWorldItemsList,
    getConfiguredActorCompendiums,
    getConfiguredItemCompendiums
} from './utility-json-import-compendium-lists.js';

export const JOURNAL_PROMPT_CORE = 'prompt-journal-core.txt';
export const JOURNAL_PROMPT_VISUAL_CORE = 'prompt-journal-visual-core.txt';
export const JOURNAL_PROMPT_VISUAL_ILLUSTRATION = 'prompt-journal-visual-illustration.txt';
export const JOURNAL_PROMPT_VISUAL_PORTRAIT = 'prompt-journal-visual-portrait.txt';
export const JOURNAL_PROMPT_LOCATION = 'prompt-location.txt';
export const JOURNAL_JSON_IMPORT_KIND_ID = 'journal';

/** @type {Record<string, string[]>} */
export const JOURNAL_VISUAL_PROMPT_COMPOSE = {
    illustration: [JOURNAL_PROMPT_VISUAL_ILLUSTRATION],
    portrait: [JOURNAL_PROMPT_VISUAL_CORE, JOURNAL_PROMPT_VISUAL_PORTRAIT]
};

/**
 * @param {string} subjectType
 * @returns {string}
 */
/**
 * @param {string} subjectType
 * @returns {boolean}
 */
function isIllustrationCharacterScene(subjectType) {
    const s = String(subjectType ?? '').trim().toLowerCase();
    return s.includes('character');
}

/**
 * @param {string} subjectType
 * @returns {boolean}
 */
function isIllustrationNauticalScene(subjectType) {
    const s = String(subjectType ?? '').trim().toLowerCase();
    return (
        s.includes('boat')
        || s.includes('ship')
        || s.includes('harbor')
        || s.includes('dock')
        || s.includes('waterfront')
        || s.includes('pier')
        || s.includes('nautical')
    );
}

function illustrationAspectRulesBlock(subjectType) {
    const s = String(subjectType ?? '').trim().toLowerCase();
    if (s.includes('object') || s.includes('artifact')) {
        return (
            '- Square aspect ratio (1:1)\n'
            + '- The object or artifact must dominate the frame\n'
            + '- Minimal background distraction'
        );
    }
    if (isIllustrationCharacterScene(subjectType)) {
        return (
            '- Landscape aspect ratio (16x9)\n'
            + '- One character as the clear focal point\n'
            + '- Show enough of the setting for context (tavern, deck, camp, street, etc.)\n'
            + '- Not a tight portrait bust — use Portrait Image for headshots'
        );
    }
    if (isIllustrationNauticalScene(subjectType)) {
        return (
            '- Landscape aspect ratio (16x9)\n'
            + '- Maritime setting must read clearly (water, hull, rigging, pier, harbor, etc.)\n'
            + '- The vessel or waterfront environment must fill the frame'
        );
    }
    return (
        '- Landscape aspect ratio (16x9)\n'
        + '- Landscape canvas only\n'
        + '- The environment must fill the entire frame'
    );
}

/** @type {string[]} */
const ILLUSTRATION_SUBJECT_TYPES = [
    'Character (in scene)',
    'Interior',
    'Exterior',
    'Landscape',
    'Street',
    'Landmark',
    'Room',
    'Inn',
    'Shop',
    'Market',
    'Church',
    'Boat',
    'Ship',
    'Harbor / dock',
    'Waterfront',
    'Object',
    'Artifact'
];

/** @type {string[]} */
const ILLUSTRATION_TIMES_OF_DAY = [
    'Pre-dawn',
    'Dawn',
    'Morning',
    'Midday',
    'Afternoon',
    'Dusk',
    'Evening',
    'Night',
    'Deep night'
];

/** @type {string[]} */
const ILLUSTRATION_SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter', 'Timeless / not specified'];

/** @type {string[]} */
const ILLUSTRATION_OCCUPANCY = ['Empty (no people)', 'Sparse', 'Moderate', 'Crowded'];

/**
 * @param {string} occupancy
 * @returns {boolean}
 */
function isIllustrationOccupancyEmpty(occupancy) {
    const o = String(occupancy ?? '').trim().toLowerCase();
    if (!o) return false;
    return (
        o.includes('empty')
        || o.includes('no people')
        || o.includes('no figures')
        || o === 'none'
        || o.includes('unoccupied')
        || o.includes('deserted')
    );
}

/**
 * @param {string} occupancy
 * @returns {string}
 */
function illustrationFigurePolicyBlock(occupancy, subjectType = '') {
    if (isIllustrationCharacterScene(subjectType)) {
        return (
            'One primary character from the description as focal point, embedded in the setting. '
            + 'Additional figures only if [CROWD / OCCUPANCY] allows; not a posed party lineup.'
        );
    }
    if (isIllustrationOccupancyEmpty(occupancy)) {
        return 'No people or humanoid figures — uninhabited scene only.';
    }
    const o = String(occupancy ?? '').trim().toLowerCase();
    if (o.includes('sparse')) {
        return 'Sparse occupancy — at most a few small, distant incidental figures; no party lineup.';
    }
    return '';
}

/**
 * @param {string[]} values
 * @param {string} [selected]
 * @returns {Array<{value: string, label: string}>}
 */
function promptSelectOptions(values, selected = '') {
    const opts = [{ value: '', label: '—' }];
    for (const v of values) {
        opts.push({ value: v, label: v });
    }
    return opts;
}

/**
 * Illustration facet fields for Import JSON (prefill before copy).
 * @returns {Array<{id: string, label: string, value?: string, showForTemplate: string, inputType?: string, fullWidth?: boolean, options?: Array<{value: string, label: string}>}>}
 */
export function getJournalIllustrationPromptFields() {
    return [
        { id: 'illustrationTitle', label: 'Title', value: '', showForTemplate: 'illustration' },
        {
            id: 'illustrationSubjectType',
            label: 'Subject type',
            inputType: 'select',
            value: 'Interior',
            options: promptSelectOptions(ILLUSTRATION_SUBJECT_TYPES),
            showForTemplate: 'illustration'
        },
        {
            id: 'illustrationDescription',
            label: 'Description',
            inputType: 'textarea',
            fullWidth: true,
            value: '',
            showForTemplate: 'illustration'
        },
        {
            id: 'illustrationTimeOfDay',
            label: 'Time of day',
            inputType: 'select',
            value: '',
            options: promptSelectOptions(ILLUSTRATION_TIMES_OF_DAY),
            showForTemplate: 'illustration'
        },
        { id: 'illustrationWeather', label: 'Weather / sky', value: '', showForTemplate: 'illustration' },
        {
            id: 'illustrationSeason',
            label: 'Season',
            inputType: 'select',
            value: '',
            options: promptSelectOptions(ILLUSTRATION_SEASONS),
            showForTemplate: 'illustration'
        },
        { id: 'illustrationMood', label: 'Mood / atmosphere', value: '', showForTemplate: 'illustration' },
        {
            id: 'illustrationOccupancy',
            label: 'Crowd / occupancy',
            inputType: 'select',
            value: 'Empty (no people)',
            options: promptSelectOptions(ILLUSTRATION_OCCUPANCY, 'Empty (no people)'),
            showForTemplate: 'illustration'
        },
        { id: 'illustrationFocal', label: 'Focal anchor', value: '', showForTemplate: 'illustration' }
    ];
}

/** @type {string[]} */
const PORTRAIT_GENDERS = ['Male', 'Female', 'Androgynous', 'Nonbinary'];

/** @type {string[]} */
const PORTRAIT_RACES = [
    'Human', 'Elf', 'Half-Elf', 'Drow', 'Dwarf', 'Halfling', 'Gnome', 'Half-Orc', 'Orc',
    'Dragonborn', 'Tiefling', 'Aasimar', 'Genasi', 'Goliath', 'Firbolg', 'Tabaxi', 'Kenku',
    'Aarakocra', 'Tortle', 'Triton', 'Goblin', 'Hobgoblin', 'Bugbear', 'Kobold', 'Lizardfolk',
    'Yuan-ti', 'Gnoll', 'Minotaur', 'Centaur', 'Satyr', 'Changeling', 'Shifter', 'Warforged',
    'Giant', 'Ogre', 'Troll', 'Hag', 'Vampire', 'Undead / Skeleton', 'Construct', 'Demon / Devil',
    'Celestial', 'Fey', 'Elemental', 'Beast / Animal', 'Other'
];

/** @type {string[]} */
const PORTRAIT_CLASSES = [
    'Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue',
    'Sorcerer', 'Warlock', 'Wizard', 'Artificer',
    'Commoner', 'Merchant', 'Innkeeper', 'Noble', 'Guard', 'Soldier', 'Knight', 'Mercenary',
    'Bandit', 'Pirate', 'Sailor', 'Assassin', 'Spy', 'Cultist', 'Priest', 'Acolyte', 'Mage',
    'Scholar', 'Hunter', 'Scout', 'Blacksmith', 'Farmer', 'Beggar', 'Entertainer', 'Monarch',
    'None / Other'
];

/** @type {string[]} */
const PORTRAIT_EXPRESSIONS = [
    'Neutral', 'Calm', 'Confident', 'Stern', 'Angry', 'Fierce', 'Smiling', 'Joyful', 'Smug',
    'Sad', 'Melancholic', 'Fearful', 'Surprised', 'Suspicious', 'Determined', 'Weary', 'Pained',
    'Cruel', 'Kind', 'Curious', 'Bored', 'Haughty'
];

/** @type {string[]} */
const PORTRAIT_PROPS = [
    'None', 'Sword', 'Dagger', 'Bow', 'Staff', 'Wand', 'Spellbook', 'Shield', 'Torch', 'Lantern',
    'Tankard', 'Coin purse', 'Holy symbol', 'Musical instrument', 'Tools', 'Scroll', 'Potion',
    'Animal companion', 'Walking stick', 'Crown'
];

/** @type {string[]} */
const PORTRAIT_AGES = [
    'Child', 'Adolescent', 'Young adult', 'Adult', 'Middle-aged', 'Elderly', 'Ancient'
];

/** @type {string[]} */
const PORTRAIT_PHYSIQUES = [
    'Slim', 'Average', 'Athletic', 'Muscular', 'Stocky', 'Heavyset', 'Gaunt', 'Frail',
    'Towering', 'Diminutive'
];

/**
 * Portrait facet fields for Import JSON (prefill before copy). Categorical facets use
 * dropdowns; free-form facets (name, hair, skin) stay text. Grouped into sections via `group`.
 * @returns {Array<{id: string, label: string, value?: string, showForTemplate: string, inputType?: string, options?: Array<{value: string, label: string}>, group?: string, groupIcon?: string}>}
 */
export function getJournalPortraitPromptFields() {
    const IDENTITY = { group: 'Identity', groupIcon: 'fa-solid fa-id-badge' };
    const SPECIES = { group: 'Species & Role', groupIcon: 'fa-solid fa-dna' };
    const APPEARANCE = { group: 'Appearance', groupIcon: 'fa-solid fa-palette' };
    const select = (values, value = '') => ({ inputType: 'select', options: promptSelectOptions(values), value });
    return [
        { id: 'portraitName', label: 'Name', value: '', showForTemplate: 'portrait', hint: 'Optional character name. It helps the image generator preserve identity and can influence presentation, but it is not drawn as visible text in the portrait.', ...IDENTITY },
        { id: 'portraitGender', label: 'Gender', showForTemplate: 'portrait', hint: 'Optional presentation cue for the portrait. Leave blank when it is unknown, irrelevant, or should be inferred from the accompanying description.', ...select(PORTRAIT_GENDERS), ...IDENTITY },
        { id: 'portraitAge', label: 'Age', showForTemplate: 'portrait', hint: 'Select the apparent age category shown in the portrait. This controls visible age cues rather than an exact chronological age.', ...select(PORTRAIT_AGES), ...IDENTITY },
        { id: 'portraitRace', label: 'Creature race', showForTemplate: 'portrait', hint: 'Select the ancestry, species, or creature kind that should control visible anatomy. Leave blank to infer it from the description.', ...select(PORTRAIT_RACES), ...SPECIES },
        { id: 'portraitClass', label: 'Creature class', showForTemplate: 'portrait', hint: 'Select the role or class whose visual language should influence clothing, equipment, and bearing. This does not create or modify Character mechanics.', ...select(PORTRAIT_CLASSES), ...SPECIES },
        { id: 'portraitPhysique', label: 'Physique', showForTemplate: 'portrait', hint: 'Controls the subject’s visible build and silhouette. Leave blank to infer an appropriate physique from race, class, and description.', ...select(PORTRAIT_PHYSIQUES), ...APPEARANCE },
        { id: 'portraitExpression', label: 'Expression', showForTemplate: 'portrait', hint: 'Sets the dominant facial expression and emotional read. Choose the expression that should be immediately legible in the final portrait.', ...select(PORTRAIT_EXPRESSIONS), ...APPEARANCE },
        { id: 'portraitHair', label: 'Hair', value: '', showForTemplate: 'portrait', hint: 'Optional free-form hair color, texture, style, facial hair, or explicit absence of hair. Be specific when continuity with an existing character matters.', ...APPEARANCE },
        { id: 'portraitSkin', label: 'Skin', value: '', showForTemplate: 'portrait', hint: 'Optional free-form skin, scales, fur, feathers, material, markings, or complexion. Use this for continuity details the race selection alone cannot express.', ...APPEARANCE },
        { id: 'portraitProp', label: 'Prop', value: '', inputType: 'textarea', rows: 3, fullWidth: true, showForTemplate: 'portrait', hint: 'Optional signature object, weapon, tool, familiar, or symbolic detail to include. Describe only the most important prop so it does not compete with the subject.', ...APPEARANCE }
    ];
}

/**
 * @param {string} prompt
 * @param {Record<string, string|boolean>} [options]
 * @returns {string}
 */
export function applyPortraitPromptPlaceholders(prompt, options = {}) {
    const race = String(options.portraitRace ?? '').trim();
    const cls = String(options.portraitClass ?? '').trim();
    const raceClass = [race, cls].filter(Boolean).join(' ');

    const replacements = [
        { placeholder: '[ADD-PORTRAIT-NAME-HERE]', value: options.portraitName },
        { placeholder: '[ADD-PORTRAIT-RACE-HERE]', value: options.portraitRace },
        { placeholder: '[ADD-PORTRAIT-CLASS-HERE]', value: options.portraitClass },
        { placeholder: '[ADD-PORTRAIT-GENDER-HERE]', value: options.portraitGender },
        { placeholder: '[ADD-PORTRAIT-EXPRESSION-HERE]', value: options.portraitExpression },
        { placeholder: '[ADD-PORTRAIT-PROP-HERE]', value: options.portraitProp ?? 'None' },
        { placeholder: '[ADD-PORTRAIT-HAIR-HERE]', value: options.portraitHair },
        { placeholder: '[ADD-PORTRAIT-AGE-HERE]', value: options.portraitAge },
        { placeholder: '[ADD-PORTRAIT-SKIN-HERE]', value: options.portraitSkin },
        { placeholder: '[ADD-PORTRAIT-PHYSIQUE-HERE]', value: options.portraitPhysique },
        { placeholder: '[ADD-PORTRAIT-RACE-CLASS-HERE]', value: raceClass }
    ];

    let result = String(prompt ?? '');
    for (const { placeholder, value } of replacements) {
        result = result.split(placeholder).join(String(value ?? '').trim());
    }
    return result;
}

/**
 * @param {string} prompt
 * @param {Record<string, string|boolean>} [options]
 * @returns {string}
 */
export function applyIllustrationPromptPlaceholders(prompt, options = {}) {
    const focalRaw = String(options.illustrationFocal ?? '').trim();
    const description = String(options.illustrationDescription ?? '').trim();
    const focalDisplay = focalRaw
        || (description ? '(from description — environmental anchor only, not characters)' : '');

    const replacements = [
        { placeholder: '[ADD-ILLUSTRATION-TITLE-HERE]', value: options.illustrationTitle },
        { placeholder: '[ADD-ILLUSTRATION-SUBJECT-TYPE-HERE]', value: options.illustrationSubjectType },
        {
            placeholder: '[ADD-ILLUSTRATION-ASPECT-RULES-HERE]',
            value: illustrationAspectRulesBlock(options.illustrationSubjectType)
        },
        { placeholder: '[ADD-ILLUSTRATION-DESCRIPTION-HERE]', value: options.illustrationDescription },
        { placeholder: '[ADD-ILLUSTRATION-TIME-OF-DAY-HERE]', value: options.illustrationTimeOfDay },
        { placeholder: '[ADD-ILLUSTRATION-WEATHER-HERE]', value: options.illustrationWeather },
        { placeholder: '[ADD-ILLUSTRATION-SEASON-HERE]', value: options.illustrationSeason },
        { placeholder: '[ADD-ILLUSTRATION-MOOD-HERE]', value: options.illustrationMood },
        { placeholder: '[ADD-ILLUSTRATION-OCCUPANCY-HERE]', value: options.illustrationOccupancy },
        { placeholder: '[ADD-ILLUSTRATION-FOCAL-HERE]', value: focalDisplay },
        {
            placeholder: '[ADD-ILLUSTRATION-FIGURE-POLICY-HERE]',
            value: illustrationFigurePolicyBlock(
                options.illustrationOccupancy,
                options.illustrationSubjectType
            )
        }
    ];

    let result = String(prompt ?? '');
    for (const { placeholder, value } of replacements) {
        result = result.split(placeholder).join(String(value ?? '').trim());
    }
    return result;
}

/**
 * Illustration facet fields for Journal Import. Portrait fields are exported separately for Actor Import.
 * @returns {Array<{id: string, label: string, value?: string, showForTemplate: string}>}
 */
export function getJournalImagePromptFields() {
    return getJournalIllustrationPromptFields();
}

/** @type {Record<string, string>} */
export const JOURNAL_PROMPT_PROFILES = {
    area: 'prompt-journal-profile-area.txt'
};

const CATALOG_SECTION_ACTORS = /---\s*COMPENDIUM ACTORS[\s\S]*?---\s*END COMPENDIUM ACTORS\s*---/i;
const CATALOG_SECTION_ITEMS = /---\s*COMPENDIUM ITEMS[\s\S]*?---\s*END COMPENDIUM ITEMS\s*---/i;
const CATALOG_SECTION_WORLD_ACTORS = /---\s*WORLD ACTORS[\s\S]*?---\s*END WORLD ACTORS\s*---/i;
const CATALOG_SECTION_WORLD_ITEMS = /---\s*WORLD ITEMS[\s\S]*?---\s*END WORLD ITEMS\s*---/i;

// Per-compendium checkbox ids encode their pack id after the prefix, e.g.
// "compendiumActor:dnd5e.monsters". collectSelectedCompendiumIds() reverses this.
const COMPENDIUM_ACTOR_CHECKBOX_PREFIX = 'compendiumActor:';
const COMPENDIUM_ITEM_CHECKBOX_PREFIX = 'compendiumItem:';

/**
 * Pack ids whose per-compendium checkbox is selected in the prompt options.
 * @param {Record<string, string|boolean>} promptOptions
 * @param {string} prefix
 * @returns {string[]}
 */
function collectSelectedCompendiumIds(promptOptions, prefix) {
    return Object.keys(promptOptions ?? {})
        .filter((key) => key.startsWith(prefix) && promptOptions[key])
        .map((key) => key.slice(prefix.length));
}

const PROMPT_SELECTIONS_SETTING = 'journalPromptCompendiumSelections';

/**
 * Remembered checkbox states for the journal Generate tab (compendium + world), keyed by
 * checkbox id. Empty object when nothing has been saved yet.
 * @returns {Record<string, boolean>}
 */
function getSavedPromptSelections() {
    try {
        const raw = game.settings.get(MODULE.ID, PROMPT_SELECTIONS_SETTING);
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
}

/**
 * Persist the current compendium/world checkbox states so they pre-select next time.
 * @param {Record<string, string|boolean>} promptOptions
 */
async function saveJournalPromptSelections(promptOptions = {}) {
    const map = {};
    for (const key of Object.keys(promptOptions)) {
        if (key.endsWith('__none')) continue;
        if (key.startsWith(COMPENDIUM_ACTOR_CHECKBOX_PREFIX) || key.startsWith(COMPENDIUM_ITEM_CHECKBOX_PREFIX)) {
            map[key] = !!promptOptions[key];
        }
    }
    map.worldActors = !!promptOptions.worldActors;
    map.worldItems = !!promptOptions.worldItems;
    try {
        await game.settings.set(MODULE.ID, PROMPT_SELECTIONS_SETTING, map);
    } catch (e) {
        postConsoleAndNotification(MODULE.NAME, 'Failed to save journal prompt selections', e, false, false);
    }
}

/**
 * Catalog append options — **Area Narrative** copy only (profile embeds compendium lists).
 * Compendium actors/items render as one checkbox per configured compendium, grouped into
 * sections so the GM can choose which compendiums to source from. World options stay global.
 * @returns {Array<{id: string, label: string, checked?: boolean, disabled?: boolean, showForTemplate: string, section?: string, sectionIcon?: string, isNote?: boolean, stacked?: boolean}>}
 */
export function getJournalPromptCheckboxes() {
    const checkboxes = [];
    // WHO SEES A CATALOG CHECKBOX: Area Narrative, plus every declared profile that asked for that
    // catalog in `promptCatalogs`. The same checkboxes, the same remembered selection and the same
    // Select All / None -- a profile does not get a catalog control of its own. Read each time the
    // window opens, so a profile a satellite registers after this module loads is included.
    const scopeFor = (catalog) => ['area', ...getDeclarationsForKind(JOURNAL_JSON_IMPORT_KIND_ID)
        .filter(declaration => declaration.promptCatalogs?.includes(catalog))
        .map(declaration => declaration.id)].join(' ');
    const actorScope = scopeFor('actors');
    const itemScope = scopeFor('items');
    const saved = getSavedPromptSelections();
    // Remembered state wins; otherwise default per checkbox (compendiums on, world off).
    const isChecked = (id, fallback) => (id in saved ? !!saved[id] : fallback);

    const addCompendiumSection = (compendiums, prefix, section, sectionIcon, emptyNote, scope) => {
        if (!compendiums.length) {
            checkboxes.push({
                id: `${prefix}__none`,
                label: emptyNote,
                checked: false,
                disabled: true,
                showForTemplate: scope,
                section,
                sectionIcon,
                isNote: true
            });
            return;
        }
        for (const comp of compendiums) {
            const id = `${prefix}${comp.id}`;
            checkboxes.push({
                id,
                label: comp.label,
                checked: isChecked(id, true),
                showForTemplate: scope,
                section,
                sectionIcon,
                bulkSelectable: true
            });
        }
    };

    addCompendiumSection(
        getConfiguredActorCompendiums(),
        COMPENDIUM_ACTOR_CHECKBOX_PREFIX,
        'Compendium Actors',
        'fa-solid fa-dragon',
        'No actor compendiums configured (see module settings).',
        actorScope
    );
    addCompendiumSection(
        getConfiguredItemCompendiums(),
        COMPENDIUM_ITEM_CHECKBOX_PREFIX,
        'Compendium Items',
        'fa-solid fa-wand-sparkles',
        'No item compendiums configured (see module settings).',
        itemScope
    );

    checkboxes.push(
        {
            id: 'worldActors',
            label: 'Include world actors',
            checked: isChecked('worldActors', false),
            showForTemplate: actorScope,
            section: 'World',
            sectionIcon: 'fa-solid fa-globe',
            stacked: true
        },
        {
            id: 'worldItems',
            label: 'Include world items',
            checked: isChecked('worldItems', false),
            showForTemplate: itemScope,
            section: 'World',
            sectionIcon: 'fa-solid fa-globe',
            stacked: true
        }
    );

    return checkboxes;
}

/**
 * Area journal import UI (folder, geography, image placeholders).
 * @returns {object}
 */
/**
 * Location journal import UI (folder, journal container, title, geography, image path).
 * @returns {object}
 */
export function getJournalLocationImportUi() {
    const ctx = CampaignManager.getPromptContext();
    return {
        showForTemplate: 'location',
        folder: {
            id: 'locationFoldername',
            label: 'Journal folder',
            value: 'Libraries'
        },
        journal: {
            id: 'locationJournalname',
            label: 'Journal name',
            value: 'Locations'
        },
        title: {
            id: 'locationTitle',
            label: 'Location title',
            value: ''
        },
        additionalContext: {
            id: 'additionalContext',
            label: 'Additional context',
            value: ''
        },
        geography: [
            { id: 'realm', label: 'Realm', value: ctx.realm || '' },
            { id: 'region', label: 'Region', value: ctx.region || '' },
            { id: 'site', label: 'Site', value: ctx.site || '' },
            { id: 'area', label: 'Area', value: ctx.area || '' }
        ],
        locationImage: {
            fieldId: 'locationimage',
            fieldLabel: 'Location image path',
            value: ''
        }
    };
}

export function getJournalAreaImportUi() {
    const ctx = CampaignManager.getPromptContext();
    return {
        showForTemplate: 'area',
        folder: {
            id: 'foldername',
            label: 'Narrative Folder',
            value: ctx.narrativeFolder || ''
        },
        geography: [
            { id: 'realm', label: 'Realm', value: ctx.realm || '' },
            { id: 'region', label: 'Region', value: ctx.region || '' },
            { id: 'site', label: 'Site', value: ctx.site || '' },
            { id: 'area', label: 'Area', value: ctx.area || '' },
            { id: 'scenetitle', label: 'Scene title', value: '' }
        ],
        generationOptions: [
            {
                id: 'sceneEmphasis', label: 'Scene emphasis', value: 'auto',
                authoringModes: 'prompt',
                options: [
                    { value: 'auto', label: 'Auto' },
                    { value: 'exploration', label: 'Exploration' },
                    { value: 'social', label: 'Social' },
                    { value: 'combat', label: 'Combat' },
                    { value: 'mixed', label: 'Mixed' }
                ]
            },
            {
                id: 'contentHandling', label: 'Content handling', value: 'expand',
                authoringModes: 'prompt',
                options: [
                    { value: 'expand', label: 'Expand Freely' },
                    { value: 'preserve', label: 'Preserve Supplied Facts' },
                    { value: 'catalog', label: 'Catalog Content Only' }
                ]
            },
            {
                id: 'detailLevel', label: 'Detail level', value: 'standard',
                authoringModes: 'prompt',
                options: [
                    { value: 'concise', label: 'Concise' },
                    { value: 'standard', label: 'Standard' },
                    { value: 'detailed', label: 'Detailed' }
                ]
            },
            {
                id: 'encounterContent', label: 'Encounter', value: 'auto',
                authoringModes: 'json prompt',
                options: [
                    { value: 'auto', label: 'Auto' },
                    { value: 'include', label: 'Include' },
                    { value: 'omit', label: 'Omit' }
                ]
            },
            {
                id: 'conversationContent', label: 'Conversations', value: 'auto',
                authoringModes: 'json prompt',
                options: [
                    { value: 'auto', label: 'Auto' },
                    { value: 'include', label: 'Include' },
                    { value: 'omit', label: 'Omit' }
                ]
            },
            {
                id: 'rewardContent', label: 'Rewards', value: 'auto',
                authoringModes: 'json prompt',
                options: [
                    { value: 'auto', label: 'Auto' },
                    { value: 'include', label: 'Include' },
                    { value: 'omit', label: 'Omit' }
                ]
            }
        ],
        additionalContext: {
            id: 'additionalContext',
            label: 'Additional context',
            value: ''
        },
        images: [
            {
                fieldId: 'narrativeImage',
                checkboxId: 'narrativeImagePlaceholder',
                fieldLabel: 'Narrative Image',
                value: ctx.narrativeImagePath || '',
                checked: !!(ctx.narrativeImagePath || '')
            },
            {
                fieldId: 'characterImage',
                checkboxId: 'characterImagePlaceholder',
                fieldLabel: 'Character Image',
                value: ctx.narrativeCharacterImagePath || '',
                checked: !!(ctx.narrativeCharacterImagePath || '')
            }
        ]
    };
}

// Built from the geography vocabulary rather than restated. This was a second
// copy of the same four fields and their seed settings, and `manager-geography.js`
// already carries both -- `key` is what the payload calls the field, `setting` is
// what seeds it. One list, so a fifth field or a renamed setting cannot reach one
// of them and not the other.
const GEOGRAPHY_SETTING_KEYS = Object.fromEntries(
    GEOGRAPHY_FIELD_LIST.map(field => [field.key, field.setting]));

/**
 * Persist folder and geography from the import UI. Always mirrors whatever the GM entered
 * (no opt-in checkbox) so those fields pre-fill next time. Only fields present in the options
 * are written.
 * @param {Record<string, string|boolean>} promptOptions
 */
async function saveCampaignGeography(promptOptions = {}) {
    if (promptOptions.foldername != null) {
        await game.settings.set(MODULE.ID, 'defaultNarrativeFolder', String(promptOptions.foldername ?? ''));
    }
    for (const [field, settingKey] of Object.entries(GEOGRAPHY_SETTING_KEYS)) {
        if (promptOptions[field] != null) {
            await game.settings.set(MODULE.ID, settingKey, String(promptOptions[field] ?? ''));
        }
    }
}

/**
 * Persist narrative/character image paths from the import UI. Always mirrors whatever the GM
 * entered (no opt-in checkbox). Only writes a path when its field is present in the options.
 * @param {Record<string, string|boolean>} promptOptions
 */
async function saveCampaignImagePaths(promptOptions = {}) {
    if (promptOptions.narrativeImage != null) {
        await game.settings.set(
            MODULE.ID,
            'narrativeDefaultImagePath',
            String(promptOptions.narrativeImage ?? '')
        );
    }
    if (promptOptions.characterImage != null) {
        await game.settings.set(
            MODULE.ID,
            'narrativeDefaultCharacterImagePath',
            String(promptOptions.characterImage ?? '')
        );
    }
}

/**
 * @param {object} [geography]
 * @returns {string}
 */
function buildLocationPathHint(geography = {}) {
    const parts = ['realm', 'region', 'site', 'area']
        .map((k) => String(geography[k] ?? '').trim())
        .filter(Boolean);
    return parts.join(' > ');
}

/**
 * @param {string} prompt
 * @param {object} [options]
 * @param {object} [options.geography]
 * @param {string} [options.foldername]
 * @param {string} [options.foldername]
 * @param {boolean} [options.includeNarrativeImage]
 * @param {boolean} [options.includeCharacterImage]
 * @param {string} [options.narrativeImage]
 * @param {string} [options.characterImage]
 * @returns {string}
 */
export function applyAreaJournalGeography(prompt, options = {}) {
    const geography = options.geography ?? {};
    const context = CampaignManager.getPromptContext();
    const narrativeImage = options.includeNarrativeImage
        ? String(options.narrativeImage ?? context.narrativeImagePath ?? '')
        : '';
    const characterImage = options.includeCharacterImage
        ? String(options.characterImage ?? context.narrativeCharacterImagePath ?? '')
        : '';

    const replacements = [
        { placeholder: '[ADD-FOLDER-NAME-HERE]', value: options.foldername ?? context.narrativeFolder },
        { placeholder: '[ADD-REALM-HERE]', value: geography.realm ?? context.realm },
        { placeholder: '[ADD-REGION-HERE]', value: geography.region ?? context.region },
        { placeholder: '[ADD-SITE-HERE]', value: geography.site ?? context.site },
        { placeholder: '[ADD-AREA-HERE]', value: geography.area ?? context.area },
        { placeholder: '[ADD-SCENE-TITLE-HERE]', value: geography.scenetitle, allowEmpty: true },
        { placeholder: '[ADD-LOCATION-PATH-HERE]', value: buildLocationPathHint(geography) },
        { placeholder: '[ADD-NARRATIVE-IMAGE-PATH-HERE]', value: narrativeImage, allowEmpty: true },
        { placeholder: '[ADD-CHARACTER-IMAGE-PATH-HERE]', value: characterImage, allowEmpty: true },
        {
            placeholder: '[ADD-AREA-ADDITIONAL-CONTEXT-HERE]',
            value: options.additionalContext,
            allowEmpty: true
        },
        {
            placeholder: '[ADD-AREA-CONTEXT-HERE]',
            value: options.additionalContext,
            allowEmpty: true
        },
        {
            placeholder: '[ADD-AREA-GENERATION-DIRECTIVES-HERE]',
            value: buildAreaGenerationDirectives(options),
            allowEmpty: true
        }
    ];

    let result = prompt;
    for (const { placeholder, value, allowEmpty } of replacements) {
        if (value || allowEmpty) {
            result = result.split(placeholder).join(value ?? '');
        }
    }
    return result;
}

const AREA_GENERATION_OPTIONS = {
    sceneEmphasis: {
        default: 'auto',
        values: {
            auto: 'Scene emphasis: infer the most useful emphasis from the supplied context; do not force an optional block without evidence.',
            exploration: 'Scene emphasis: exploration. Prioritize navigable layout, interactive details, discoverable facts, clues, and meaningful environmental choices.',
            social: 'Scene emphasis: social. Prioritize a playable cast, motives, knowledge, rumors, wants, and conversational leverage.',
            combat: 'Scene emphasis: combat. Make the encounter runnable with clear participants, triggers, terrain implications, tactics, and special conditions.',
            mixed: 'Scene emphasis: mixed. Balance exploration, social interaction, and conflict while keeping each included element actionable.'
        }
    },
    contentHandling: {
        default: 'expand',
        values: {
            expand: 'Content handling: expand freely within the supplied campaign facts. Invent cohesive supporting details, NPCs, items, clues, and complications when they improve play.',
            preserve: 'Content handling: preserve supplied facts. Treat pasted/source material as authoritative; organize and clarify it, but add only conservative connective detail and never replace established facts.',
            catalog: 'Content handling: catalog content only for linkable Actors and Items. Use exact names from the appended selected catalogs; do not invent named Actors or Items. Non-linkable scenery and prose details may still be created.'
        }
    },
    detailLevel: {
        default: 'standard',
        values: {
            concise: 'Detail level: concise. Produce a lean table-ready scene with short read-aloud text and only the most actionable entries.',
            standard: 'Detail level: standard. Provide enough material to run the scene comfortably without padding or novel-like prose.',
            detailed: 'Detail level: detailed. Provide robust alternatives, clues, motivations, and operational detail, but preserve fast scanning during play.'
        }
    },
    encounterContent: {
        default: 'auto',
        values: {
            auto: 'Encounter block: include only when the context supports a runnable conflict or hazard.',
            include: 'Encounter block: REQUIRED. Include blocks.encounter with a runnable overview, tactics, triggers, and special conditions as applicable.',
            omit: 'Encounter block: OMIT blocks.encounter entirely, even if conflict is mentioned; retain only non-encounter context elsewhere when useful.'
        }
    },
    conversationContent: {
        default: 'auto',
        values: {
            auto: 'Conversations block: include only when specific people meaningfully participate in the scene.',
            include: 'Conversations block: REQUIRED. Include at least one playable individual with a personal name or diegetic handle and useful knowledge, hearsay, and wants.',
            omit: 'Conversations block: OMIT blocks.conversations entirely; anonymous population may remain environmental prose.'
        }
    },
    rewardContent: {
        default: 'auto',
        values: {
            auto: 'Rewards: include blocks.preparation.rewards only when the context supports treasure, payment, clues-as-rewards, or other meaningful gains.',
            include: 'Rewards: REQUIRED. Include at least one context-appropriate reward entry; use exact catalog Item names for linkable items.',
            omit: 'Rewards: omit the rewards field entirely; do not emit an empty array or filler reward.'
        }
    }
};

/**
 * Convert stable Area generation options into explicit prompt directives. This is shared by
 * the Foundry window and future API/tool callers of buildJournalImportPrompt().
 * @param {object} [options]
 * @returns {string}
 */
export function buildAreaGenerationDirectives(options = {}) {
    const lines = [];
    for (const [key, config] of Object.entries(AREA_GENERATION_OPTIONS)) {
        const value = String(options[key] ?? config.default).trim().toLowerCase();
        const directive = config.values[value];
        if (!directive) {
            throw new Error(`Unsupported Area prompt option ${key}="${options[key]}"`);
        }
        lines.push(`- ${directive}`);
    }
    return lines.join('\n');
}

/**
 * The catalog sections a declared profile asked for, built from the SAME checkboxes and the SAME
 * list functions Area Narrative uses, so the two cannot disagree about what a catalog is.
 *
 * `promptCatalogs` names which catalogs the profile wants (`actors`, `items`); which compendiums
 * feed them is the GM's choice in the checkboxes, which come from the Compendium Mapping.
 *
 * @param {object|null} declaration
 * @param {Record<string, string|boolean>} promptOptions
 * @param {(message: string) => void} [onProgress]
 * @returns {Promise<string[]>}
 */
async function buildDeclaredCatalogSections(declaration, promptOptions = {}, onProgress) {
    const NEWLINE = '\n';
    const wanted = declaration?.promptCatalogs ?? [];
    if (!wanted.length) return [];
    await saveJournalPromptSelections(promptOptions);

    const frame = (title, body) => [
        '========================================',
        `AVAILABLE ${title} -- USE THESE EXACT NAMES`,
        '========================================',
        '',
        'Where a field asks for the name of one of these, choose it from the list exactly as written.',
        'Do not invent a name that is not listed.',
        '',
        body
    ].join(NEWLINE);

    const sections = [];
    for (const catalog of wanted) {
        const isItems = catalog === 'items';
        const ids = collectSelectedCompendiumIds(
            promptOptions, isItems ? COMPENDIUM_ITEM_CHECKBOX_PREFIX : COMPENDIUM_ACTOR_CHECKBOX_PREFIX);
        const packs = ids.length
            ? await (isItems ? getCompendiumItemsList : getCompendiumActorsList)(ids, onProgress)
            : '';
        const world = (isItems ? promptOptions.worldItems : promptOptions.worldActors)
            ? (isItems ? getWorldItemsList() : getWorldActorsList())
            : '';
        const body = [packs, world ? `WORLD${NEWLINE}${world}` : ''].filter(Boolean).join(NEWLINE + NEWLINE);
        if (body) sections.push(frame(isItems ? 'ITEMS' : 'ACTORS', body));
    }
    return sections;
}

/**
 * @param {string} prompt
 * @param {object} catalogOptions
 * @returns {Promise<string>}
 */
async function applyAreaCatalogSections(prompt, catalogOptions) {
    let result = prompt;

    if (catalogOptions.actorCompendiumIds?.length) {
        const list = await getCompendiumActorsList(catalogOptions.actorCompendiumIds, catalogOptions.onProgress);
        result = result.replace('[ADD-COMPENDIUM-ACTORS-HERE]', list);
    } else {
        result = result.replace(CATALOG_SECTION_ACTORS, '');
    }

    if (catalogOptions.itemCompendiumIds?.length) {
        const list = await getCompendiumItemsList(catalogOptions.itemCompendiumIds, catalogOptions.onProgress);
        result = result.replace('[ADD-COMPENDIUM-ITEMS-HERE]', list);
    } else {
        result = result.replace(CATALOG_SECTION_ITEMS, '');
    }

    if (catalogOptions.includeWorldActors) {
        const list = getWorldActorsList();
        result = result.replace('[ADD-WORLD-ACTORS-HERE]', list);
    } else {
        result = result.replace(CATALOG_SECTION_WORLD_ACTORS, '');
    }

    if (catalogOptions.includeWorldItems) {
        const list = getWorldItemsList();
        result = result.replace('[ADD-WORLD-ITEMS-HERE]', list);
    } else {
        result = result.replace(CATALOG_SECTION_WORLD_ITEMS, '');
    }

    return result;
}

/**
 * @param {string} profileKey
 * @param {object} [options]
 * @param {string[]} [options.actorCompendiumIds] - actor pack ids to embed; omit for all configured
 * @param {string[]} [options.itemCompendiumIds] - item pack ids to embed; omit for all configured
 * @param {boolean} [options.includeWorldActors]
 * @param {boolean} [options.includeWorldItems]
 * @param {object} [options.geography]
 * @returns {Promise<string>}
 */
/**
 * Image-only prompt (shared visual core + illustration or portrait profile).
 * @param {'illustration'|'portrait'} bucket
 * @param {Record<string, string|boolean>} [promptOptions] — portrait facet values when bucket is portrait
 * @returns {Promise<string>}
 */
export async function buildJournalVisualPrompt(bucket, promptOptions = {}) {
    const key = String(bucket || '').toLowerCase();
    const files = JOURNAL_VISUAL_PROMPT_COMPOSE[key];
    if (!files?.length) {
        throw new Error(`Unknown journal visual prompt bucket: ${bucket}`);
    }
    const parts = await Promise.all(files.map((f) => fetchPromptText(f)));
    let composed = composePrompt(parts);
    if (key === 'illustration') {
        composed = applyIllustrationPromptPlaceholders(composed, promptOptions);
    } else if (key === 'portrait') {
        composed = applyPortraitPromptPlaceholders(composed, promptOptions);
        composed = (
            '========================================\n'
            + 'GENERATE ONE NPC PORTRAIT NOW\n'
            + '========================================\n\n'
            + 'Use your image-generation tool. Apply PREFILLED FACETS and STYLE RULES below. '
            + 'Do not render prompt text inside the image.\n\n'
            + '--------------------------------\n'
            + 'PORTRAIT REFERENCE (below)\n'
            + '--------------------------------\n\n'
        ) + composed;
    }
    return composed;
}

/**
 * Narrative JSON prompt (core + import profile). Does not include image-generation rules.
 * @param {string} profileKey
 * @param {object} [options]
 * @returns {Promise<string>}
 */
export async function buildJournalImportPrompt(profileKey, options = {}) {
    const key = String(profileKey || 'area').toLowerCase();
    const core = await fetchPromptText(JOURNAL_PROMPT_CORE);
    const parts = [core];

    const profileFile = JOURNAL_PROMPT_PROFILES[key];
    if (profileFile) {
        parts.push(await fetchPromptText(profileFile));
    }

    let composed = composePrompt(parts);
    composed = await applyCampaignPlaceholders(composed);

    if (key !== 'area') {
        return composed;
    }

    composed = applyAreaJournalGeography(composed, {
        geography: options.geography ?? {},
        additionalContext: options.additionalContext ?? '',
        foldername: options.foldername,
        includeNarrativeImage: options.includeNarrativeImage,
        includeCharacterImage: options.includeCharacterImage,
        narrativeImage: options.narrativeImage,
        characterImage: options.characterImage,
        sceneEmphasis: options.sceneEmphasis,
        contentHandling: options.contentHandling,
        detailLevel: options.detailLevel,
        encounterContent: options.encounterContent,
        conversationContent: options.conversationContent,
        rewardContent: options.rewardContent
    });
    // Default to all configured compendiums when the caller doesn't specify a subset,
    // preserving the prior "include everything" behavior.
    const actorCompendiumIds = Array.isArray(options.actorCompendiumIds)
        ? options.actorCompendiumIds
        : getConfiguredActorCompendiums().map((comp) => comp.id);
    const itemCompendiumIds = Array.isArray(options.itemCompendiumIds)
        ? options.itemCompendiumIds
        : getConfiguredItemCompendiums().map((comp) => comp.id);
    composed = await applyAreaCatalogSections(composed, {
        actorCompendiumIds,
        itemCompendiumIds,
        includeWorldActors: options.includeWorldActors ?? false,
        includeWorldItems: options.includeWorldItems ?? false,
        onProgress: options.onProgress
    });

    for (const placeholder of [
        '[ADD-COMPENDIUM-ACTORS-HERE]',
        '[ADD-COMPENDIUM-ITEMS-HERE]',
        '[ADD-WORLD-ACTORS-HERE]',
        '[ADD-WORLD-ITEMS-HERE]'
    ]) {
        composed = composed.split(placeholder).join('');
    }

    return composed;
}

async function fetchLegacyPromptText(filename) {
    const path = `modules/${MODULE.ID}/prompts/${filename}`;
    const res = await fetch(path);
    if (!res.ok) {
        throw new Error(`Failed to load prompt: ${filename}`);
    }
    return res.text();
}

async function getEncounterTemplateWithDefaults(encounterTemplate) {
    const context = CampaignManager.getPromptContext();
    const settings = [
        { placeholder: '[ADD-CAMPAIGN-NAME-HERE]', value: context.campaignName },
        { placeholder: '[ADD-RULES-VERSION-HERE]', value: context.rulesVersion },
        { placeholder: '[ADD-RULEBOOKS-HERE]', value: context.rulebooks },
        { placeholder: '[ADD-PARTY-NAME-HERE]', value: context.partyName },
        { placeholder: '[ADD-PARTY-SIZE-HERE]', value: context.partySize },
        { placeholder: '[ADD-PARTY-LEVEL-HERE]', value: context.partyLevel },
        { placeholder: '[ADD-PARTY-MAKEUP-HERE]', value: context.partyMakeup },
        { placeholder: '[ADD-PARTY-CLASSES-HERE]', value: context.partyClasses },
        { placeholder: '[ADD-FOLDER-NAME-HERE]', value: context.encounterFolder },
        { placeholder: '[ADD-REGION-HERE]', value: context.region },
        { placeholder: '[ADD-AREA-HERE]', value: context.area },
        { placeholder: '[ADD-SITE-HERE]', value: context.site },
        { placeholder: '[ADD-REALM-HERE]', value: context.realm },
        { placeholder: '[ADD-IMAGE-PATH-HERE]', value: context.encounterCardImage }
    ];
    let result = encounterTemplate;
    for (const { placeholder, value: initialValue } of settings) {
        let value = initialValue;
        if (placeholder === '[ADD-IMAGE-PATH-HERE]' && value === 'custom') {
            value = context.encounterImagePath;
        }
        if (!value) continue;
        result = result.split(placeholder).join(value);
    }
    return result;
}

/**
 * @param {string} prompt
 * @param {Record<string, string|boolean>} [options]
 * @returns {string}
 */
export function applyLocationPromptPlaceholders(prompt, options = {}) {
    const ctx = CampaignManager.getPromptContext();
    const pick = (key, fallbackKey) => {
        const v = String(options[key] ?? '').trim();
        if (v) return v;
        if (fallbackKey) return String(ctx[fallbackKey] ?? '').trim();
        return '';
    };

    const replacements = [
        { placeholder: '[ADD-LOCATION-FOLDER-HERE]', value: options.locationFoldername ?? 'Libraries' },
        { placeholder: '[ADD-LOCATION-JOURNAL-HERE]', value: options.locationJournalname ?? 'Locations' },
        { placeholder: '[ADD-LOCATION-TITLE-HERE]', value: options.locationTitle },
        { placeholder: '[ADD-LOCATION-REALM-HERE]', value: pick('realm', 'realm') },
        { placeholder: '[ADD-LOCATION-REGION-HERE]', value: pick('region', 'region') },
        { placeholder: '[ADD-LOCATION-SITE-HERE]', value: pick('site', 'site') },
        { placeholder: '[ADD-LOCATION-AREA-HERE]', value: pick('area', 'area') },
        {
            placeholder: '[ADD-LOCATION-IMAGE-HERE]',
            value: options.locationimage || 'None (generate with Illustration Image, then paste path)'
        },
        {
            placeholder: '[ADD-LOCATION-ADDITIONAL-CONTEXT-HERE]',
            value: options.additionalContext,
            allowEmpty: true
        },
        {
            placeholder: '[ADD-LOCATION-CONTEXT-HERE]',
            value: options.additionalContext,
            allowEmpty: true
        }
    ];

    let result = String(prompt ?? '');
    for (const { placeholder, value, allowEmpty } of replacements) {
        const text = String(value ?? '').trim();
        if (text || allowEmpty) {
            result = result.split(placeholder).join(text);
        } else {
            result = result.split(placeholder).join('(not specified)');
        }
    }
    return result;
}

/**
 * @param {Record<string, string|boolean>} [promptOptions]
 * @returns {Promise<string>}
 */
export async function buildLocationImportPrompt(promptOptions = {}) {
    let composed = await fetchPromptText(JOURNAL_PROMPT_LOCATION);
    composed = applyLocationPromptPlaceholders(composed, promptOptions);
    return applyCampaignPlaceholders(composed);
}

function _areaTemplateData(options = {}) {
    const ctx = CampaignManager.getPromptContext();
    const pick = (key, fallback = '') => String(options[key] ?? fallback ?? '').trim();
    const geography = {
        realm: pick('realm', ctx.realm), region: pick('region', ctx.region),
        site: pick('site', ctx.site), area: pick('area', ctx.area),
        scenetitle: pick('scenetitle')
    };
    const title = geography.area || geography.scenetitle;
    const narrativeImage = options.narrativeImagePlaceholder
        ? pick('narrativeImage', ctx.narrativeImagePath)
        : '';
    const blocks = {
        preparation: { purpose: [], actors: [], gmnotes: [] },
        area: {
            title,
            narrative: { description: '', layout: '', atmosphere: '' },
            narrativecard: { title, description: '', imagetitle: '', image: narrativeImage },
            interactivedetails: [],
            discoverablefacts: []
        }
    };
    if (String(options.rewardContent || 'auto') !== 'omit') blocks.preparation.rewards = [];
    if (String(options.encounterContent || 'auto') === 'include') {
        blocks.encounter = { overview: '', tactics: [], triggers: [], specialconditions: [] };
    }
    if (String(options.conversationContent || 'auto') === 'include') {
        const characterImage = options.characterImagePlaceholder
            ? pick('characterImage', ctx.narrativeCharacterImagePath)
            : '';
        blocks.conversations = [{
            name: '', keycharacter: true,
            narrativecard: { title: '', description: '', imagetitle: '', image: characterImage },
            snapshot: [], theyknow: [], theyveheard: [], theywant: []
        }];
    }
    return {
        journaltype: 'area',
        foldername: pick('foldername', ctx.narrativeFolder),
        realm: geography.realm, region: geography.region, site: geography.site, area: geography.area,
        breadcrumb: buildLocationPathHint(geography),
        scenetitle: geography.scenetitle,
        blocks
    };
}

function _locationTemplateData(options = {}) {
    const ctx = CampaignManager.getPromptContext();
    const pick = (key, fallback = '') => String(options[key] ?? fallback ?? '').trim();
    return {
        journaltype: 'location',
        foldername: pick('locationFoldername', 'Libraries'),
        journalname: pick('locationJournalname', 'Locations'),
        title: pick('locationTitle'),
        realm: pick('realm', ctx.realm), region: pick('region', ctx.region),
        site: pick('site', ctx.site), area: pick('area', ctx.area),
        locationimage: pick('locationimage'),
        cardimagetitle: '', carddescriptionprimary: '', carddescriptionsecondary: '',
        introduction: '', geography: '', government: '', trade: '', culture: '',
        religion: '', history: '', notablelocations: ''
    };
}

export async function buildJournalJsonTemplate(templateKey, options = {}) {
    const key = String(templateKey || 'area').toLowerCase();
    if (key === 'area') return JSON.stringify(_areaTemplateData(options), null, 2);
    if (key === 'location') return JSON.stringify(_locationTemplateData(options), null, 2);
    throw new Error(`JSON Template is not available for Journal profile "${templateKey}"`);
}

export async function buildJournalAuthoringGuide(templateKey, options = {}) {
    const key = String(templateKey || 'area').toLowerCase();
    const json = await buildJournalJsonTemplate(key, options);
    const guidance = key === 'area'
        ? `Area is one playable scene, not a setting encyclopedia. blocks.area is required.\n- blocks.area.title is the clean heading; scenetitle may include an ordering prefix.\n- narrative has exactly description, layout, and atmosphere.\n- preparation arrays use strings. actors/rewards use "Exact Name - short blurb" when linkable.\n- conversations entries represent named individuals, never bare roles such as Guard or Commoner.\n- encounter and conversations are included only when selected. Auto starts without those optional blocks for manual authoring.\n- Empty optional block keys may be deleted before import. narrativecard.image paths must be Foundry-relative paths.`
        : `Location is an encyclopedia entry, not a playable Area scene.\n- title is the location name; journalname is the containing Journal entry.\n- carddescriptionprimary is a short introduction. carddescriptionsecondary may use a simple HTML list.\n- introduction, geography, government, trade, culture, religion, history, and notablelocations are factual reference sections.\n- locationimage is a Foundry-relative path or may remain empty until art is available.`;
    return `BLACKSMITH ${key.toUpperCase()} JOURNAL JSON AUTHORING GUIDE

The JSON block below is a valid starter template. Edit it, then copy only the JSON into Blacksmith's Import JSON tab. Do not put comments inside JSON.

Profile guidance
- ${guidance}

Validation reminders
- Keep journaltype exactly "${key}".
- Keep arrays, objects, booleans, and numbers as their existing JSON types.
- Use straight quotes, no trailing commas, and no duplicate keys.
- Use only documented block/field names; a visually reasonable alternate schema will not import correctly.

JSON TEMPLATE

\`\`\`json
${json}
\`\`\`
`;
}

/**
 * Build the prompt text for a journal import template. The window decides how to
 * deliver it (copy to clipboard or save as a text file).
 * @param {string} templateKey
 * @param {Record<string, string|boolean>} [promptOptions]
 * @param {(message: string) => void} [onProgress] - status callback while scanning compendiums
 * @returns {Promise<string>}
 */
async function buildJournalPrompt(templateKey, promptOptions = {}, onProgress) {
    const type = String(templateKey || 'area').toLowerCase();

    if (type === 'illustration') {
        return buildJournalVisualPrompt('illustration', promptOptions);
    }
    if (type === 'portrait') {
        return buildJournalVisualPrompt('portrait', promptOptions);
    }

    if (type === 'encounter') {
        const raw = await fetchLegacyPromptText('prompt-encounter.txt');
        return getEncounterTemplateWithDefaults(raw);
    }
    if (type === 'location') {
        await saveCampaignGeography(promptOptions);
        return buildLocationImportPrompt(promptOptions);
    }

    // A DECLARED PROFILE WITH NO AUTHORED PROMPT DERIVES ONE. Ordering is the whole
    // of it: `area`, `encounter` and `location` are declared too, and each has an
    // authored prompt carrying framing, campaign context and worked negative examples
    // that a declaration does not describe. They are handled above, so reaching here
    // means the key names a profile some module registered and Blacksmith has no
    // authored text for -- a satellite's, every time.
    //
    // Until now there was no branch at all. Every declared satellite profile fell
    // through to the line below and was handed the AREA prompt: `journaltype: "area"`,
    // the area schema lock, narrative cards, conversations. A Bibliosoph user asked for
    // a Critical Hit prompt and got a prompt for a place. The import path resolved the
    // declaration correctly the whole time, which is what made it invisible -- the
    // profiles registered, validated, rendered their `promptFields` and imported, and
    // only the text in the middle was for something else.
    // LOOKED UP BY THE KEY AS GIVEN, then by the lowercased one. `type` is folded to
    // lower case for the four literal comparisons above, which is right for them and
    // wrong here: a profile id is case-sensitive in the registry, so folding it first
    // means any profile whose id carries a capital can never be routed and lands on the
    // error below instead. No shipped profile is affected -- every id is lower case --
    // which is exactly what would have let it sit until a satellite chose `Critical`.
    const profileKey = String(templateKey ?? '');
    const declared = getDeclaration(JOURNAL_JSON_IMPORT_KIND_ID, profileKey)
        ? profileKey
        : (getDeclaration(JOURNAL_JSON_IMPORT_KIND_ID, type) ? type : null);
    if (type !== 'area' && declared) {
        // A profile that asked for catalogs gets the same lists Area embeds, from the same
        // checkboxes, and the selection is remembered the same way.
        const catalogSections = await buildDeclaredCatalogSections(
            getDeclaration(JOURNAL_JSON_IMPORT_KIND_ID, declared), promptOptions, onProgress);
        return buildPromptSchemaText(JOURNAL_JSON_IMPORT_KIND_ID, declared, { ...promptOptions, catalogSections });
    }

    // AN UNRECOGNISED KEY IS AN ERROR, not an area prompt. Defaulting made an unhandled
    // profile produce a confidently wrong prompt rather than a complaint, and the author
    // then wrote a payload against a schema they never chose and watched it fail import
    // for reasons nothing explained. The default was load-bearing for exactly one key.
    if (type !== 'area') {
        throw new Error(`No prompt is available for journal template "${type}". `
            + `It is neither a built-in journal template nor a registered profile.`);
    }

    await saveCampaignGeography(promptOptions);
    await saveCampaignImagePaths(promptOptions);
    await saveJournalPromptSelections(promptOptions);

    const prompt = await buildJournalImportPrompt('area', {
        actorCompendiumIds: collectSelectedCompendiumIds(promptOptions, COMPENDIUM_ACTOR_CHECKBOX_PREFIX),
        itemCompendiumIds: collectSelectedCompendiumIds(promptOptions, COMPENDIUM_ITEM_CHECKBOX_PREFIX),
        includeWorldActors: !!promptOptions.worldActors,
        includeWorldItems: !!promptOptions.worldItems,
        foldername: promptOptions.foldername ?? '',
        includeNarrativeImage: !!promptOptions.narrativeImagePlaceholder,
        includeCharacterImage: !!promptOptions.characterImagePlaceholder,
        narrativeImage: promptOptions.narrativeImage ?? '',
        characterImage: promptOptions.characterImage ?? '',
        geography: {
            realm: promptOptions.realm ?? '',
            region: promptOptions.region ?? '',
            site: promptOptions.site ?? '',
            area: promptOptions.area ?? '',
            scenetitle: promptOptions.scenetitle ?? ''
        },
        additionalContext: promptOptions.additionalContext ?? '',
        sceneEmphasis: promptOptions.sceneEmphasis ?? 'auto',
        contentHandling: promptOptions.contentHandling ?? 'expand',
        detailLevel: promptOptions.detailLevel ?? 'standard',
        encounterContent: promptOptions.encounterContent ?? 'auto',
        conversationContent: promptOptions.conversationContent ?? 'auto',
        rewardContent: promptOptions.rewardContent ?? 'auto',
        onProgress
    });
    return prompt;
}

/**
 * Every profile a payload could name, declared or legacy.
 *
 * Listed in the error rather than left to be guessed: an author who omits
 * `journaltype` is told what they left out and, without this, nothing about what
 * to put there -- and a module that has just registered a profile has no way to
 * discover that the payload must name it. The first satellite to register one hit
 * exactly that, and the message it got named a field it had never heard of.
 * @returns {string[]}
 */
function knownJournalProfiles() {
    const declared = getDeclarationsForKind(JOURNAL_JSON_IMPORT_KIND_ID).map(one => one.id);
    return declared.sort();
}

function validateJournalEntry(journalData) {
    const journalType = String(journalData?.journaltype || '').trim().toUpperCase();
    if (!journalType) {
        throw new Error(`Missing 'journaltype' field in JSON data. `
            + `Set it to one of: ${knownJournalProfiles().join(', ')}.`);
    }
    if (journalType === 'NARRATIVE') {
        throw new Error('Legacy narrative import is not supported. Use journaltype "area" with blocks.*.');
    }

    // A DECLARED profile never reaches this function: both entry points resolve the
    // declaration first and return. So arriving here NAMING one means the payload was
    // fine and the declaration did not resolve -- registration threw, the owning
    // module failed to load, or its load order put it after this. Saying so is the
    // difference between a one-line diagnosis and an afternoon spent on the payload.
    const registered = knownJournalProfiles();
    if (registered.includes(journalType.toLowerCase())) {
        throw new Error(`"${journalData.journaltype}" is a registered profile, but its declaration `
            + `did not resolve. The module registering it may have failed to load.`);
    }

    // Gated on the REGISTRY, never on a literal list. The message already read the
    // registry while the check read a hardcoded array, so the two could disagree --
    // and did: a payload naming a registered profile produced "Unsupported journaltype
    // \"injury\". Known profiles: injury.", an error naming the thing it refused as the
    // thing it accepts. A literal here is also a third place the profile list lives,
    // and it went stale the moment the injury entry was removed.
    throw new Error(`Unsupported journaltype "${journalData.journaltype}". `
        + `Known profiles: ${registered.join(', ')}.`);
}

/**
 * The declared profile for an entry, or null to fall back to the parser.
 *
 * The payload names its own profile in `journaltype`, which it always has, so
 * unlike Item and Roll Table there is nothing to infer.
 * @param {object} entry
 * @returns {object|null}
 */
function declaredProfileFor(entry) {
    const profile = String(entry?.journaltype ?? '').trim().toLowerCase();
    return profile ? (getDeclaration(JOURNAL_JSON_IMPORT_KIND_ID, profile) ?? null) : null;
}

/**
 * Carry a structured issue on a thrown Error, so a failure reaches the result
 * screen naming the field rather than as a blanket validation failure.
 * @param {object} issue
 * @returns {Error}
 */
function errorFromIssue(issue) {
    const error = new Error(issue.message);
    error.code = issue.code;
    error.path = issue.path;
    error.details = issue.details;
    return error;
}

async function importJournalEntry(journalData) {
    const declaration = declaredProfileFor(journalData);
    if (declaration) {
        const outcome = await validateEntryDeep(JOURNAL_JSON_IMPORT_KIND_ID, declaration.id, journalData);
        if (outcome.errors.length) throw errorFromIssue(outcome.errors[0]);
        // The declaration says what the page SAYS; the destination says where it
        // goes. One find-or-create for every profile, rather than the four that
        // disagreed -- see utility-journal-destination.js for what each did.
        //
        // A profile whose documentName is JournalEntryPage built a PAGE, not an
        // entry, so it is wrapped in the entry its `containerNameFrom` field names.
        // That is the satellite shape: the entry is a category and each page is one
        // record filed under it -- Bibliosoph's injuries are the first, where the
        // entry is a damage type and the page is one injury.
        const data = outcome.data;

        // WHERE IT FILES. A profile may declare its folder as a constant or name the
        // field carrying it; failing both, the historical convention applies -- a field
        // literally named `foldername`, which is how Blacksmith's own three profiles
        // and the import dialog supply it.
        //
        // The convention is kept because the dialog writes that key and a payload
        // authored from any shipped template carries it. It is the FALLBACK rather than
        // the rule because a convention cannot be checked: the first consumer to declare
        // a journal profile did not know the key existed, and every page they imported
        // landed at the world root while the import reported success.
        const folderName = declaration.document?.folderName
            ?? (declaration.document?.folderNameFrom
                ? journalData?.[declaration.document.folderNameFrom]
                : journalData.foldername);

        if (String(declaration.document?.documentName ?? '') === 'JournalEntryPage') {
            const document = declaration.document;
            // A CONSTANT container short-circuits everything below: there is no field
            // to read, no value to map, and nothing to transform.
            if (document.containerName !== undefined) {
                return await upsertJournalEntry(
                    { name: document.containerName, pages: [outcome.data] },
                    { folderName });
            }
            const container = String(journalData?.[document.containerNameFrom] ?? '').trim();
            if (!container) {
                throw errorFromIssue(issue('REQUIRED_FIELD_MISSING',
                    declaration.document.containerNameFrom,
                    `${declaration.document.containerNameFrom} names the journal this page is filed `
                    + `into and cannot be blank.`));
            }
            // Untransformed unless the profile names a transform. The container value
            // is the owning module's vocabulary, and only that module knows whether the
            // entry it has to match is spelled the same way -- Bibliosoph's page carries
            // the lowercase enum `fire` while the journal their picker looks for is
            // `Fire`, so an untransformed default would have produced two journals per
            // category. Declared by them, and through the same named-transform
            // vocabulary a field uses rather than a mechanism of its own.
            // A MAP is a lookup the module owns; an unmapped value is an error rather
            // than a page filed under its raw value, because the raw value is not a
            // journal name in any module that needs a map at all.
            if (document.containerNameMap) {
                const mapped = document.containerNameMap[container];
                if (mapped === undefined) {
                    throw errorFromIssue(issue('VALUE_NOT_ALLOWED', document.containerNameFrom,
                        `"${container}" has no container mapped to it.`,
                        { allowed: Object.keys(document.containerNameMap), actual: container }));
                }
                return await upsertJournalEntry({ name: mapped, pages: [outcome.data] },
                    { folderName });
            }

            const nameTransform = document.containerNameTransform;
            let name = container;
            if (nameTransform) {
                const { applyTransform } = await import('./manager-declaration-transforms.js');
                name = await applyTransform(nameTransform, container, { declaration });
            }
            return await upsertJournalEntry({ name, pages: [data] },
                { folderName });
        }
        return await upsertJournalEntry(data, { folderName });
    }

    validateJournalEntry(journalData);
    const journalType = String(journalData.journaltype).trim().toUpperCase();
    return createJournalEntry(journalData);
}

const journalJsonImportKind = {
    id: JOURNAL_JSON_IMPORT_KIND_ID,
    gmOnly: true,
    buttonHtml: '<i class="fa-solid fa-masks-theater"></i> Import',
    idSuffix: 'journal',
    windowTitle: 'Import JSON',
    headerTitle: 'Import Journal',
    windowIcon: 'fa-solid fa-masks-theater',
    position: { width: 920, height: 720 },
    templateOptions: [
        { value: 'area', label: 'Area Narrative', authoringModes: 'json prompt' },
        { value: 'illustration', label: 'Illustration Image', authoringModes: 'prompt' },
        { value: 'location', label: 'Location Narrative', authoringModes: 'json prompt' },
        { value: 'encounter', label: 'Encounter (Legacy)', authoringModes: 'prompt' }
    ],
    get promptCheckboxes() {
        return getJournalPromptCheckboxes();
    },
    get promptFields() {
        return getJournalImagePromptFields();
    },
    get journalAreaUi() {
        return getJournalAreaImportUi();
    },
    get journalLocationUi() {
        return getJournalLocationImportUi();
    },
    onBuildPrompt: buildJournalPrompt,
    onBuildJsonTemplate: buildJournalJsonTemplate,
    onBuildAuthoringGuide: buildJournalAuthoringGuide,
    onProfileName: (entry) => entry?.journaltype || '',
    // Validate and Import must ask the SAME reader. Routing construction to the
    // declaration while leaving validation on the parser produced exactly the
    // failure `validateEntryDeep` exists to prevent: Validate reported success and
    // Import then failed on a field the parser never checked, which is the worst
    // moment for an author to learn it.
    onValidateEntry: async (entry) => {
        const declaration = declaredProfileFor(entry);
        if (declaration) {
            const outcome = await validateEntryDeep(JOURNAL_JSON_IMPORT_KIND_ID, declaration.id, entry);
            if (outcome.errors.length) throw errorFromIssue(outcome.errors[0]);
            return { validationWarnings: outcome.warnings.map(warning => warning.message) };
        }
        return validateJournalEntry(entry);
    },
    onImportEntry: async (entry) => importJournalEntry(entry)
};

registerJsonImportKind(journalJsonImportKind);
