# DCC Loot Forge — Foundry VTT module

![Crawler Terminal logo](logo.png)

## About — in the author's own words

The Dungeon Crawler Carl Loot Forge was created as a companion module for the Achievement forge, built to reward(punish) the players for the actions taken to gain an achievement. The Game Master writes a prompt, picks the type of loot box and sends it off to the Forge to be built. Once it returns you'll see just whats inside of it and able to hand it out to the crawler it belongs to or toss it for another. The items were designed to work with the Renegade DCC system on Foundry so they should fit on the character directly. House mode needs no keys; own-key mode lets you choose Anthropic, OpenAI, or your own compatible endpoint. Example: the prompt "a Bronze box for the crawler who held the jazz club door" might return the Stagehand's Grip Gloves, +1 to climbing and hauling, with a bottle of smelling salts beside them.


Type what happened at the table and pick a box tier. The LLM invents the
loot box's contents — one real magic item scaled to the tier, plus
optionally one minor consumable — and you get a card in chat:
**Give to Crawler** to hand the box to that crawler, or **Post to Chat**
for the whole table.

DCC Loot Forge is the sister module to
[DCC Achievement Forge](https://github.com/INTJoe/dcc-achievement-forge):
that one forges the achievement announcement, this one forges the box that
comes with it. There is no voice in this module.

## The Dungeon Crawler Carl system

In a world running the **Dungeon Crawler Carl** game system by Renegade
Game Studios (system id `dungeon-crawler-carl`), the forge builds the real
thing:

- Each generated gear or weapon becomes a genuine world **Item** (with its
  slot, quantity, and — for weapons — its attack defaults) in an item
  folder named **Loot Forge**.
- The box itself becomes a native **lootBox** item at the chosen tier,
  referencing those items as its contents.
- **Give to Crawler** copies the box onto that crawler's actor. The
  system's own rules take it from there: the crawler opens the box from
  their sheet, the contents land in their inventory, and the box is gone.

Bonuses live in the item descriptions, because the system has no numeric
bonus fields. The tier scale the forge uses, stated in each item's
description: Bronze is trinket-grade with a small situational effect,
Silver about +2 to a stat, Gold +3 to +5, Platinum about +5%, Legendary
about +10%, Celestial about +20%. Boxes never contain gold or currency —
the system has no currency field; a box holds items only.

In a world running any **other** system, nothing is created: the forge
shows the generated contents as a plain chat card and warns you that
native loot boxes need the Dungeon Crawler Carl system.

## Install

1. Unzip `dcc-loot-forge.zip` into your Foundry `Data/modules/` folder
   (or copy the `dcc-loot-forge` folder there). The folder name must stay
   `dcc-loot-forge`.
2. Restart Foundry, open your world, go to **Manage Modules**, and enable
   **DCC Loot Forge**.
3. Target: Foundry v12–v13. Native loot boxes additionally need the
   Dungeon Crawler Carl system (a v14-targeted system also works — the
   module only uses its item types).

## House mode (default) — works out of the box

By default the module runs in **house mode**: it calls the author's hosted
forge service (the same service the Achievement Forge uses), which holds
the API key server-side and returns the generated contents. No keys, no
setup — install, enable, forge.

House mode is rate-limited and daily-capped, and the author can switch it
off at any time. If you would rather run on your own credits, switch
**Mode** to `own` in the module settings and fill in your own provider
key as described below; the module then calls the API directly from your
machine.

## One-time setup (GM only, own mode)

Open **Settings → Module Settings → DCC Loot Forge**, set **LLM
Provider** to the service you want to use, and fill in that provider's
key and model as described in the next section. Keys are client-scoped
settings: stored only in your browser profile on your machine, never in
the world data and never shown to players.

Nothing is sent anywhere until you forge a box. Each forge costs a small
amount of credit with your provider (one short generation), or nothing at
all on a local endpoint.

## Choosing your own LLM (own-key mode)

In own mode the forge can run on any of three providers — pick one with
the **LLM Provider** setting and fill in only that provider's fields:

- **Anthropic** — **Anthropic API Key**, and **Anthropic Model**
  (defaults to `claude-sonnet-5`; any current Anthropic model id works).
- **OpenAI** — **OpenAI API Key**, and **OpenAI Model** (defaults to
  `gpt-4o`; any OpenAI chat model that supports JSON mode works).
- **Custom (OpenAI-compatible)** — any endpoint that speaks the
  OpenAI chat-completions API. Set **Custom Base URL** (e.g.
  `http://localhost:11434/v1` for Ollama, or your LM Studio server URL),
  **Custom Model** to the model name that endpoint should run, and
  **Custom Endpoint API Key** only if the endpoint asks for one — local
  endpoints usually don't.

All three get the same prompt and the same output checks, so the boxes
come out in the same shape whichever provider you run. House mode is
unaffected: it always uses the author's hosted service.

## Use

- Click the **Forge Loot Box** button above the chat input, or the
  box-open tool in the token scene controls. GMs only.
- Or make a script macro containing:
  `game.modules.get('dcc-loot-forge').api.open()`
- Write the prompt with the crawler's name in it, e.g.
  *"Marcus pried open the stage door with his tire iron"*, pick the tier,
  and optionally fill in the crawler name field (the prompt alone works —
  the field just wins if both are given).
- In a Dungeon Crawler Carl world, the draft card appears whispered to
  you. Check the contents, then Give it or Post it. The forged items stay
  in the **Loot Forge** folder afterwards, so a box can be re-given or
  inspected later.

## Support

Found a bug, or have a question or an idea? Open an issue on the GitHub
repo: https://github.com/INTJoe/dcc-loot-forge/issues

The game this module was built for lives at the Crawler Terminal —
https://dcc.thebinaryworlds.com — the player companion for the World
Dungeon, with crawler sheets, loot boxes, session recaps, and the show
itself.

It helps to include your Foundry version and what you were doing when it
broke — and, if you can, the console line that mentions `dcc-loot-forge`
(press F12, then the Console tab). That line usually names the problem
outright.

Support is best-effort by the author. House mode runs on the author's own
credits, so it is rate-limited and can be paused if it is abused.
