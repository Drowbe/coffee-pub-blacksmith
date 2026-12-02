import { MODULE } from './const.js';
import { GeographyManager } from './manager-geography.js';
import { getSettingSafely } from './api-core.js';
import { actor as primaryPartyActor } from './api-party.js';

/**
 * Embedded class Items are the canonical source of a character's classes/levels in modern
 * dnd5e (the derived `system.classes` shape varies by version). Returns [] for actors with
 * no class items (e.g. NPCs).
 * @param {object} actor
 * @returns {object[]}
 */
function getClassItems(actor) {
    const items = actor?.items;
    if (!items) return [];
    const list = typeof items.filter === 'function' ? items.filter(i => i?.type === 'class') : [];
    return Array.isArray(list) ? list : [];
}

function getActorLevel(actor) {
    const classItems = getClassItems(actor);
    if (classItems.length > 0) {
        const total = classItems.reduce((sum, item) => sum + Number(item?.system?.levels ?? 0), 0);
        if (total > 0) return total;
    }
    const system = actor?.system ?? {};
    const classEntries = Object.values(system.classes ?? {});
    if (classEntries.length > 0) {
        const total = classEntries.reduce((sum, cls) => sum + Number(cls?.levels ?? 0), 0);
        if (total > 0) return total;
    }
    const detailLevel = Number(system.details?.level ?? system.attributes?.level ?? 0);
    return Number.isFinite(detailLevel) && detailLevel > 0 ? detailLevel : null;
}

function getActorClasses(actor) {
    const classItems = getClassItems(actor);
    if (classItems.length > 0) {
        return classItems.map(item => item?.name || '').filter(Boolean);
    }
    const system = actor?.system ?? {};
    const classEntries = Object.values(system.classes ?? {});
    if (classEntries.length > 0) {
        return classEntries
            .map(cls => cls?.name || cls?.label || cls?.identifier || '')
            .filter(Boolean);
    }
    const fallback = system.details?.class ?? system.details?.archetype ?? '';
    return fallback ? [fallback] : [];
}

function getSelectedRulebookIds() {
    const configuredCount = getSettingSafely(MODULE.ID, 'numRulebooks', 0) ?? 0;
    const ids = [];
    for (let i = 1; i <= configuredCount; i++) {
        const id = getSettingSafely(MODULE.ID, `rulebookCompendium${i}`, 'none');
        if (id && id !== 'none') ids.push(id);
    }
    return ids;
}

function getSelectedPartyActorIds() {
    const configuredSize = getSettingSafely(MODULE.ID, 'defaultPartySize', 0) ?? 0;
    const ids = [];
    for (let i = 1; i <= configuredSize; i++) {
        const id = getSettingSafely(MODULE.ID, `partyMember${i}`, 'none');
        if (id && id !== 'none') ids.push(id);
    }
    return ids;
}

export class CampaignManager {
    static initialize() {
        return true;
    }

    static getCore() {
        const customRulebooks = getSettingSafely(MODULE.ID, 'defaultRulebooks', '') || '';
        const selectedRulebookIds = getSelectedRulebookIds();
        const compendiums = selectedRulebookIds
            .map(id => game.packs.get(id))
            .filter(Boolean)
            .map(pack => {
                const packageLabel = pack.metadata.packageLabel || pack.metadata.package || pack.metadata.packageName || '';
                const label = packageLabel ? `${packageLabel}: ${pack.metadata.label}` : pack.metadata.label;
                return {
                    id: pack.metadata.id,
                    label,
                    package: packageLabel,
                    type: pack.metadata.type
                };
            });

        return {
            name: getSettingSafely(MODULE.ID, 'defaultCampaignName', '') || '',
            rulesVersion: getSettingSafely(MODULE.ID, 'rulesVersion', '2024') || '2024',
            customRulebooks,
            rulebooks: {
                configuredCount: getSettingSafely(MODULE.ID, 'numRulebooks', 0) ?? 0,
                compendiums
            }
        };
    }

    /**
     * Campaign geography, resolved for a scene when one is given.
     *
     * A scene's own flag wins field by field; the four world settings are the seed
     * for anything it does not set. Called with no scene the world settings are the
     * whole answer, which is what every caller predating the scene flag expects.
     *
     * @param {Scene|null} [scene]
     */
    static getGeography(scene = null) {
        return GeographyManager.getGeography(scene);
    }

    /** Everything Blacksmith knows about a scene as a place. @see manager-geography.js */
    static getSceneContext(scene = null) {
        return GeographyManager.getSceneContext(scene);
    }

    /**
     * The party, as campaign context.
     *
     * When the world has a dnd5e primary party (a group actor), it is the source: its name, and its player
     * characters as the members, in the group's order. Otherwise the Party settings are: Party Name and the Party
     * Member dropdowns. Never a mix of the two, so the name and the members always describe the same party.
     * Player characters and not every creature, because the settings roster was always the player-character
     * slots; a familiar travelling with the group is not a member here. `api.party.resting()` is the roster that
     * includes it.
     */
    static getParty() {
        const group = primaryPartyActor();
        const actors = group
            ? [...(group.system?.playerCharacters ?? [])]
            : getSelectedPartyActorIds().map(id => game.actors.get(id));
        const members = actors
            .filter(Boolean)
            .map(actor => {
                const level = getActorLevel(actor);
                const classes = getActorClasses(actor);
                return {
                    id: actor.id,
                    uuid: actor.uuid,
                    name: actor.name,
                    img: actor.img,
                    actorType: actor.type,
                    level,
                    className: classes.join(', ') || null,
                    classes
                };
            });

        const levels = members.map(member => member.level).filter(level => Number.isFinite(level));
        const averageLevel = levels.length > 0
            ? Number((levels.reduce((sum, level) => sum + level, 0) / levels.length).toFixed(1))
            : null;

        return {
            name: group?.name || getSettingSafely(MODULE.ID, 'defaultPartyName', 'Adventurers') || 'Adventurers',
            // A group actor has no slots: its size is its membership.
            configuredSize: group ? members.length : (getSettingSafely(MODULE.ID, 'defaultPartySize', 0) ?? 0),
            memberCount: members.length,
            members,
            source: group ? 'partyActor' : 'settings',
            actor: group ? { id: group.id, uuid: group.uuid, name: group.name, img: group.img } : null,
            summary: {
                averageLevel,
                levels,
                classNames: [...new Set(members.flatMap(member => member.classes).filter(Boolean))]
            }
        };
    }

    static resolveNarrativeImagePath() {
        const path = getSettingSafely(MODULE.ID, 'narrativeDefaultImagePath', '') || '';
        if (path) return path;
        const legacy = getSettingSafely(MODULE.ID, 'narrativeDefaultCardImage', 'none') || 'none';
        if (legacy && legacy !== 'none' && legacy !== 'custom') return legacy;
        return '';
    }

    static getJournalDefaults() {
        return {
            narrative: {
                folder: getSettingSafely(MODULE.ID, 'defaultNarrativeFolder', 'New Narratives') || 'New Narratives',
                imagePath: this.resolveNarrativeImagePath(),
                characterImagePath: getSettingSafely(MODULE.ID, 'narrativeDefaultCharacterImagePath', '') || ''
            },
            encounter: {
                folder: getSettingSafely(MODULE.ID, 'encounterFolder', 'Encounters') || 'Encounters',
                cardImage: getSettingSafely(MODULE.ID, 'encounterDefaultCardImage', 'none') || 'none',
                imagePath: getSettingSafely(MODULE.ID, 'encounterDefaultImagePath', '') || ''
            }
        };
    }

    /**
     * The configured party leader, with the user and actor resolved.
     * @returns {{userId: string, actorId: string, user: User|null, actor: Actor|null,
     *            name: string|null, isCurrentUser: boolean}}
     */
    static getPartyLeader() {
        const leader = getSettingSafely(MODULE.ID, 'partyLeader', null) || {};
        const user = leader.userId ? (game.users.get(leader.userId) ?? null) : null;
        const actor = leader.actorId ? (game.actors.get(leader.actorId) ?? null) : null;

        return {
            userId: leader.userId || '',
            actorId: leader.actorId || '',
            user,
            actor,
            name: actor?.name ?? user?.name ?? null,
            // Mirrors isCurrentUserPartyLeader(): legacy data sometimes stored the
            // GM's userId, so ownership of the leader's actor also counts.
            isCurrentUser: !!leader.actorId && (leader.userId === game.user?.id || !!actor?.isOwner)
        };
    }

    static getCampaign() {
        return {
            core: this.getCore(),
            geography: this.getGeography(),
            party: this.getParty(),
            journal: this.getJournalDefaults()
        };
    }

    static getRulebooksText() {
        const core = this.getCore();
        const parts = [
            ...core.rulebooks.compendiums.map(compendium => compendium.label),
            core.customRulebooks
        ].filter(Boolean);
        return parts.join(', ');
    }

    static getPartyMakeupText() {
        const party = this.getParty();
        if (party.members.length === 0) return '';
        return party.members
            .map(member => {
                const parts = [member.name];
                if (member.className) parts.push(`(${member.className}${member.level ? ` ${member.level}` : ''})`);
                else if (member.level) parts.push(`(Level ${member.level})`);
                return parts.join(' ');
            })
            .join(', ');
    }

    static getPartyClassesText() {
        const classNames = this.getParty().summary.classNames;
        return classNames.join(', ');
    }

    static getPromptContext() {
        const campaign = this.getCampaign();
        const legacyPartyLevel = getSettingSafely(MODULE.ID, 'defaultPartyLevel', '') || '';
        const legacyPartyMakeup = getSettingSafely(MODULE.ID, 'defaultPartyMakeup', '') || '';
        return {
            campaignName: campaign.core.name,
            rulesVersion: campaign.core.rulesVersion,
            rulebooks: this.getRulebooksText(),
            partyName: campaign.party.name,
            partySize: String(campaign.party.memberCount || campaign.party.configuredSize || ''),
            partyLevel: campaign.party.summary.averageLevel != null ? String(campaign.party.summary.averageLevel) : String(legacyPartyLevel || ''),
            partyMakeup: this.getPartyMakeupText() || legacyPartyMakeup,
            partyClasses: this.getPartyClassesText(),
            realm: campaign.geography.realm,
            region: campaign.geography.region,
            site: campaign.geography.site,
            area: campaign.geography.area,
            narrativeFolder: campaign.journal.narrative.folder,
            narrativeImagePath: campaign.journal.narrative.imagePath,
            narrativeCharacterImagePath: campaign.journal.narrative.characterImagePath,
            encounterFolder: campaign.journal.encounter.folder,
            encounterCardImage: campaign.journal.encounter.cardImage,
            encounterImagePath: campaign.journal.encounter.imagePath
        };
    }
}
