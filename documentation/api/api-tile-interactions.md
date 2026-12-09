# Tile Interactions API

**Audience:** module authors who want something to happen when a player uses an object on the map.

A GM gives a tile an interaction; a player uses the tile or walks onto it. Blacksmith handles the triggers, the reach, the cue, an optional roll, the editor and the storage. A module adds the part that is its own: a behaviour.

Access it at `game.modules.get('coffee-pub-blacksmith').api.tileInteractions`.

## Registering a behaviour

```javascript
Hooks.once('init', () => {
  game.modules.get('coffee-pub-blacksmith').api.tileInteractions.registerBehavior({
    moduleId: 'my-module',
    name: 'openShop',
    label: 'Open Shop',
    icon: 'fa-solid fa-shop',
    fields: (fields) => ({
      merchant: new fields.DocumentUUIDField({
        type: 'Actor',
        label: 'my-module.openShop.merchant.label',
        hint: 'my-module.openShop.merchant.hint'
      })
    }),
    run: async ({ user, settings, notifyGM }) => {
      if (!settings.merchant) {
        notifyGM('Open Shop has no merchant.');
        return false;
      }
      await openShopFor(user, settings.merchant);
    }
  });
});
```

Nothing is declared in `module.json`, and a behaviour may be registered at any time. The editor draws its form from `fields`; give each a `label` and `hint` that are localization keys.

| Field | Type | Meaning |
|---|---|---|
| `moduleId` | string | Your module id. Required |
| `name` | string | Lower camel case. The type is `<moduleId>.<name>`. Required |
| `label` | string | Its name in the editor. A localization key is localized. Required |
| `icon` | string | Font Awesome classes |
| `fields` | `(fields) => schema` | Receives `foundry.data.fields`. Required |
| `run` | `async (context)` | Does the thing. Required |
| `reset` | `async (context)` | Puts back what `run` changed. Return true if it changed anything |
| `tidy` | `(settings, tile) => settings` | Called as settings are saved on a tile; return what to store. Use it to replace a reference to that tile's own UUID, which a copy of the tile would carry |

Returns the type. Throws a `TypeError` on a bad spec and an `Error` for a type already registered.

## run

`run` is called on the active GM's client only. To show something to the player who used the tile, send it to them, for instance with `api.gmRequest.askUser`.

| Context | Meaning |
|---|---|
| `tile` | The TileDocument used. Its scene may not be the one the GM is viewing |
| `token`, `actor` | Who used it |
| `user` | The player who clicked, or who moved the token |
| `event` | What set it off: `'dblclick'`, `'click'`, `'hover'`, `'moveOnto'`, `'moveOff'` or `'moveNear'` |
| `settings` | This behaviour's settings, as a data model of your `fields` |
| `state` | A plain object kept with this behaviour on the tile. Change it in `run`, read it in `reset` |
| `outcome` | `'success'` or `'failure'`. With no roll it is `'success'` |
| `fill(text)` | The text with its wildcards replaced |
| `values` | The wildcards: `character`, `player`, `tile`, `items`, `roll`, `dc`, and any added by earlier behaviours |
| `notifyGM(message)` | Report a setup problem to the GMs |

A tile holds **chains**: each is one trigger, who it is for, an optional roll, the behaviours it runs and what happens afterwards. The editor shows each as a tab. Chains that answer the same trigger run one after another in tab order.

Each behaviour in a chain says when it runs (`when`): `'success'`, `'failure'`, `'always'` or `'never'`, which disables it. A chain whose behaviours are all `'never'` does nothing. Those that are due run in the order the GM put them. Return `false` to stop the ones after yours; if nothing ran before it, a success spends nothing. A thrown error is logged and stops the chain.

What `run` may return:

| Property | Meaning |
|---|---|
| `values` | Wildcards for the behaviours after yours, as `{ name: 'text' }`. A name already set is added to. `character`, `player`, `tile`, `roll` and `dc` cannot be changed |

Blacksmith says nothing of its own about a use. A GM who wants the player told adds Show Toast or Post to Chat.

`reset` receives `tile`, `settings` and `state`. The state is cleared afterwards.

## Reading and writing a tile

| Method | Meaning |
|---|---|
| `getBehaviorTypes()` | Every registered behaviour: `{ type, moduleId, label, icon }` |
| `get(tile)` | A copy of the tile's interaction, or null |
| `set(tile, data)` | Write it. No behaviours in any chain removes it. GM only |
| `reset(tile)` | Make it unused and enabled, and restore what its behaviours changed. Returns `{ reenabled, restored }`. GM only |

```javascript
await api.tileInteractions.set(tile, {
  cue: 'hover',       // when the cue shows: 'hover', 'always' or 'none'
  animation: 'pulse', // 'pulse', 'glint', 'outline' or 'sparkles'
  solidOnly: true,    // false: anywhere in the tile's rectangle, not only its visible art
  disabled: false,    // true: nobody can use it until it is enabled or reset
  chains: [{
    name: '',            // the tab's name; empty uses the trigger's
    trigger: 'moveOnto', // 'dblclick', 'click', 'hover', 'moveOnto', 'moveOff' or 'moveNear'
    who: 'players',      // 'anyone', 'players' (a token a player owns), 'npcs' (one no player owns) or 'gm'
    reach: 1,            // clicks and hover: squares; null for anywhere on the scene
    proximity: 2,        // 'moveNear': squares
    roll: 'skill:prc',   // or 'none', 'save:dex', 'ability:str', 'dice', 'quick:<id>'
    dice: '',
    dc: 12,
    after: 'chain',      // 'again', 'chain' (this one stops) or 'tile' (the whole tile stops)
    failUses: false,     // true: `after` applies to a failed roll too
    behaviors: [{ type: 'coffee-pub-blacksmith.gatherItems', when: 'success', settings: { items: [item.uuid], quantity: 1 } }]
  }]
});
```

## Behaviours Blacksmith registers

| Type | Settings | What it does |
|---|---|---|
| `coffee-pub-blacksmith.gatherItems` | `items`, `quantity` | Puts the items into the character's inventory. Stops the chain if none could be given |
| `coffee-pub-blacksmith.playSound` | `sound`, `volume` | Plays the sound for the table |
| `coffee-pub-blacksmith.tileVisibility` | `self`, `tiles`, `action` | Shows, hides or flips this tile, any number of others, or both. A reset restores them |
| `coffee-pub-blacksmith.showToast` | `title`, `subtitle`, `icon`, `size`, `animation`, `duration`, `shownTo` | Shows a toast to the player who used the tile, or to everyone |
| `coffee-pub-blacksmith.postToChat` | `title`, `text`, `icon`, `postedTo` | Posts the text as a chat card, to everyone or whispered |
