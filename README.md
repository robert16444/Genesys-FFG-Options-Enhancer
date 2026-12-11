# Genesys FFG Options Enhancer

![Downloads](https://img.shields.io/github/downloads/robert16444/Genesys-FFG-Options-Enhancer/total?style=for-the-badge&label=Downloads) [![Forge Installs](https://img.shields.io/badge/dynamic/json?label=Forge%20Installs&query=package.installs&suffix=%25&url=https%3A%2F%2Fforge-vtt.com%2Fapi%2Fbazaar%2Fpackage%2Fgenesys-ffg-options-enhancer&style=for-the-badge)](https://forge-vtt.com/bazaar)

![Foundry Version](https://img.shields.io/badge/Foundry-v13-orange?style=for-the-badge) ![System](https://img.shields.io/badge/StarWarsFFG-2.0.4-blue?style=for-the-badge)

**Genesys FFG Options Enhancer** is a quality-of-life module for **Foundry VTT** designed for the [Genesys RPG / Star Wars FFG](https://github.com/StarWarsFoundryVTT/StarWarsFFG) system.  
It adds GM and player tools, combat automation, initiative utilities, inventory and currency management, and other QoL improvements while relying on the system's native mechanics wherever possible.

## Features

### GM Tools

#### Roll Request System
- Request skill rolls directly from selected online players.
- Choose:
  - Skill
  - Difficulty
  - Challenge (upgrades)
  - Setback
  - Boost
  - Roll mode (public / private / blind / self)
- Players receive a popup and roll using the **native system roll dialog**.
- Fully respects Genesys dice upgrade rules.

![alt text](images/image-3.JPG)

Accessible from **Token Controls → Request a Roll**

---

#### Critical Injury Manager
- Dedicated GM tool for resolving Critical Injuries.
- Select a token or choose a player character from the list.
- Choose which imported Critical Injury table/type should be used.
- Enter an additional modifier before rolling.
- Existing Critical Injuries automatically add +10 each to the roll.
- The rolled Critical Injury is added directly to the selected character.
- Designed to work with imported Critical Injury entries stored in Foundry folders.

![alt text](images/image-2.JPG)

Accessible from **Token Controls → Critical Injuries**

---

#### GM Roll Fudging
- Optional GM-only tool for secretly changing a failed weapon attack into a successful one.
- The GM can choose how many net Successes the forced result should contain.
- Default value: 1 Success.
- Damage is recalculated using the forced Success count.
- Players see the result as a normal successful attack and are not informed that it was changed.
- Controlled by a separate setting and can be fully disabled.

---

### Player Tools

#### Talent & Spell Search
- Advanced searchable talent/spell browser.
- Searches:
  - Item talents
  - Talents embedded in species / specializations
- Live filtering by name and description.
- Highlighted search terms.
- Expand / collapse descriptions.
- Optional hiding of talents without descriptions.
- Send talent to chat.
- Cast spells / talents:
  - The module looks for an *activation cost* inside the description. The label text is configurable in settings (default: “Koszt aktywacji”; alias supported: “Activation Cost”).
  - Supports multiple levels/variants - shows a picker when several costs are present.
  - **Mana = Force Pool**: the cost is paid from the actor’s Force Pool. If the actor doesn’t have enough, a “Not enough mana” warning is shown and nothing is posted to chat.

Accessible from **Token Controls → Talent Search**

---

#### Item Transfer Between Players
- Right-click items on a character sheet to send **Armour / Gear / Weapons** to another online player.
- Choose how many items from a stack should be transferred.
- Recipient may Accept or Decline.
- Transfer is executed with GM authority to avoid permission conflicts.
- If the recipient already owns a compatible item with the same name, the quantity can be increased instead of creating another duplicate item.

  ![alt text](images/image-1.png)

---

#### Backpack / Bag

- New native Item type: **Backpack / Bag**.

  ![alt text](images/image-9.png)
- A dedicated slot in Equipment on personal actor sheets (character, rival, nemesis or minion).
- Create a backpack in the Items directory, then drag it onto the character or the empty backpack slot. Backpacks may also be dragged from compendia.
- Each actor can carry one backpack or bag. Click its slot to open its dedicated item sheet.
- Store weapons, armour and gear using drag-and-drop or the move buttons. Drag an item back onto Equipment or use the unpack button.

  ![alt text](images/image-11.png)
- Search the backpack contents by item name or type.
- Moving a stack with a button lets you choose the quantity in either direction using up/down and MAX; drag-and-drop always moves the whole stack. Identical items merge with an existing stack at the destination, while different items remain separate.
- Send items directly from a backpack when Item Transfer is enabled, using the existing recipient, quantity and acceptance workflow. Recipients receive items in Equipment.
- Full-stack item identity, quantities, attachments and modifiers are preserved. Items are unequipped when packed, and Character Pilot does not offer packed items for drawing or use.

- Configure name, image, description, price, rarity, own Encumbrance and Encumbrance Threshold bonus.
- Newly created backpacks start with ENC 1 and a +4 threshold bonus; existing configured values are preserved.
- GM-only options independently include or exclude the bag's own weight and its contents from the character's automatic Encumbrance calculation. Both are included by default. Threshold bonuses remain independent. Manual Encumbrance calculation continues to be managed manually.

  ![alt text](images/image-10.png)
- Removing a backpack returns its contents to Equipment without deleting them.
- No nested backpacks or non-equipment item types.

The new item type requires this module to remain enabled. Unpack and remove all Backpack / Bag items before disabling or uninstalling the module from a world.

---

### Combat & Dice Automation

#### Spend Results System
- Spend narrative dice results directly from roll messages.
- Supports:
  - Advantage
  - Threat
  - Triumph
  - Despair
- Positive and negative result spending is handled according to player / GM permissions.
- Spending options change depending on combat or social context.
- Supports automated effects such as:
  - Recovering or suffering Strain
  - Boost and Setback dice on future checks
  - Ability and Difficulty upgrades
  - Effects targeting opponents or allies
  - Critical Injuries
  - Weapon quality activations
- GMs can define additional custom spending options for their campaign.
- Spent symbols are tracked so they cannot be spent twice.

  ![alt text](images/image-5.JPG)

---

#### Character Pilot

**GM effect cleanup:** The *Clear Pilot effects* action removes only temporary statuses that Character Pilot can apply (Prone, Staggered, Disoriented, Immobilized, Invisible, Blinded, Guarded Stance, Cover, and next-check Boost/Setback/Ability/Difficulty upgrades). It matches exact status IDs or Pilot-specific flags, not effect names. Permanent talent effects (`purchased-*`), unrelated Active Effects, and session Obligation penalties are preserved. The confirmation displays the number of eligible effects; if none are present, no other effects are touched.
- Dedicated combat control panel for commonly used actions and maneuvers.
- Tracks current turn resources such as Action and Maneuvers.
- Supports common actions such as:
  - Aim
  - Guarded Stance
  - Take Cover
  - Movement
  - Standing up
  - Drawing / holstering weapons
  - Assisting allies
  - Using inventory items
  - Suffering / recovering Strain
  - Purchasing an additional maneuver with Strain
  - Converting an unused Action into a maneuver
  - Ending the turn
- Handles common temporary combat effects and statuses.
- Temporary Boost / Setback dice and Ability / Difficulty upgrades can be automatically consumed on the next applicable check.
- GM controls are available for target handling and campaign-specific maneuver limits.

  ![alt text](images/image-6.JPG)

---

#### Weapon Roll Automation
- Adds automation for weapon attacks and weapon qualities.
- Supported qualities include:
  - Accurate
  - Auto-Fire
  - Blast
  - Breach
  - Burn
  - Concussive
  - Cortosis
  - Cumbersome
  - Defensive
  - Deflection
  - Disorient
  - Ensnare
  - Guided
  - Inaccurate
  - Inferior
  - Ion
  - Knockdown
  - Limited Ammo
  - Linked
  - Pierce
  - Prepare
  - Slow-Firing
  - Stun
  - Stun Damage
  - Sunder
  - Superior
  - Tractor
  - Vicious
- Passive qualities such as **Accurate, Inaccurate, Cumbersome, Superior and Inferior** can modify the dice pool automatically.
- Active weapon qualities integrate with the Spend Results system where appropriate.

  ![alt text](images/image-4.JPG)

---

#### Automatic Damage Handling
- Successful weapon attacks can be resolved directly from the original roll message.
- Damage uses **Weapon Base Damage + uncancelled Successes**.
- Supports defensive calculations involving:
  - Soak
  - Vehicle Armor
  - Pierce
  - Breach
  - Cortosis
  - Stun Damage
  - Ion damage
  - Multiple hits from qualities such as Auto-Fire and Linked
- Player attacks show a GM-only **Apply Damage** button directly on the original attack roll.
- GM attacks use a GM-only **Publish Damage** control before presenting the result to players.
- Duplicate damage application is prevented.

  ![alt text](images/image-7.JPG)

---

#### Additional Defense Skills
- Configure custom or additional skills to automatically use a target's Defense.
- Each configured skill can independently use:
  - Melee Defense
  - Ranged Defense
- When the configured skill is rolled against a targeted token, the appropriate Defense value is added to the roll as Setback dice.
- Native combat skills already handled by the system are excluded from this configuration to prevent Defense from being applied twice.
- When multiple targets are involved, the module follows the system approach and uses the relevant highest Defense value.

---

#### Combat Carousel
- Optional initiative carousel displayed at the top of the game canvas during combat.
- Designed specifically for the Genesys / StarWarsFFG Generic Initiative Slot system.
- Displays:
  - PC initiative slots
  - NPC initiative slots
  - Free slots
  - Claimed slots
  - Current active slot
  - Current round
- Appropriate free slots can be claimed directly from the carousel.
- Claimed slots display the portrait and name of the character that claimed them.
- Hidden NPC information remains hidden from players.
- Clicking a claimed character can select and focus its token.
- The carousel automatically follows the active initiative slot.
- GM navigation controls allow moving to the previous or next combat turn directly from the carousel.

  ![alt text](images/image-8.JPG)

---

### Economy

#### Currency Manager

**Sending modes (when transferring coins):**
- **Send selected coins:** sends exactly the denominations you specified (e.g., 2 Gold + 3 Silver). If you lack the exact coins, the transfer is blocked. No auto-conversion is performed.
- **Send by value (auto change-making):** removes the equivalent **value** from the sender using conversions (Gold↔Silver↔Bronze) and credits the recipient with the same value. The recipient’s balance is recomposed using the module’s denominations (they may receive a different mix of coins than the unit you selected).

Examples:
- You choose **10 Silver** and select **by value** while you only have **1 Gold** – the module will break the gold into silver and complete the transfer.
- You choose **10 Silver** and select **selected coins** while you have only **1 Gold** – the transfer will **not** go through, because you don’t hold the exact silver coins.

A minimal in-game coin manager with conversion helpers.

- Add / remove / exchange coins (Gold ↔ Silver ↔ Bronze).
- Conversion ratios are configurable (see Settings).
- Auto-refresh when balances change.

Accessible from **Character sheet (Gear & Equipment tab)** — currency symbol on the Gear tab.

  ![alt text](images/image.png)

---

## Module Settings

> Some legacy feature switches reload connected clients; Range Bands and Recovery switches take effect through UI/hook refresh. Always enable the relevant world setting for a new optional feature.

### Language
- **`language`** — Module UI language (English / Polish). Changing this reloads the client UI.

### Talent & Spell Search
- **`activationCostLabel`** — Default label searched inside spell/talent descriptions to detect the activation cost.
  - Default: `Koszt aktywacji` (built-in alias: `Activation Cost`). Comparison is case-insensitive.

### Combat & Automation
- Additional Defense Skills can be configured separately for **Melee Defense** and **Ranged Defense**.
- GM Roll Fudging has its own independent enable/disable setting.
- Combat Carousel has its own independent enable/disable setting.
- Major combat automation systems can be enabled or disabled independently according to the needs of the world.

### Feature Toggles
- **`enableCurrency`** — Enable Currency Manager (UI and hooks). *Default: on.*
- **`enableItemSend`** — Enable Item Transfer between players. *Default: on.*
- **`enableTalentSearch`** — Enable Talent/Spell Search tool. *Default: on.*
- **`enableRequestRolls`** — Enable Request-a-Roll tool (GM). *Default: on.*
- Additional feature toggles are available for the module's combat, damage, result-spending, carousel and GM utility systems.

### Currency Manager
- **`silverPerGold`** — How many silver equal **1 gold** (default: 10).
- **`copperPerSilver`** — How many copper equal **1 silver** (default: 10).

---

## Localization

- Full module UI is available in **English** and **Polish**.
- Buttons, settings, dialogs, warnings, tooltips and module-specific combat controls are localized.
- Translation files are stored in:
  - `lang/en.json`
  - `lang/pl.json`

---

## Supported Systems

- ✅ **Star Wars FFG**

The module is designed to use the StarWarsFFG system's existing dialogs, actors, combat slots and roll mechanics wherever possible instead of replacing them.

---

### Session Obligation Manager (GM)

Accessible through **Token Controls → Session Obligations** (balance-scale icon). Can be disabled independently in the module settings. Available in English and Polish.

1. Check the characters participating in the session. The manager initially suggests characters assigned to players or owned by non-GM users; you can adjust the list.
2. Use **Sync from sheets** to import `obligation` items with their `system.magnitude` from the selected character sheets. You can also add/edit/remove/reorder entries manually. An entry may be assigned to *Unassigned* to represent an Obligation that does not penalize a character.
3. **Roll d100 and apply** performs a public Foundry percentile roll and resolves entries in the displayed order. On a hit, the responsible PC loses **2** Strain Threshold and the rest of the selected party lose **1** for that session. For doubles (11, 22, …, 99, and 00 represented as 100), reductions become **4 / 2**. Rolls outside the table, or an unassigned entry, impose **no reduction** and clear previous Obligation penalties.
4. **GM override** permits custom reductions for an affected PC and the rest of the party; alternatively, type a value in each actor's individual reduction field and click **Apply individual values**.
5. **Clear all penalties** removes the module's session effects from all actors and resets the displayed last roll. This does not alter current strain or pre-existing non-Obligation effects.

Penalties are applied as **named Active Effects** modifying `system.stats.strain.max`, not by overwriting the actor's permanent maximum. Re-rolling and GM overrides replace the module's previous effects instead of stacking them. Data is saved as a GM-controlled world setting and shared with connected GMs.

**Important:** Obligation is an *Edge of the Empire* / Star Wars FFG mechanic. For a Genesys campaign, use it when that mechanic is part of your game's rules. If the total Obligation exceeds 100, only values in the percentile range 1–100 can be reached; the UI warns you when later entries are outside that range.

---

### Range Bands & Movement Tracker

**Optional: disabled by default.** Enable **Range Bands overlay** under *Configure Settings → Module Settings → Genesys FFG Options Enhancer*. A range preview appears when you select a token belonging to a character you own; GMs may select any actor token. The preview works even when Character Pilot is closed.

**What is drawn:**

- Engaged, Short, Medium, and (optionally) Long/Extreme concentric boundaries around the selected token. By default, distant bands are hidden to keep the scene readable.
- An emphasized reachable area for a **one-maneuver (Short)** or **two-maneuver (Medium)** *visual estimate*. This selection does **not** deduct maneuvers from Character Pilot or limit actual token movement.
- The token's **original position** is remembered in a scene token flag as soon as movement begins. Moving the token does not cause the circles to follow it: the movement's origin stays in place.
- A visible trail of visited positions and a current-position marker. The trail and starting point survive token re-selection and reloading the scene. Saved trail points are bounded to limit data growth.
- A small on-map panel showing current range, displacement from the origin and accumulated movement; **New start position**, **1/2 maneuvers**, and **Hide**. These controls also appear under **Character Pilot → Range Bands & Movement Tracker**.

**GM settings (world):** two main toggles (**Range Bands Overlay** and **Smart Distances & Attacks**) and one **Configure Range Bands** button. That editor offers Compact, Standard and Wide radius presets, or Custom for individual Engaged/Short/Medium/Long/Extreme sizes (grid-cell units), plus Long/Extreme visibility, fill opacity, map controls, round reset and the targeting line. Previous world radii and preferences are retained. **Client controls:** personal visibility and 1/2 maneuver preview live in the Character Pilot and map badge rather than the global settings list. After saving a GM option, accept the world reload prompt to apply settings across clients.

**How to use:** select a token → visually plan movement → drag it → the original starting point and movement rings remain where movement began. After taking another move, the path continues. Click **New start position** when starting a fresh movement; if the auto-reset option is enabled, the display starts from the character's current position in the next combat round. When outside combat, manual reset is available at any time.

**Rules note:** Genesys/StarWarsFFG uses *narrative* range bands, not fixed distances. The default ring radii are **approximate visualization presets** (Engaged 1, Short 6, Medium 24, Long 60, Extreme 120 grid cells), not official fixed distances. The GM should tune them to the scene and apply normal maneuver/range-band rules. The preview does not account for walls, line of sight, elevation, difficult terrain, or movement along winding paths, and intentionally does not block movement. It is a visual aid, not a substitute for GM adjudication.

**Technical note:** This feature draws read-only PIXI graphics on Foundry's interface canvas without adding Active Effects or altering strain, actor, or combat data. Only movement-origin/trail data is stored on the moved Token Document. The implementation uses Foundry v13/v14 document/canvas hooks and PixiJS 7/8-compatible drawing. Static and mocked tests have passed, but in-game validation in Foundry v13/v14 is still recommended before a public release.


---

## Range Bands 2.0 - Smart Distances & Attack Guidance

**Both switches default to OFF:** (1) `rangeEnabled` - original overlay, and (2) `rangeSmartEnabled` - 2.0 targeting. Configure in *Foundry → Settings → Configure Settings → Module Settings → Genesys FFG Options Enhancer*. Use the single **Configure Range Bands** submenu for optional preferences including `rangeSmartTargetLine`; after changing settings, reload the world when prompted.

**How to use:**

1. Activate both feature settings. Select one of your character's tokens (GM may select any token).
2. **Target** an enemy or another token using Foundry's regular target control (`T`). The map's Range panel shows estimated range, footprint-to-footprint distance in grid cells, base ranged attack difficulty, and an estimated maneuver reminder.
3. Select the equipped/available weapon using the dropdown in the map's Range panel or Character Pilot. The UI checks the weapon's `system.range.adjusted` (with fallback to `system.range.value`), plus melee-vs-ranged skill behavior, and warns if the target is out of reach. Weapon availability and range are advisory, not a line-of-sight decision.
4. Click **Roll attack check** to open the **native StarWarsFFG roll builder** for that weapon skill and the estimated difficulty. A missing skill is reported instead of assuming a different skill. Existing automation from the system and other modules is left intact.

**Base difficulty:** Engaged/Short = Easy (1 purple), Medium = Average (2), Long = Hard (3), Extreme = Daunting (4); melee checks use Average (2) and require Engaged. **Shooting at Engaged** may have additional weapon-specific penalties (the overlay warns; it does not assume a modifier). The GM retains authority over defense, cover, verticality, line of sight, environmental setbacks, and all narrative exceptions.

**Distances are not official meters or grid units.** They are scene-specific approximate mappings to Genesys abstract range bands, measured between token **footprints** rather than token centers. Engaged can be determined narratively even if a token gap looks slightly larger. The movement preview (from v1.3.0) remains a *visual estimate* rather than actual maneuver enforcement; Long/Extreme movement costs and path terrain require GM decisions.

## Recovery & Healing Manager

**Disabled by default:** activate `recoveryEnabled` in module settings. Once enabled, the **Recovery & Healing** tool appears in *Token Controls* for all users, and in **Character Pilot**. Recovery settings are independent of the Range Bands switches.

### Long Rest - unanimous party vote

1. The GM opens Recovery & Healing and checks the **characters to recover**. The initial suggestion is based on players' assigned/owned character sheets; select exactly the desired party, not every NPC.
2. The primary active GM clicks **Propose Long Rest**. A persistent rest voting panel appears for **each currently active non-GM player**, whether or not they have multiple characters. The voter list is snapshotted when the vote begins. Players who reconnect can still see their pending vote. The GM can see each player's readiness in the manager.
3. Each player clicks **Yes, rest** or **No, continue**. Any No immediately declines the proposal. Without **all Yes**, **no healing and no world time advancement** occurs. The GM can also cancel an outstanding vote. If a player disconnects, the vote remains pending and can be cancelled/restarted by the GM.
4. On unanimous Yes, **one primary GM** applies the night's rest to the GM's selected character sheets: subtract **1 from suffered Wounds** (minimum zero), set **suffered Strain to 0**, and then call `game.time.advance(28800)` (8 in-world hours). A chat summary is posted. The original thresholds, Active Effects (including session Obligations), Critical Injuries, and equipment stay unchanged.
5. The vote outcome is saved in Foundry world settings. Every applied character stores the vote ID in a dedicated module flag to prevent the same vote from applying twice. If a document or world-time update fails, the operation stops in an **Error** state, shows diagnostic information, and does not silently retry. **GM should inspect actor values and the clock** before requesting another rest after a partial failure.

Only active non-GM players are eligible to vote; GMs do not cast votes. The rest cannot be requested while combat is actively running. Disabling the feature hides its interface; it does not erase characters' stats.

### Recover Strain after an encounter

- Choose an owned character (GM may choose anyone). The player chooses **Cool** or **Discipline** by clicking one of two skill cards. Both cards preview the character's **actual native dice pool**, including skill modifiers. Then click **Open native roll** for a Simple (zero-difficulty) check. Players with suffered Strain are prompted automatically when the GM starts a new recovery encounter (including when a combat is deleted).
- Read the net Successes on the result, enter that number, and click **Apply recovery**. Every Success removes **1 suffered Strain**. The amount cannot drop below zero.
- **Once per character per encounter**. When a combat ends (Combat deleted), the primary GM advances the recovery encounter marker; for narrative/non-combat scenes, use the GM button **Start new recovery encounter**.

### Medicine

- GM chooses **healer** and **patient** or checks **Treat myself** to lock the patient to the healer. The difficulty is calculated from the patient's wounds: **1** if at or below half Wound Threshold, **2** above half, **3** if over threshold; **+2** for self-treatment and **+1** for missing tools. The final difficulty is **capped at 5**. The same cap applies to Critical Injury Medicine checks.
- Click **Open native roll**, check the result and enter **net Successes** and **net Advantages**. Click **Apply Medicine results**: each Success heals 1 suffered Wound, each Advantage removes 1 suffered Strain. **Once per patient per encounter**.
- **Critical Injury treatment** has a separate section below standard Medicine. Select a specific `criticalinjury` item on the patient, open a native Medicine check whose difficulty equals the item's `system.severity` (+2 self-treatment, +1 without tools), and enter net Successes. **1+ success** removes that one item; failure stores a last-attempt timestamp and blocks another Medicine treatment of **that same Critical Injury for seven in-world days**. An ordinary Long Rest does not remove Critical Injuries. The existing Critical Injury Manager still applies new injuries.

**Why manual results?** The native StarWarsFFG dice builder remains the source of rolls, including talents and modifiers. The Recovery Manager intentionally does not assume chat messages belong to its check or read an unrelated roll automatically. The GM must check results before applying Medicine.

---

## Contributing / New Languages

Want to add a new translation? Awesome! Please **contact me** and I’ll help you get started. The language dictionaries live in `lang/en.json` and `lang/pl.json` and the module uses a simple `Lang.t("...")` lookup everywhere.
