# Campaign API

**Audience:** module authors consuming Blacksmith's campaign context.

Blacksmith exposes a normalized campaign API for other Coffee Pub modules so they do not need to read raw settings or resolve party actors themselves.

## Access

```js
const api = game.modules.get('coffee-pub-blacksmith')?.api;
const campaign = api?.campaign?.getCampaign?.();
```

## Console Testing

```js
const api = game.modules.get('coffee-pub-blacksmith')?.api;

console.log('Campaign API:', api?.campaign);
console.log('Full Campaign:', api?.campaign?.getCampaign?.());
console.log('Core:', api?.campaign?.getCore?.());
console.log('Geography:', api?.campaign?.getGeography?.());
console.log('Party:', api?.campaign?.getParty?.());
console.log('Party Leader:', api?.campaign?.getPartyLeader?.());
console.log('Rulebooks:', api?.campaign?.getRulebooks?.());
console.log('Journal Defaults:', api?.campaign?.getJournalDefaults?.());
console.log('Prompt Context:', api?.campaign?.getPromptContext?.());
```

Quick readable dump:

```js
const campaign = game.modules.get('coffee-pub-blacksmith')?.api?.campaign?.getCampaign?.();
console.log(JSON.stringify(campaign, null, 2));
```

## Methods

### `campaign.getCampaign()`

Returns the full normalized campaign object:

```js
{
  core: {
    name: string,
    rulesVersion: string,
    customRulebooks: string,
    rulebooks: {
      configuredCount: number,
      compendiums: [
        {
          id: string,
          label: string,
          package: string,
          type: string
        }
      ]
    }
  },
  geography: {
    realm: string,
    region: string,
    site: string,
    area: string
  },
  party: {
    name: string,
    configuredSize: number,
    memberCount: number,
    members: [
      {
        id: string,
        uuid: string,
        name: string,
        img: string,
        actorType: string,
        level: number | null,
        className: string | null,
        classes: string[]
      }
    ],
    source: 'partyActor' | 'settings',
    actor: { id: string, uuid: string, name: string, img: string } | null,
    summary: {
      averageLevel: number | null,
      levels: number[],
      classNames: string[]
    }
  },
  journal: {
    narrative: {
      folder: string,
      imagePath: string,           // note: no cardImage — see below
      characterImagePath: string
    },
    encounter: {
      folder: string,
      cardImage: string,           // encounter DOES have cardImage
      imagePath: string
    }
  }
}
```

### Data Semantics

#### `core`

- `name`
  - Source setting: `Campaign Settings > Core > Campaign Name`
  - The campaign name used as shared context for prompts and imports.
  - This should be the user-facing campaign title, not a sourcebook or setting name.
  - Good examples:
    - `Shadows Over Blackstone`
    - `The Ashen Crown Campaign`
- `rulesVersion`
  - Source setting: `Campaign Settings > Core > Rules Version`
  - The selected rules era for the campaign.
  - Current values are:
    - `2024` for Modern Rules
    - `2014` for Legacy Rules
  - Consumers should treat this as a rules-behavior hint, not as a complete system identifier.
  - This should reflect which D&D 5e rules revision the campaign is actually using, especially when other modules need to know whether 2014 or 2024 assumptions apply.
- `customRulebooks`
  - Source setting: `Campaign Settings > Core > Custom Rulebooks`
  - Freeform supplemental rules text entered by the GM.
  - Intended for books, supplements, houserule packets, or campaign documents not represented by selected compendium packs.
  - This is best used for:
    - unofficial supplements
    - house rules packets
    - campaign PDFs
    - rulings that are not represented by a compendium selector
  - This should be plain descriptive text, not a JSON blob or comma requirements list.
- `rulebooks.configuredCount`
  - Source setting: `Campaign Settings > Core > Number of Rulebooks`
  - How many rulebook-compendium dropdowns the GM chose to expose in settings.
  - This is configuration shape, not guaranteed content.
- `rulebooks.compendiums`
  - Source setting: `Campaign Settings > Core > Rulebook 1..N`
  - The actual selected rulebook compendiums, resolved into metadata objects.
  - These represent the structured rules corpus the campaign is expected to use.
  - Consumers should prefer these over parsing `customRulebooks`.
  - These should point at the compendiums that actually represent the campaign's active rules references.
  - Typical examples:
    - `Player's Handbook`
    - `Dungeon Master's Guide`
    - `Xanathar's Guide to Everything`
    - `Tasha's Cauldron of Everything`

#### `geography`

- `realm`
  - Source setting: `Campaign Settings > Geography > Realm`
  - Broad world, plane, or major setting scope, such as `Faerun` or `Eberron`.
  - This should describe the highest-level campaign location context.
- `region`
  - Source setting: `Campaign Settings > Geography > Region`
  - Large political or geographic area within the realm, such as a kingdom, coast, or territory.
  - This should narrow the campaign context beneath the realm, but still remain broader than a single city or dungeon.
- `site`
  - Source setting: `Campaign Settings > Geography > Site`
  - Specific place within the region, such as a city, keep, mine, temple, or dungeon.
  - This should identify the main location the campaign or current arc centers on.
- `area`
  - Source setting: `Campaign Settings > Geography > Area`
  - Localized sub-area within the site, such as a room, chamber, district, street, or encounter zone.
  - This should be the most granular campaign-location hint you want prompts or imports to inherit by default.

These fields are intended as campaign context. They should not be assumed to match the currently active Foundry scene.

#### `party`

**Where the party comes from.** When the world has a dnd5e **Primary Party** (a group actor, `game.actors.party`), it
is the whole source: `name` is the group's name and `members` are its player characters, in the group's order, and
the Party settings below are ignored. Otherwise the Party settings are the source. The two are never mixed, so the
name and the members always describe the same party. `source` says which applied.

Members are the group's **player characters**, not every creature in it: a familiar travelling with the group is
not listed. For the roster that includes it, use `api.party.resting()` ([api-party.md](api-party.md)).

- `name`
  - Source setting: `Campaign Settings > Party > Party Name`
  - The configured party name used as campaign context.
  - This should be the table-facing party title if one exists.
  - Good examples:
    - `The Gloamwalkers`
    - `Company of the Broken Pike`
- `configuredSize`
  - Source setting: `Campaign Settings > Party > Party Size`
  - The number of party-member dropdowns exposed in settings.
  - This is the intended party size, even if some slots are still empty.
  - This should reflect how many player-character slots you want Blacksmith to track, not how many NPC companions happen to be present this week.
- `memberCount`
  - The number of valid actor selections currently configured.
  - With a primary party, `configuredSize` and `memberCount` are both the number of its player characters: a group
    actor has no slots.
- `source`
  - `'partyActor'` when the dnd5e primary party supplied the name and members, `'settings'` when the Party settings did.
- `actor`
  - The primary party's group actor as a plain descriptor (`id`, `uuid`, `name`, `img`), or `null` when the world has
    none. Resolve it with `fromUuid` or `game.actors.get`. `api.party.actor()` returns the live Actor.
  - Consumers should use this for actual resolved membership.
- `members`
  - Source setting: `Campaign Settings > Party > Party Member 1..N`
  - Resolved actor summaries in configured order.
  - This is the main data other modules should consume instead of doing their own actor lookup from settings.
  - These should generally be the party's player-character actors, or whatever set of actors you want other Coffee Pub modules to treat as the canonical party roster.
- `members[].id`
  - World actor id.
- `members[].uuid`
  - Full actor UUID for durable linking.
- `members[].name`
  - Actor display name.
- `members[].img`
  - Actor image for lightweight display use.
- `members[].actorType`
  - Foundry/system actor type, such as `character`.
- `members[].level`
  - Best-effort derived level.
  - May be `null` if the system or actor data does not expose a clear level.
- `members[].className`
  - Human-readable joined class label, if derivable.
- `members[].classes`
  - Best-effort class list as individual strings.
- `summary.averageLevel`
  - Average of resolved member levels when available.
  - May be `null` if no levels can be derived.
- `summary.levels`
  - Raw numeric levels used to compute the average.
- `summary.classNames`
  - Unique class names present across resolved party members.

#### `journal`

- `journal.narrative.folder`
  - Source setting: `Imports > Journal > Narrative > Narrative Folder`
  - Default folder used for narrative journal generation/import.
  - This should be the journal folder where generated narratives should land by default.
- `journal.narrative.imagePath`
  - Source setting: `Imports > Journal > Narrative > Custom Image`
  - The resolved narrative image path.
  - **There is no `journal.narrative.cardImage`.** Earlier versions of this page documented one, along with a `Narrative > Card Image` settings control. Both are gone: the narrative card-image setting was collapsed into `imagePath` and is no longer registered. Its only surviving trace is a one-line legacy read inside `resolveNarrativeImagePath()`, which migrates the old value forward. Reading `.cardImage` off narrative returns `undefined` — silently, because `getSettingSafely` returns a default for unregistered keys rather than throwing. The **encounter** side genuinely does still have `cardImage`.
- `journal.narrative.characterImagePath`
  - Source setting: `Imports > Journal > Narrative > Character Image`
  - Default character image for generated narratives. Exposed as `narrativeCharacterImagePath` in `getPromptContext()`.
- `journal.encounter.folder`
  - Source setting: `Imports > Journal > Encounter > Encounter Folder`
  - Default folder used for encounter journal generation/import.
  - This should be the journal folder where generated encounters should land by default.
- `journal.encounter.cardImage`
  - Source setting: `Imports > Journal > Encounter > Default Encounter Card Image`
  - Selected built-in encounter card image path or `custom` or `none`.
  - This should be one of:
    - a built-in image selection
    - `custom`
    - `none`
- `journal.encounter.imagePath`
  - Source setting: `Imports > Journal > Encounter > Custom Image`
  - Custom encounter image path used when `cardImage === 'custom'`.
  - This should be a valid Foundry asset path only when the encounter card image mode is `custom`.

## Settings Mapping

This section maps the normalized API fields back to the settings users actually configure. It is intended to help other module authors understand both where the data comes from and what kind of content the GM is expected to place there.

### Campaign Settings > Core

- `Campaign Name` -> `campaign.getCore().name`
  - Expected content: the table-facing name of the active campaign.
  - Use this as narrative context, not as a compendium or system identifier.
- `Rules Version` -> `campaign.getCore().rulesVersion`
  - Expected content: which D&D 5e rules revision the campaign is running under.
  - Current supported values:
    - `2024`
    - `2014`
- `Number of Rulebooks` -> `campaign.getCore().rulebooks.configuredCount`
  - Expected content: how many rulebook selectors the GM wants available.
  - This shapes the settings UI and indicates the intended breadth of structured rulebook selection.
- `Rulebook 1..N` -> `campaign.getCore().rulebooks.compendiums`
  - Expected content: selected rulebook compendium packs that represent the structured rules corpus for the campaign.
  - Consumers should prefer these over parsing freeform text.
- `Custom Rulebooks` -> `campaign.getCore().customRulebooks`
  - Expected content: supplemental freeform rules references that are not represented by the selected compendium packs.
  - Good uses include house rules, third-party books, campaign documents, or short notes about special rules in effect.

### Campaign Settings > Geography

- `Realm` -> `campaign.getGeography().realm`
  - Expected content: world-, plane-, or setting-level location context.
- `Region` -> `campaign.getGeography().region`
  - Expected content: kingdom-, coast-, territory-, or province-level context.
- `Site` -> `campaign.getGeography().site`
  - Expected content: city, dungeon, keep, temple, mine, settlement, or similarly specific location.
- `Area` -> `campaign.getGeography().area`
  - Expected content: the most local default location context, such as a district, room, street, or zone.

### Campaign Settings > Party

- `Party Name` -> `campaign.getParty().name`
  - Expected content: the canonical party name, if the group uses one.
- `Party Size` -> `campaign.getParty().configuredSize`
  - Expected content: how many party member slots should be tracked in settings.
- `Party Member 1..N` -> `campaign.getParty().members`
  - Expected content: the actor selections representing the campaign's actual party roster.
  - These should usually be player characters rather than generic reference actors.

### Imports > Journal > Narrative

- `Narrative Folder` -> `campaign.getJournalDefaults().narrative.folder`
  - Expected content: the default journal folder for generated/imported narrative entries.
- `Custom Image` -> `campaign.getJournalDefaults().narrative.imagePath`
  - Expected content: a valid asset path.
- `Character Image` -> `campaign.getJournalDefaults().narrative.characterImagePath`
  - Expected content: a valid asset path.
- *(A narrative `Card Image` control was listed here. It no longer exists — the setting is not registered.)*

### Imports > Journal > Encounter

- `Encounter Folder` -> `campaign.getJournalDefaults().encounter.folder`
  - Expected content: the default journal folder for generated/imported encounter entries.
- `Default Encounter Card Image` -> `campaign.getJournalDefaults().encounter.cardImage`
  - Expected content: a built-in image choice, `custom`, or `none`.
- `Custom Image` -> `campaign.getJournalDefaults().encounter.imagePath`
  - Expected content: a valid asset path only when the selected encounter card image mode is `custom`.

### `campaign.getCore()`

Returns the `core` block only.

### `campaign.getGeography()`

Returns the `geography` block only.

### `campaign.getParty()`

Returns the normalized `party` block only.

### `campaign.getPartyLeader()`

Returns the configured party leader with the user and actor already resolved:

```js
{
  userId: string,        // '' if unset
  actorId: string,       // '' if unset
  user: User | null,     // resolved from userId
  actor: Actor | null,   // resolved from actorId
  name: string | null,   // actor name, falling back to user name
  isCurrentUser: boolean // true if the current user is the leader
}
```

- Source setting: `partyLeader` (hidden; set via the Blacksmith menubar, not the settings sheet).
- `isCurrentUser` is the field most consumers want for permission checks such as "may this user start a vote?".
  It requires a configured **`actorId`** and then either the stored `userId` matching the current user **or**
  the current user owning the leader's actor — i.e. `!!leader.actorId && (leader.userId === game.user?.id || !!actor?.isOwner)`.
  The ownership fallback matters because legacy worlds sometimes stored the GM's `userId` here.
  **Note the leading `actorId` requirement**: a leader configured with a `userId` but no `actorId` yields
  `false` even for that very user. (This page previously omitted that clause. The guard is deliberate — it
  mirrors `isCurrentUserPartyLeader()`, which has the identical `if (!leader?.actorId) return false;` check.)
- Returns the same shape with empty/null fields when no leader is configured; it never throws.

### `campaign.getRulebooks()`

Returns `campaign.getCore().rulebooks`.

### `campaign.getJournalDefaults()`

Returns the `journal` block only.

### `campaign.getPromptContext()`

Returns a flattened helper object for prompt/template replacement:

```js
{
  campaignName,
  rulesVersion,
  rulebooks,
  partyName,
  partySize,
  partyLevel,
  partyMakeup,
  partyClasses,
  realm,
  region,
  site,
  area,
  narrativeFolder,
  narrativeImagePath,
  narrativeCharacterImagePath,
  encounterFolder,
  encounterCardImage,
  encounterImagePath
}
```

This object has no `narrativeCardImage` key; the narrative character image field is `narrativeCharacterImagePath`.

### Prompt Context Semantics

- `campaignName`
  - Prompt-ready campaign title.
- `rulesVersion`
  - Prompt-ready rules era value (`2024` or `2014`).
- `rulebooks`
  - Flattened comma-delimited text built from selected rulebook compendium labels plus `customRulebooks`.
- `partyName`
  - Prompt-ready party title.
- `partySize`
  - Prompt-ready size.
  - Uses resolved `memberCount` first, then falls back to `configuredSize`.
- `partyLevel`
  - Prompt-ready level string.
  - Uses derived party average level when available, then falls back to the hidden legacy setting for backward compatibility.
- `partyMakeup`
  - Prompt-ready party description.
  - Uses selected party actors first, then falls back to the hidden legacy freeform makeup string.
- `partyClasses`
  - Prompt-ready comma-delimited list of unique class names derived from the selected party actors.
- `realm`, `region`, `site`, `area`
  - Prompt-ready geography values.
- `narrativeFolder`, `narrativeImagePath`, `narrativeCharacterImagePath`
  - Narrative journal defaults flattened for prompt/template replacement.
- `encounterFolder`, `encounterCardImage`, `encounterImagePath`
  - Encounter journal defaults flattened for prompt/template replacement.

## Notes

- The API is read-only.
- Party name and members come from the dnd5e primary party when the world has one, else from the Party settings. See `party` above.
- Rulebooks are built from selected rulebook compendiums plus the freeform `Custom Rulebooks` setting.
- Modules should prefer this API over direct `game.settings.get('coffee-pub-blacksmith', ...)` reads for campaign and party context.
- `partyLevel` and `partyMakeup` still include a legacy fallback path for existing worlds while the new party-member settings are adopted.
- Rulebook compendiums are a separate mapping from the main Compendium Mapping. For monsters, items, spells, features, and other content lookups — including turning plain text into a UUID — see [api-compendiums.md](api-compendiums.md).
