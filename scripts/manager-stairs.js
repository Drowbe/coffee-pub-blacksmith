// ==================================================================
// ===== STAIRS: REGIONS THAT MOVE TOKENS BETWEEN LEVELS ============
// ==================================================================
// Foundry v14's Change Level region behavior prompts a token that moves INTO the region to change level. Whether it
// can ever do that comes down to two facts about the region, neither of which the region sheet makes obvious:
//
//   - the destinations offered are the levels the region is included in, other than the one the token is on, so a
//     region on one level offers nowhere to go; and
//   - a token only counts as inside a region on a level the region includes AND at an elevation inside the region's
//     range, so a region that leaves out the upper floor cannot be stepped into from it. That is the usual reason a
//     staircase works going up and does nothing coming back.
//
// This file makes a region that gets both right (`create`) and finds the ones that do not (`problems`). It takes a
// scene and returns plain data, so it is checked under Node against fabricated scenes. A scene with fewer than two
// levels, and every scene before v14, has nothing to find and nothing to make.

/** The behavior type core registers for it. */
const CHANGE_LEVEL = 'changeLevel';

export class StairsManager {

    /** The regions of a scene with an enabled Change Level behavior. */
    static regions(scene) {
        return [...(scene?.regions ?? [])].filter((region) =>
            [...(region.behaviors ?? [])].some((behavior) => behavior.type === CHANGE_LEVEL && !behavior.disabled));
    }

    /**
     * Can a token standing on this level, at its base elevation, step into the region? The same two tests core makes
     * in `TokenDocument#testInsideRegion`: the region includes the level, and the token (feet at the level's base
     * elevation, a head one grid distance above) is inside the region's elevation range.
     * @param {Scene} scene
     * @param {RegionDocument} region
     * @param {Level} level
     */
    static serves(scene, region, level) {
        if (!region.includedInLevel(level.id)) return false;
        const { bottom, top, topInclusive } = region.elevation ?? {};
        const low = bottom ?? -Infinity;
        const high = top ?? Infinity;
        const feet = level.elevation?.base ?? 0;
        if (topInclusive) {
            if (feet > high) return false;
        } else if (feet !== low && feet >= high) {
            return false;
        }
        return feet + (scene.grid?.distance ?? 1) > low;
    }

    /**
     * The Change Level regions that cannot send a token between levels, and why. A region that reaches fewer than two
     * levels is one a token can enter but never use, or can use in one direction only.
     * @param {Scene} scene
     * @returns {Array<{regionId: string, name: string, message: string}>}
     */
    static problems(scene) {
        const levels = [...(scene?.levels ?? [])];
        if (levels.length < 2) return [];
        const found = [];
        for (const region of this.regions(scene)) {
            const missing = levels.filter((level) => !this.serves(scene, region, level));
            if (levels.length - missing.length >= 2) continue;
            const reasons = missing.map((level) => (region.includedInLevel(level.id)
                ? `its elevation range leaves out ${level.name}`
                : `it is not on ${level.name}`));
            found.push({
                regionId: region.id,
                name: region.name,
                message: `"${region.name}" cannot move tokens both ways: ${reasons.join(', ')}.`
            });
        }
        return found;
    }

    /**
     * Make a staircase: a Change Level region on the chosen levels with no elevation limit, so a token on any of them
     * can step into it and be offered the others. Placed at the centre of what the GM is looking at, or the scene's
     * centre when it is not on screen, two grid squares across, for the GM to drag into place.
     * @param {Scene} scene
     * @param {string[]} levelIds   At least two of the scene's levels.
     * @returns {Promise<RegionDocument>}
     */
    static async create(scene, levelIds) {
        if (!game.user?.isGM) throw new Error('Stairs: only a GM can add a region.');
        const all = [...(scene?.levels?.sorted ?? scene?.levels ?? [])];
        const chosen = all.filter((level) => levelIds.includes(level.id));
        if (chosen.length < 2) throw new Error('Stairs: choose at least two levels for them to connect.');
        const size = scene.grid.size;
        const viewing = canvas?.scene?.id === scene.id;
        const centre = viewing
            ? { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y }
            : { x: scene.dimensions.sceneX + (scene.dimensions.sceneWidth / 2), y: scene.dimensions.sceneY + (scene.dimensions.sceneHeight / 2) };
        const snap = (value) => Math.round(value / size) * size;
        const [region] = await scene.createEmbeddedDocuments('Region', [{
            name: `Stairs: ${chosen.map((level) => level.name).join(' ↔ ')}`,
            color: '#7a5cc0',
            shapes: [{ type: 'rectangle', x: snap(centre.x - size), y: snap(centre.y - size), width: size * 2, height: size * 2 }],
            // Every level chosen is the same as no list at all, and keeps the region on a level added later.
            levels: chosen.length === all.length ? [] : chosen.map((level) => level.id),
            behaviors: [{ type: CHANGE_LEVEL, name: 'Change Level', system: { movementActions: [] } }]
        }]);
        // Hand it over selected, ready to drag.
        if (viewing && region) {
            try {
                canvas.regions?.activate?.();
                region.object?.control?.({ releaseOthers: true });
            } catch (error) {
                // Selecting it is a courtesy; it exists either way.
            }
        }
        return region;
    }
}
