# Testing: tile interactions

**Audience:** us.

Scope: `api-tile-interactions.js`, `manager-tile-interactions.js`, `manager-tile-behaviors.js`, `window-tile-interaction.js`. Nothing here has run in Foundry. Remove an item when it passes, and delete this file when it is empty. Needs a GM client and a player client.

1. Editor. On the Tiles layer, right-click a chest tile and press the hand button; also open the tile's config and press **Interactions**. Expected: the same window each time, with Trigger, Roll and Add a behavior.
2. Add and save. Add Gather Items (two items), Play Sound, and Show or Hide Tile (Hide it, tile empty). Type values, add another behavior and remove it. Expected: typed values survive. Save and reopen: everything is as it was, and the HUD button is lit.
3. Use. With the character beside the chest, double-click. Expected: both items arrive, the table hears the sound, the tile hides, and no toast appears.
4. Reach. From two squares away with Reach 1. Expected: Out of reach. From diagonally adjacent: it works. With Reach empty: it works from across the map.
5. Reset. Press Reset in the editor. Expected: the tile is visible again and usable.
6. Cues and fog. Set Show cue to Always. Expected: the animation lines up on a rotated, flipped or resized tile, and Glint is a thin, faint streak about every four seconds. Move the character where the tile cannot be seen: no animation and no pointer. Set Show cue to On hover: it plays only under the pointer. Set Never: nothing, and double-click still works.
7. Roll. Choose a skill and a DC. Expected: the roll window opens for that player only, headed with the skill, and nothing goes to chat. Under the DC: nothing happens on its own, and it can be retried. At or over: the behaviors set to On success run.
8. Move and copy. Move the tile, then copy and paste a used one. Expected: the moved tile still works where it is now, and the copy has the same settings and is unused.
9. Two players. With a roll and Only once, both open the roll window and both pass. Expected: one gets the items; the other is told someone else got there first.
10. Failure. Gather Items with no items, followed by Play Sound. Expected: the GM is told, no sound, and the tile is still unused.
11. Not stolen. Double-click a token standing on the tile (its sheet opens), and double-click the tile as the GM on the Tiles layer (tile config opens). Expected: nothing is gathered.
12. GM elsewhere. With the GM viewing another scene, a player uses a tile. Expected: it works.
13. Another module's behavior. In the console after reload, `api.tileInteractions.registerBehavior({ moduleId: 'coffee-pub-merchant', name: 'test', label: 'Test', fields: (f) => ({ note: new f.StringField() }), run: ({ settings }) => ({ values: { note: settings.note } }) })`, add it to a tile before a Show Toast whose subtitle is `{note}`, and use it. Expected: it is in the Add list, its field is drawn, and the toast shows the note. Reload without registering it: the editor says it is not active and keeps it.
14. Show Toast. Set it to everyone, then use a billboard. Expected: the toast appears on every screen, once each.
15. Post to Chat. Post to the user only. Expected: that player and the GM see the card, and no one else. With no text, the GM is told.
16. Outcomes. With a roll, give a tile Gather Items (On success), Show Toast (On failure) and Play Sound (Always). Expected: a failure plays the sound and shows your toast only; a success gives the items and plays the sound.
17. Failure uses it up. Check it with Only once, then fail. Expected: the tile cannot be used until Reset.
18. Wildcards. After Gather Items, Post to Chat with `{character} ({player}) finds {items} on {tile}: {roll} vs {dc}. {nothing}`. Expected: each is replaced and `{nothing}` stays as typed. Reopen the editor: Run when and the text are as saved.
19. HUD reset. Right-click a used tile. Expected: a rotate-left button under the hand button; pressing it says it was reset, and the tile can be used again. A tile with no interaction has no such button.
20. Disabled. Set one behavior to Never. Expected: the others run and it does not. Set them all to Never: no pointer, animation or roll, and double-click does nothing. Set one back: it works again.
21. Who. Set Players: a player uses it; the GM with an NPC selected is told it is not for that token. Set NPCs, then GM only: the player gets no pointer or animation and nothing on double-click; the GM can use it, with an NPC for NPCs and any token for GM only.
22. GM menu. On the Token layer, right-click a used tile, and one hidden by its own use. Expected: Reset, Edit interactions, Reset all on this scene; each does as it says, and Reset all reports how many. No menu on a right-drag (the map pans), on a token, on a tile with no interaction, or for a player.
23. Disable. From the right-click menu, the HUD and the editor, disable a tile. Expected: no pointer, animation or double-click for players, and each place now offers Enable. Enable puts it back without restoring anything it did; Reset enables it too. Disable all on this scene reports how many, and Reset all brings them back. Disabling while a player's roll window is open tells them it was switched off.
24. Hide and show. Right-click a tile on the Token layer and choose Hide tile. Expected: the player no longer sees it, the GM sees it faded, and the menu now says Show tile, which brings it back.
25. Reload mid-roll. With a roll window open, reload that client, then double-click the tile again. Expected: a new roll window, not Already rolling. With the window still open, double-click again: Already rolling. Close the window without rolling (the X, and Cancel), then double-click again: a new roll window. With a window open for one tile, double-click another that needs a roll, then go back to the first: neither says Already rolling.
26. This tile and others. In Show or Hide Tile, leave This tile checked and add two other tiles. Expected: all three change, and Reset restores all three. Copy the tile and use the copy: the copy and the two others change, the original does not. Drop the tile's own UUID into Other tiles and Save: it becomes This tile. Copy a tile that has hidden itself: the copy is visible and unused.
