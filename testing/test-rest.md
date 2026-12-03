# Testing: verification owed for the rest work (2026-08-17/18)

**Audience:** us.

Scope: the rest window, the two-phase rest card, hit dice, foraging, provisions, and the Dice So Nice
consolidation. Transitional -- see the testing rules in `CLAUDE.md`. **Remove an item when it passes rather
than ticking it, and delete this file when it is empty.** A checklist of ticked boxes cannot be told apart
from one nobody ran.

**Status: the main paths passed in a live multi-client session on 2026-08-19.** Rest requests, the rest
window, grouped rests, hit dice, foraging and the dice animations were all exercised in play with players
on their own clients, and the two-client case this work started from -- a GM request that a player accepts
-- worked. Those items have been removed.

**What is left is what play does not reach**, and it is all one of three shapes: a setting deliberately
flipped to its other state, a browser reload mid-flow, or a sequence spanning more nights than one session
holds. None of it is known to be broken; none of it has been seen.

Everything the harness can already prove has been left out on purpose: composition, the offer rules, the
provision marks, the slot filter and the waterskin are all assertions in `tools/check-rest-clients.mjs`,
and a line here repeating them would be a second place to maintain the same claim.

Results go to the **Verified** line of the relevant `CHANGELOG.md` entry, not back into this file.

Items are one line each on purpose -- see the note in `verification-queue.md` about wrapped lines being
mangled by an editor pass.

## Settings in their other state

Each of these is the configuration the live session did not happen to be in. Flip it, run one rest, flip it back.

- [ ] The same rest with **Auto Rest** on still posts cards and moves time. This is the control that kept passing while the two-client case was broken.
- [ ] With **Suppress System Rest Card** on, a player accepting ticks that character off the request and its Rest button stops offering itself.
- [ ] With it off, the system posts its own card and the request still completes exactly once.
- [ ] With **Auto Spend HD** ticked, dnd5e spends them during the rest and the card offers none.
- [ ] Turn the food setting off globally, tick Track food in the window: rations are consumed for that rest only.
- [ ] With **Enable Dice So Nice** switched OFF, the toolbar button animates nothing. It ignored this setting before, which is the bug that was fixed.

## The rest window - selection and mode details

Seen on screen and used, but these specific behaviours were not deliberately checked.

- [ ] Select two tokens, open it: only those two start ticked. Deselect everything and reopen: all ticked.
- [ ] Select an NPC ally not in the primary party: it appears in the roster.
- [ ] Switch to Short Rest: New Day unticks, Provisions and Hit Point options disappear, Hit Dice appears. Switch back: they return.

## Sequences longer than one session

- [ ] Four nights running on a waterskin: it empties, then triggers foraging, and never vanishes.

## Recovery paths

- [ ] Delete one of two pre-rest cards, then rest the other: the clock moves rather than waiting forever.
- [ ] Reload mid-rest with a pre-rest card on screen: the card still works, since its state lives on the message.

## Provisions tab (2026-12-02)

- [ ] Open the rest window and choose **Provisions**. Expected: the Provisions segment is the highlighted one (not Long Rest), the rest sections and Begin Rest are gone, and **Current** is already there without pressing anything, with a line pointing to Scan Inventories in place of New, and Save Provisions enabled. Press **Scan Inventories**: New (and Ignored, if anything was refused before) appears. Untick something, close the window, reopen it on Provisions: Current only again, the untick gone. Choose Long Rest: everything is back as it was, including the roster ticks, and Long Rest is highlighted. Do the same with Short Rest.
- [ ] With a party carrying rations, a waterskin, loot named "Berries", a Potion of Water Breathing and a flask of Holy Water (put the rations in a backpack): Rations and the waterskin are under Current with a count whose tooltip names who carries how many; Berries is under New, ticked, with a drumstick; the potion and Holy Water are not listed. An item of dnd5e's Food type whose name has no food word (an herb) is under New **unticked**, after the ticked rows, with a tooltip saying why.
- [ ] Untick one New item, flip another to water with its icon, and press **Save Provisions**. Expected: a notice with the food and water counts; the flipped item now under Current with a droplet; the unticked one under Ignored, unticked. Module Settings, Food Items and Water Items, show the new names after the old ones, in the old order.
- [ ] Press **Scan Inventories**. Expected: the refused item stays under Ignored. Tick it and save: it moves to Current and leaves Ignored.
- [ ] Untick a Current item and save. Expected: it is removed from its list and shows under Ignored.

## Provisions tab: automatic, feather, refusals (2026-12-02)

- [ ] Open Provisions and press **Scan Inventories**. Expected: each row has a feather, a bolt or hand, and the food/water icon. Current rows show the bolt; New rows show the hand. The feather opens the item's sheet; on a row nobody carries (Current or Ignored) it is greyed out with a tooltip saying why.
- [ ] Untick a New item, save, then remove every copy of it from the party and scan again. Expected: it is still under **Ignored**, with a dash for its count and a greyed feather. Tick it and save: it moves to Current.
- [ ] Toggle a Current item to the hand, save, and check that a character carrying only that item is asked on the next long rest, and one carrying it beside an automatic item eats the automatic one.

## Choosing provisions on a long rest (2026-12-02)

Needs a player client. Track food and water, foraging on, exhaustion on.

- [ ] A character carrying only Rations and a Waterskin rests. Expected: both eaten at once, ticks on the card, no button.
- [ ] Give them Cheese too (with Cheese on Food Items, automatic). Expected: the Rations are eaten without asking and the cheese is untouched. Now mark **Rations** as ask first (the hand) in the Provisions tab, save, and rest again. Expected: Food shows an hourglass and "Choose what to eat", Water a tick, and a **Choose Provisions** button. The player presses it: the Eat dropdown shows Rations selected, then Cheese, then "Choose something else"; picking that reveals a second dropdown with the GM-decides items and Go without, and picking Rations again hides it. The buttons are Cancel, **Forage** and Choose, with no forage in either dropdown. Choosing Cheese ticks Food with "Cheese" beneath and uses one cheese; the rations are untouched.
- [ ] Choose something else (loot named "Berries" that is on neither list). Expected: the card says "Asked the GM about Berries", and a dialog pops up on the GM's screen. **Allow**: Food ticks with "Berries", one berry is used, and Berries is now on Food Items. In the GM's dialog the item name is a link with a feather; clicking it opens the item. After **Allow**, the Provisions tab shows Berries under Current with the hand (ask first). Repeat with another item and **Deny**: the card says "The GM said no to ...", the button returns, that item is no longer offered in the dialog, and the player gets a notification saying the GM said no. A second player who does not own the character gets nothing.
- [ ] A character with no listed food but loot in the pack: the card shows **Forage for Food and Water** and **Eat or Drink Something Else**. Something else allowed resolves Food; the forage button stays for Water if it is still owed. Open the dialog again: with nothing listed, only the second dropdown shows, labelled Eat. Press **Forage** in the dialog: the same roll window opens as from the card's button, and the result settles every open need.
- [ ] A character with only an ask-first provision presses Choose Provisions, then **Forage** in the dialog (as a player, not the GM). Expected: the roll window opens straight away; after rolling, the card shows the forage result for food and the provision is untouched.
- [ ] Choose Go without for food, then fail the forage for water. Expected: one level of exhaustion in total.
- [ ] As GM, press Choose Provisions on a player's card and pick something else. Expected: no approval dialog; it is eaten and added to the list.
- [ ] Turn foraging off; a character with nothing listed but loot in the pack rests. Expected: no exhaustion yet, a Choose Provisions button; choosing Go without applies the level.
