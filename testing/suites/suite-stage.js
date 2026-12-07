// ==================================================================
// ===== SUITE: Stage Manager state =================================
// ==================================================================
//
// DO NOT PASTE THIS INTO A FOUNDRY MACRO -- it is an ES module and a macro
// rejects it on the export. Paste testing/test-harness.js instead.
//
// Contract:       documentation/architecture/architecture-stage-manager.md
// Implementation: scripts/manager-stage.js
//
// WHAT THIS SUITE IS FOR. The Stage Manager's stored state and its view model: what is normalised away, what an
// assignment to the active scene does, and what the panel lists. It does NOT pull anyone: moving a connected
// player is a two-client check in testing/stage-manager.md.
//
// WHAT IT TOUCHES. The world setting `stageState`, which it saves first and restores in a `finally`. GM only.
// ==================================================================

const MODULE_ID = 'coffee-pub-blacksmith';

async function manager() {
    const { StageManager } = await import('../../scripts/manager-stage.js');
    return StageManager;
}

/** Run a body with the stored state saved and put back afterwards, whatever happens. */
async function withState(StageManager, body) {
    const saved = foundry.utils.deepClone(game.settings.get(MODULE_ID, 'stageState'));
    try {
        await body();
    } finally {
        await game.settings.set(MODULE_ID, 'stageState', saved);
    }
}

export default {
    id: 'stage',
    label: 'Stage Manager',
    icon: 'fa-solid fa-masks-theater',

    checks: [
        {
            id: 'state-normalised',
            label: 'Stored state is always in full shape, with junk dropped and duplicates removed',
            tier: 'headless',
            note: 'Pure function, writes nothing.',
            run: async ({ expect }) => {
                const StageManager = await manager();
                expect('nothing stored', StageManager.normalizeState(undefined), { assignments: {}, levels: {}, extras: [], order: [], favorites: [], sets: [], lobbyScene: null, lobby: false });
                expect('junk assignments are dropped', StageManager.normalizeState({ assignments: { a: 'x', b: 7, c: '' }, extras: 'no' }),
                    { assignments: { a: 'x' }, levels: {}, extras: [], order: [], favorites: [], sets: [], lobbyScene: null, lobby: false });
                expect('extras are de-duplicated and filtered', StageManager.normalizeState({ extras: ['s1', 's1', '', 3, 's2'] }),
                    { assignments: {}, levels: {}, extras: ['s1', 's2'], order: [], favorites: [], sets: [], lobbyScene: null, lobby: false });
                expect('lobby is a real boolean', [StageManager.normalizeState({ lobby: true }).lobby, StageManager.normalizeState({ lobby: 'yes' }).lobby],
                    [true, false]);
                expect('a stored statuses field from an earlier build is dropped', 'statuses' in StageManager.normalizeState({ statuses: { a: 'away' } }), false);
                expect('a lobby scene must be a non-empty string', [StageManager.normalizeState({ lobbyScene: 's1' }).lobbyScene, StageManager.normalizeState({ lobbyScene: '' }).lobbyScene, StageManager.normalizeState({ lobbyScene: 5 }).lobbyScene],
                    ['s1', null, null]);
                expect('order is de-duplicated and filtered', StageManager.normalizeState({ order: ['b', 'a', 'b', '', 9] }).order, ['b', 'a']);
            }
        },
        {
            id: 'scene-drop',
            label: 'A dragged scene is understood: a world scene resolves, anything else does not',
            tier: 'headless',
            note: 'Pure reads, writes nothing.',
            run: async ({ expect }) => {
                const StageManager = await manager();
                const scene = game.scenes.contents[0];
                if (!scene) throw new Error('Needs at least one scene.');
                expect('a world scene resolves', StageManager.sceneFromDrop(JSON.stringify({ type: 'Scene', uuid: scene.uuid }))?.id, scene.id);
                expect('a compendium scene does not', StageManager.sceneFromDrop(JSON.stringify({ type: 'Scene', uuid: 'Compendium.a.b.Scene.x' })), null);
                expect('an actor does not', StageManager.sceneFromDrop(JSON.stringify({ type: 'Actor', uuid: 'Actor.x' })), null);
                expect('a user id and junk do not', [StageManager.sceneFromDrop(game.user.id), StageManager.sceneFromDrop('{'), StageManager.sceneFromDrop(null)], [null, null, null]);
            }
        },
        {
            id: 'assignment-rules',
            label: 'Assigning a player to the active scene clears the hold; to any other scene stores it',
            tier: 'headless',
            note: 'GM only. Saves and restores the stored state.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check writes a world setting.');
                const StageManager = await manager();
                const active = game.scenes.active;
                const other = game.scenes.contents.find((s) => s.id !== active?.id);
                if (!active || !other) throw new Error('Needs an active scene and at least one other scene.');
                await withState(StageManager, async () => {
                    await game.settings.set(MODULE_ID, 'stageState', { assignments: {}, extras: [], order: [] });
                    await StageManager.setAssignment('zz-probe-user', other.id);
                    expect('stored for another scene', StageManager.getState().assignments['zz-probe-user'], other.id);
                    await StageManager.setAssignment('zz-probe-user', active.id);
                    expect('cleared for the active scene', StageManager.getState().assignments['zz-probe-user'], undefined);
                    await StageManager.setAssignment('zz-probe-user', other.id);
                    await StageManager.setAssignment('zz-probe-user', null);
                    expect('cleared by null', StageManager.getState().assignments['zz-probe-user'], undefined);
                });
            }
        },
        {
            id: 'lobby',
            label: 'The lobby scene is a listed stage, and lobby mode needs it',
            tier: 'headless',
            note: 'GM only. Saves and restores the stored state. Pulls nobody.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check writes a world setting.');
                const StageManager = await manager();
                const other = game.scenes.contents.find((s) => s.id !== game.scenes.active?.id);
                if (!other) throw new Error('Needs a scene that is not active.');
                await withState(StageManager, async () => {
                    await game.settings.set(MODULE_ID, 'stageState', { assignments: {}, extras: [], order: [] });
                    await StageManager.setLobbyScene(other.id);
                    expect('the lobby scene is stored', StageManager.lobbyScene()?.id, other.id);
                    expect('and listed as a stage', StageManager.stages().find((s) => s.id === other.id)?.isLobby, true);
                    await StageManager.setLobbyScene(null);
                    expect('and cleared', StageManager.lobbyScene(), null);
                    let refused = false;
                    try {
                        await StageManager.setLobby(true);
                    } catch (_error) {
                        refused = true;
                    }
                    expect('lobby mode needs a lobby scene', refused, true);
                    await StageManager.setLobbyScene(other.id);
                    await StageManager.setLobby(true);
                    expect('lobby mode turns on', StageManager.lobbyOn(), true);
                    await StageManager.setLobbyScene(null);
                    expect('and goes off with the lobby scene', [StageManager.lobbyOn(), StageManager.getState().lobby], [false, false]);
                });
            }
        },
        {
            id: 'stages-listed',
            label: 'The panel lists the active scene first, the scene the GM is on, hand-added stages, and held scenes',
            tier: 'headless',
            note: 'GM only. Saves and restores the stored state.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check writes a world setting.');
                const StageManager = await manager();
                const active = game.scenes.active;
                const spare = game.scenes.contents.filter((s) => s.id !== active?.id && s.id !== canvas.scene?.id);
                if (!active || spare.length < 2) throw new Error('Needs an active scene and two others the GM is not viewing.');
                const [added, held] = spare;
                await withState(StageManager, async () => {
                    await game.settings.set(MODULE_ID, 'stageState', { assignments: {}, extras: [], order: [] });
                    expect('the active scene is a stage', StageManager.stages().some((s) => s.id === active.id), true);
                    expect('and comes first', StageManager.stages()[0].id, active.id);
                    expect('a scene nobody uses is not listed', StageManager.stages().some((s) => s.id === added.id), false);

                    await StageManager.addStage(added.id);
                    const listed = StageManager.stages().find((s) => s.id === added.id);
                    expect('a hand-added scene is listed', !!listed, true);
                    expect('and marked as hand-added', listed?.isExtra, true);

                    await StageManager.setAssignment('zz-probe-user', held.id);
                    expect('a scene someone is held on is listed', StageManager.stages().some((s) => s.id === held.id), true);

                    await StageManager.removeStage(added.id);
                    expect('a removed stage goes', StageManager.stages().some((s) => s.id === added.id), false);

                    // The GM's own order wins, and a stage they have not placed goes after the placed ones.
                    await StageManager.addStage(added.id);
                    await StageManager.setOrder([added.id, active.id]);
                    const ids = StageManager.stages().map((s) => s.id);
                    expect('a placed stage comes first', ids[0], added.id);
                    expect('the next placed stage follows', ids[1], active.id);
                    expect('an unplaced stage goes last', ids.indexOf(held.id) > ids.indexOf(active.id), true);
                });
            }
        },
        {
            id: 'levels-lanes',
            label: 'A scene with levels splits into lanes, top floor first; a scene with one level does not',
            tier: 'headless',
            note: 'Pure: fabricated scenes, writes nothing. v14 gives every scene at least one level; v13 has none.',
            run: async ({ expect }) => {
                const StageManager = await manager();
                const { levelsOf } = await import('../../scripts/manager-stage.js');
                const level = (id, sort) => ({ id, name: id.toUpperCase(), sort });
                const make = (levels, initial) => {
                    const list = levels.map((l) => level(...l));
                    const collection = new Map(list.map((l) => [l.id, l]));
                    collection.sorted = [...list].sort((a, b) => a.sort - b.sort);
                    return { levels: collection, initialLevel: collection.get(initial) };
                };
                const house = make([['cellar', 0], ['ground', 1], ['attic', 2]], 'ground');
                expect('top floor first', levelsOf(house).map((l) => l.id), ['attic', 'ground', 'cellar']);
                expect('one level is no lanes', levelsOf(make([['only', 0]], 'only')), []);
                expect('v13 (no levels) is no lanes', [levelsOf({}), levelsOf(null)], [[], []]);

                const people = [
                    { id: 'a', levelId: 'attic' }, { id: 'b', levelId: 'cellar' },
                    { id: 'c', levelId: null }, { id: 'd', levelId: 'gone' }, { id: 'e', levelId: 'ground' }
                ];
                const lanes = StageManager._lanes(house, people, { viewedLevelId: 'ground' });
                expect('a lane per level', lanes.map((l) => l.id), ['attic', 'ground', 'cellar']);
                expect('people sit on their own level', lanes.find((l) => l.id === 'attic').people.map((p) => p.id), ['a']);
                expect('no level, or one the scene lost, lands on the initial level',
                    lanes.find((l) => l.id === 'ground').people.map((p) => p.id), ['c', 'd', 'e']);
                expect('the initial level is marked, and the viewed one', [lanes[1].isInitial, lanes[1].isViewed, lanes[0].isInitial], [true, true, false]);

                // A player is not shown a level core would not list for them, and nobody on it is named elsewhere.
                const shown = StageManager._lanes(house, people, { canSee: (l) => l.id !== 'cellar' });
                expect('a hidden level has no lane', shown.map((l) => l.id), ['attic', 'ground']);
                expect('someone on it is on no lane at all', shown.flatMap((l) => l.people).some((p) => p.id === 'b'), false);
                expect('one visible level is no lanes', StageManager._lanes(house, people, { canSee: (l) => l.id === 'attic' }), []);

                // A token is placed by its own level, by the same rule as a person.
                const tokens = [{ id: 't1', levelId: 'cellar' }, { id: 't2', levelId: null }, { id: 't3', levelId: 'attic' }];
                const withTokens = StageManager._lanes(house, people, { tokens });
                expect('a token sits on its own level', withTokens.find((l) => l.id === 'cellar').tokens.map((t) => t.id), ['t1']);
                expect('a token with no level lands on the initial level', withTokens.find((l) => l.id === 'ground').tokens.map((t) => t.id), ['t2']);
                expect('no tokens given is no tokens', lanes.every((l) => l.tokens.length === 0), true);
            }
        },
        {
            id: 'stairs-problems',
            label: 'A Change Level region that cannot work is found, and one that can is not',
            tier: 'headless',
            note: 'Pure: fabricated scenes and regions, writes nothing.',
            run: async ({ expect }) => {
                const { StairsManager } = await import('../../scripts/manager-stairs.js');
                const level = (id, base) => ({ id, name: id, elevation: { base } });
                const levels = [level('cellar', -10), level('ground', 0), level('attic', 10)];
                const region = (name, ids, elevation = {}, behaviors = [{ type: 'changeLevel', disabled: false }]) => ({
                    id: name, name, behaviors, levels: new Set(ids), elevation: { bottom: null, top: null, topInclusive: false, ...elevation },
                    includedInLevel(id) { return !this.levels.size || this.levels.has(id); }
                });
                const found = (r) => StairsManager.problems({ levels, regions: [r], grid: { distance: 5 } }).map((p) => p.name);
                expect('on every level with no limit works', found(region('a', [])), []);
                expect('on two of three levels works', found(region('b', ['ground', 'attic'])), []);
                expect('on one level offers nowhere to go', found(region('c', ['ground'])), ['c']);
                expect('an elevation range that leaves out the upper floor is the way back lost', found(region('d', [], { bottom: 0, top: 5 })), ['d']);
                expect('a range spanning two floors works', found(region('e', [], { bottom: 0, top: 20 })), []);
                expect('an exclusive top leaves out the floor it equals', found(region('f', [], { bottom: 0, top: 10 })), ['f']);
                expect('an inclusive top reaches it', found(region('g', [], { bottom: 0, top: 10, topInclusive: true })), []);
                expect('a disabled behavior is not a staircase', found(region('h', ['ground'], {}, [{ type: 'changeLevel', disabled: true }])), []);
                expect('a scene with one level, or before levels, has nothing to find',
                    [StairsManager.problems({ levels: [level('x', 0)], regions: [region('i', ['x'])] }), StairsManager.problems({})], [[], []]);
            }
        },
        {
            id: 'stairs-create',
            label: 'Add Stairs makes a Change Level region that passes its own check, and it is removed again',
            tier: 'headless',
            note: 'GM only. Needs a scene with more than one level. Creates a region and deletes it.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check creates a region.');
                const { StairsManager } = await import('../../scripts/manager-stairs.js');
                const { levelsOf } = await import('../../scripts/manager-stage.js');
                const scene = game.scenes.contents.find((s) => levelsOf(s).length > 1);
                if (!scene) throw new Error('Needs a scene with more than one level (Foundry v14).');
                const before = StairsManager.problems(scene).length;
                const region = await StairsManager.create(scene, levelsOf(scene).map((l) => l.id));
                try {
                    expect('a Change Level behavior', [...region.behaviors].map((b) => b.type), ['changeLevel']);
                    expect('on every level, so on none by list', region.levels.size, 0);
                    expect('it does not add a problem', StairsManager.problems(scene).length, before);
                    let refused = null;
                    try { await StairsManager.create(scene, [levelsOf(scene)[0].id]); } catch (error) { refused = error.message; }
                    expect('one level is refused', typeof refused === 'string', true);
                } finally {
                    await region.delete();
                }
            }
        },
        {
            id: 'levels-move-token',
            label: 'The GM can move a token to another level of its scene, owner connected or not',
            tier: 'headless',
            note: 'GM only. Needs a scene with more than one level and a token on it. Moves the token to another level and back.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check moves a token.');
                const StageManager = await manager();
                const { levelsOf } = await import('../../scripts/manager-stage.js');
                const scene = game.scenes.contents.find((s) => levelsOf(s).length > 1 && s.tokens.size);
                if (!scene) throw new Error('Needs a scene with more than one level and a token on it (Foundry v14).');
                const token = scene.tokens.contents[0];
                const home = token._source.level;
                const away = levelsOf(scene).find((l) => l.id !== home).id;
                try {
                    expect('the move reports it landed', await StageManager.moveToken(scene.id, token.id, away), true);
                    expect('the token is on the new level', token._source.level, away);
                    expect('it is at that level\'s base elevation', token._source.elevation, scene.levels.get(away).elevation.base);
                    expect('moving to where it is is a no-op that succeeds', await StageManager.moveToken(scene.id, token.id, away), true);
                } finally {
                    await StageManager.moveToken(scene.id, token.id, home);
                }
                expect('and back', token._source.level, home);
                let refused = null;
                try { await StageManager.moveToken(scene.id, token.id, 'no-such-level'); } catch (error) { refused = error.message; }
                expect('a level the scene lacks is refused by name', typeof refused === 'string' && refused.includes('no such level'), true);
            }
        },
        {
            id: 'levels-holds',
            label: 'A hold remembers the level; a hold on the active scene survives only on a level people do not land on',
            tier: 'headless',
            note: 'GM only. Needs a scene with more than one level. Saves and restores the stored state.',
            run: async ({ expect }) => {
                if (!game.user?.isGM) throw new Error('GM only -- the check writes a world setting.');
                const StageManager = await manager();
                const { levelsOf } = await import('../../scripts/manager-stage.js');
                const scene = game.scenes.contents.find((s) => levelsOf(s).length > 1);
                if (!scene) throw new Error('Needs a scene with more than one level (Foundry v14).');
                const [start, other] = [scene.initialLevel.id, levelsOf(scene).find((l) => l.id !== scene.initialLevel.id).id];
                const activeId = game.scenes.active?.id;
                await withState(StageManager, async () => {
                    await game.settings.set(MODULE_ID, 'stageState', { assignments: {}, extras: [], order: [] });
                    expect('a level without an assignment is dropped', StageManager.normalizeState({ levels: { u: 'x' } }).levels, {});
                    expect('and kept beside one', StageManager.normalizeState({ assignments: { u: 's' }, levels: { u: 'x' } }).levels, { u: 'x' });

                    await StageManager.setAssignment('zz-probe-user', scene.id, other);
                    expect('stored with its level', [StageManager.getState().assignments['zz-probe-user'], StageManager.getState().levels['zz-probe-user']], [scene.id, other]);
                    await StageManager.setAssignment('zz-probe-user', scene.id, 'no-such-level');
                    expect('a level the scene lacks is no level', StageManager.getState().levels['zz-probe-user'], undefined);
                    await StageManager.setAssignment('zz-probe-user', scene.id, null);
                    expect('the scene alone clears the level', StageManager.getState().levels['zz-probe-user'], undefined);
                    await StageManager.setAssignment('zz-probe-user', null);
                    expect('releasing clears both', [StageManager.getState().assignments['zz-probe-user'], StageManager.getState().levels['zz-probe-user']], [undefined, undefined]);

                    if (scene.id === activeId) {
                        await StageManager.setAssignment('zz-probe-user', scene.id, start);
                        expect('the active scene on the level people land on is no hold', StageManager.getState().assignments['zz-probe-user'], undefined);
                        await StageManager.setAssignment('zz-probe-user', scene.id, other);
                        expect('the active scene on another level is a hold', StageManager.getState().levels['zz-probe-user'], other);
                    }
                });
            }
        }
    ]
};
