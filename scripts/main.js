/**
 * DCC Loot Forge - standalone Foundry VTT module, sister to DCC Achievement Forge.
 *
 * Flow: the GM types a plain prompt naming the crawler and picks a box tier
 * ("Marcus pried open the stage door with his tire iron"). An LLM invents the
 * box's contents (one real magic item, optionally one name-only consumable).
 * In a world running the Dungeon Crawler Carl system (id
 * "dungeon-crawler-carl", by Renegade Game Studios) the module builds real
 * native Items - the contents as gear/weapon items and a lootBox item that
 * references them - in a "Loot Forge" item folder, and the GM gets a private
 * draft card in chat: Give to Crawler copies the box onto that crawler's
 * actor (where the system's own rules let them open it), Post to Chat shows
 * the table. In any other system nothing is created; the contents are shown
 * as a plain chat card with a warning.
 *
 * No website, no sync, no voice. API keys live in client-scoped module
 * settings on the GM's own machine and are never sent to players.
 */

const MODULE_ID = "dcc-loot-forge";
const FLAG = "dccLootBox";
const TARGET_SYSTEM_ID = "dungeon-crawler-carl";
const LOOT_FOLDER_NAME = "Loot Forge";

const TIERS = ["bronze", "silver", "gold", "platinum", "legendary", "celestial"];
const SLOTS = ["pack", "head", "torso", "arms", "hands", "legs", "feet", "rightHand", "leftHand", "twoHands", "held"];
const STATS = ["strength", "intelligence", "constitution", "dexterity", "charisma"];
const KINDS = ["gear", "weapon", "name"];

/* ---------------------------------- settings --------------------------------- */

function setting(key) {
  return game.settings.get(MODULE_ID, key);
}

Hooks.once("init", () => {
  const base = { scope: "client", config: true, type: String, default: "" };
  game.settings.register(MODULE_ID, "mode", {
    ...base,
    name: "Mode: house or own",
    default: "house",
    hint: "\"house\" (default) uses the author's hosted service - no keys needed, works out of the box. \"own\" calls the LLM provider you pick below directly, with your own key."
  });
  game.settings.register(MODULE_ID, "houseEndpoint", {
    ...base,
    name: "House Service Endpoint",
    default: "https://dcc.thebinaryworlds.com/forge-api/loot",
    hint: "Only used in house mode."
  });
  game.settings.register(MODULE_ID, "houseToken", {
    ...base,
    name: "House Service Token",
    default: "af997e42c4729034",
    hint: "Turnstile token for the house service. It ships with the module; it is not a secret."
  });
  game.settings.register(MODULE_ID, "llmProvider", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingProvider"),
    default: "anthropic",
    hint: game.i18n.localize("DCCLOOT.SettingProviderHint"),
    choices: {
      anthropic: "Anthropic",
      openai: "OpenAI",
      custom: "Custom (OpenAI-compatible)"
    }
  });
  game.settings.register(MODULE_ID, "anthropicKey", {
    ...base,
    name: "Anthropic API Key (GM only, stays on this machine)",
    hint: "Used in \"own\" mode with the Anthropic provider to invent the box contents. Stored client-side for your user only."
  });
  game.settings.register(MODULE_ID, "anthropicModel", {
    ...base,
    name: "Anthropic Model",
    default: "claude-sonnet-5",
    hint: "Any current Anthropic model id. Default: claude-sonnet-5."
  });
  game.settings.register(MODULE_ID, "openaiKey", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingOpenAIKey"),
    hint: game.i18n.localize("DCCLOOT.SettingOpenAIKeyHint")
  });
  game.settings.register(MODULE_ID, "openaiModel", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingOpenAIModel"),
    default: "gpt-4o",
    hint: game.i18n.localize("DCCLOOT.SettingOpenAIModelHint")
  });
  game.settings.register(MODULE_ID, "customBaseUrl", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingCustomBaseUrl"),
    hint: game.i18n.localize("DCCLOOT.SettingCustomBaseUrlHint")
  });
  game.settings.register(MODULE_ID, "customApiKey", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingCustomApiKey"),
    hint: game.i18n.localize("DCCLOOT.SettingCustomApiKeyHint")
  });
  game.settings.register(MODULE_ID, "customModel", {
    ...base,
    name: game.i18n.localize("DCCLOOT.SettingCustomModel"),
    hint: game.i18n.localize("DCCLOOT.SettingCustomModelHint")
  });
});

/* ----------------------------------- LLM ------------------------------------- */

/**
 * The loot contract. The house proxy enforces the identical prompt, so house
 * and own mode produce the same shape:
 * { boxName, crawler, contents: [ { kind, name, description, slot, quantity,
 *   accessory, attack: { skillName, stat, die, damageStat, damageBonus,
 *   damageType, range } } ] }
 * Bonuses live in the description text - the DCC system has no bonus fields.
 */
const SYSTEM_PROMPT = [
  "You are the System AI of the World Dungeon, a lethal televised dungeon crawl.",
  "The GM will describe a moment at the table, and a loot box tier. Invent the contents of a loot box earned in that moment.",
  "Rules:",
  "- Extract the crawler's name from the prompt exactly as written. If several crawlers are named, use the one who earned the box.",
  "- boxName: a short, punchy name for the box itself, game-show style (e.g. \"Bronze Box of the Stage Door\").",
  "- contents: exactly ONE real magic item (kind \"gear\" or \"weapon\") plus OPTIONALLY one name-only consumable (kind \"name\"). No more than two entries. The magic item must fit the moment described and the crawler who earned it.",
  "- Tier scale for the magic item's power, stated in its description text (there are no numeric bonus fields - bonuses live in the description):",
  "  - bronze: minor or trinket-grade, a small situational effect, no stat bonus.",
  "  - silver: about +2 to one stat, or +1 to a skill.",
  "  - gold: +3 to +5 to one stat, or +1 to +3 to a skill.",
  "  - platinum: about +5% to a derived value, or +2 to +4 to a skill.",
  "  - legendary: about +10% to a derived value, or +5 to a skill.",
  "  - celestial: about +20% to a derived value, or +6 to a skill.",
  "- description: 1-3 sentences of flavour plus the effect, including the bonus in words (e.g. \"Adds +2 to Strength while worn.\").",
  "- gear: pick a slot from pack, head, torso, arms, hands, legs, feet, rightHand, leftHand, twoHands, held. Set accessory true only for jewellery or trinket-style gear. quantity is 1 unless the item is naturally a small stack.",
  "- weapon: fill attack with skillName (the skill used to wield it), stat and damageStat (one of strength, intelligence, constitution, dexterity, charisma), die (its damage die, e.g. \"1d8\"), damageBonus (integer, usually 0), damageType (e.g. \"Slashing\"), range (e.g. \"Melee\" or \"30 ft\").",
  "- Never include gold, coins, credits or any currency - the box holds items only.",
  "- Never invent dice results or dice other than the weapon's own attack die.",
  "- For a kind \"name\" entry, give only kind and name (a minor consumable, e.g. \"Potion of Clarity\"); leave the other fields out.",
  "Respond with ONLY a JSON object, no other text: {\"boxName\": \"<name>\", \"crawler\": \"<name>\", \"contents\": [{\"kind\": \"gear\"|\"weapon\"|\"name\", \"name\": \"<item name>\", \"description\": \"<text>\", \"slot\": \"<slot>\", \"quantity\": 1, \"accessory\": false, \"attack\": {\"skillName\": \"<skill>\", \"stat\": \"<stat>\", \"die\": \"1d6\", \"damageStat\": \"<stat>\", \"damageBonus\": 0, \"damageType\": \"<type>\", \"range\": \"<range>\"}}]}"
].join("\n");

function tierLabel(tier) {
  return TIERS.includes(tier) ? tier.charAt(0).toUpperCase() + tier.slice(1) : "Bronze";
}

/** Validate and normalize whatever the LLM returned into the loot contract. */
function normalizeLoot(parsed, tier) {
  if (!parsed || !Array.isArray(parsed.contents)) throw new Error("LLM JSON is missing contents.");
  const contents = [];
  for (const raw of parsed.contents) {
    if (!raw || typeof raw !== "object") continue;
    const name = (raw.name || "").toString().trim();
    if (!name) continue;
    let kind = (raw.kind || "name").toString().toLowerCase();
    if (!KINDS.includes(kind)) kind = "name";
    const entry = { kind, name, description: (raw.description || "").toString().trim() };
    if (kind === "gear") {
      entry.slot = SLOTS.includes(raw.slot) ? raw.slot : "pack";
      const q = parseInt(raw.quantity, 10);
      entry.quantity = Number.isFinite(q) && q > 0 ? q : 1;
      entry.accessory = !!raw.accessory;
    } else if (kind === "weapon") {
      entry.slot = SLOTS.includes(raw.slot) ? raw.slot : "rightHand";
      entry.quantity = 1;
      entry.accessory = false;
      const a = raw.attack || {};
      const die = (a.die || "").toString().trim();
      const bonus = parseInt(a.damageBonus, 10);
      entry.attack = {
        skillName: (a.skillName || "").toString(),
        stat: STATS.includes(a.stat) ? a.stat : "strength",
        die: /^\d+d\d+$/.test(die) ? die : "1d6",
        damageStat: STATS.includes(a.damageStat) ? a.damageStat : "",
        damageBonus: Number.isFinite(bonus) ? bonus : 0,
        damageType: (a.damageType || "").toString(),
        range: (a.range || "").toString()
      };
    }
    contents.push(entry);
  }
  // Enforce the contract: at most one real item and one name-only extra.
  const main = contents.find(c => c.kind === "gear" || c.kind === "weapon");
  const extra = contents.find(c => c.kind === "name");
  const finalContents = [];
  if (main) finalContents.push(main);
  if (extra) finalContents.push(extra);
  if (!finalContents.length && contents.length) finalContents.push(contents[0]);
  if (!finalContents.length) throw new Error("LLM returned no usable contents.");
  return {
    boxName: (parsed.boxName || "").toString().trim() || (tierLabel(tier) + " Loot Box"),
    crawler: (parsed.crawler || "").toString().trim(),
    tier,
    contents: finalContents
  };
}

/** Pull the JSON object out of an LLM reply, whatever provider produced it. */
function parseLootJSON(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("LLM did not return JSON: " + text.slice(0, 200));
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * One chat-completions call, shared by the OpenAI provider and any custom
 * OpenAI-compatible endpoint (Ollama, LM Studio, and friends). Returns the
 * reply text. response_format is only sent when asked for: OpenAI accepts
 * it, many compatible endpoints reject unknown fields.
 */
async function chatCompletions(url, apiKey, model, user, useJsonFormat) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = "Bearer " + apiKey;
  const payload = {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: user }
    ]
  };
  if (useJsonFormat) payload.response_format = { type: "json_object" };
  const resp = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error("LLM request failed (" + resp.status + "): " + body.slice(0, 300));
  }
  const data = await resp.json();
  return data?.choices?.[0]?.message?.content || "";
}

/**
 * Own-mode generation. Branches on the llmProvider setting (anthropic,
 * openai, or a custom OpenAI-compatible endpoint) and returns the parsed
 * loot object; normalizeLoot stays the single validation gate for all
 * three, exactly as it is for the Anthropic path and for house mode.
 */
async function generateWithLLM(promptText, tier, crawlerField) {
  let user = "Tier: " + tier + "\n" + promptText;
  if (crawlerField) user += "\nCrawler: " + crawlerField;
  const provider = (setting("llmProvider") || "anthropic").toString().toLowerCase();

  if (provider === "openai") {
    const apiKey = setting("openaiKey");
    if (!apiKey) throw new Error(game.i18n.localize("DCCLOOT.NoOpenAIKey"));
    const text = await chatCompletions(
      "https://api.openai.com/v1/chat/completions",
      apiKey,
      setting("openaiModel") || "gpt-4o",
      user,
      true
    );
    return parseLootJSON(text);
  }

  if (provider === "custom") {
    const baseUrl = (setting("customBaseUrl") || "").toString().trim().replace(/\/+$/, "");
    if (!baseUrl) throw new Error(game.i18n.localize("DCCLOOT.NoCustomUrl"));
    const model = (setting("customModel") || "").toString().trim();
    if (!model) throw new Error(game.i18n.localize("DCCLOOT.NoCustomModel"));
    const text = await chatCompletions(
      baseUrl + "/chat/completions",
      (setting("customApiKey") || "").toString().trim(),
      model,
      user,
      false
    );
    return parseLootJSON(text);
  }

  // Anthropic (default).
  const apiKey = setting("anthropicKey");
  if (!apiKey) throw new Error(game.i18n.localize("DCCLOOT.NoKeys"));
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: setting("anthropicModel") || "claude-sonnet-5",
      max_tokens: 900,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: user }]
    })
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error("LLM request failed (" + resp.status + "): " + body.slice(0, 300));
  }
  const data = await resp.json();
  const text = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  return parseLootJSON(text);
}

async function houseLoot(promptText, tier) {
  const resp = await fetch(setting("houseEndpoint"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forge-Token": setting("houseToken") || ""
    },
    body: JSON.stringify({ prompt: promptText, tier })
  });
  const out = await resp.json().catch(() => null);
  if (!resp.ok || !out?.ok) {
    throw new Error("House service: " + (out?.error || ("HTTP " + resp.status)));
  }
  return out;
}

/* --------------------------- native item creation ---------------------------- */

function toHtml(text) {
  const esc = foundry.utils.escapeHTML;
  return text ? "<p>" + esc(text) + "</p>" : "";
}

async function ensureLootFolder() {
  let folder = game.folders.find(f => f.type === "Item" && f.name === LOOT_FOLDER_NAME);
  if (!folder) folder = await Folder.create({ name: LOOT_FOLDER_NAME, type: "Item", color: "#b8860b" });
  return folder;
}

/**
 * Build the real items in the Dungeon Crawler Carl system: each gear/weapon
 * content becomes a world Item, name-only contents stay as bare names, and
 * the lootBox item references the created items by uuid - exactly the shape
 * the system's own opening rules consume (uuid entries are copied into the
 * owning crawler; name-only entries become plain gear). If any creation
 * fails midway, the items already created by this call are deleted again,
 * so a failed forge never leaves orphans in the folder.
 */
async function createNativeLoot(data, promptText) {
  const folder = await ensureLootFolder();
  const baseSystem = { onHotlist: false, linkedItemIds: [] };
  const contents = [];
  const created = [];
  try {
    for (const c of data.contents) {
      if (c.kind === "gear") {
        const item = await Item.create({
          name: c.name,
          type: "gear",
          folder: folder.id,
          system: {
            ...baseSystem,
            description: toHtml(c.description),
            quantity: c.quantity,
            slot: c.slot,
            accessory: c.accessory
          }
        });
        created.push(item);
        contents.push({ name: c.name, uuid: item.uuid });
      } else if (c.kind === "weapon") {
        const item = await Item.create({
          name: c.name,
          type: "weapon",
          folder: folder.id,
          system: {
            ...baseSystem,
            description: toHtml(c.description),
            quantity: 1,
            slot: c.slot,
            attackDefaults: c.attack
          }
        });
        created.push(item);
        contents.push({ name: c.name, uuid: item.uuid });
      } else {
        contents.push({ name: c.name, uuid: "" });
      }
    }
    const moment = ((data.crawler ? data.crawler + " - " : "") + promptText).slice(0, 240);
    const box = await Item.create({
      name: data.boxName,
      type: "lootBox",
      folder: folder.id,
      system: {
        ...baseSystem,
        description: toHtml(moment),
        tier: data.tier,
        contents
      }
    });
    data.boxId = box.id;
    data.contents = data.contents.map((c, i) => ({ ...c, uuid: contents[i].uuid }));
    return box;
  } catch (e) {
    if (created.length) {
      try { await Item.deleteDocuments(created.map(i => i.id)); }
      catch (cleanupErr) { console.warn(MODULE_ID + " | rollback cleanup failed", cleanupErr); }
    }
    throw e;
  }
}

/* ---------------------------------- cards ------------------------------------ */

function contentsListHTML(data) {
  const esc = foundry.utils.escapeHTML;
  const items = data.contents.map(c => {
    const tag = c.kind === "name" ? "consumable" : c.kind;
    return "<li><span class=\"dcc-loot-item-name\">" + esc(c.name) + "</span> " +
      "<span class=\"dcc-loot-item-kind\">" + esc(tag) + "</span>" +
      (c.description ? '<div class="dcc-loot-item-desc">' + esc(c.description) + "</div>" : "") +
      "</li>";
  }).join("");
  return '<ul class="dcc-loot-contents">' + items + "</ul>";
}

function cardHTML(data, { draft = false } = {}) {
  const esc = foundry.utils.escapeHTML;
  const buttons = [];
  if (draft && data.native) {
    buttons.push('<button type="button" data-dccloot="give"><i class="fas fa-gift"></i> ' + game.i18n.localize("DCCLOOT.Give") + "</button>");
    buttons.push('<button type="button" data-dccloot="post"><i class="fas fa-bullhorn"></i> ' + game.i18n.localize("DCCLOOT.Post") + "</button>");
  }
  return '' +
    '<div class="dcc-loot-card">' +
      '<div class="dcc-loot-kicker">' + game.i18n.localize("DCCLOOT.Kicker") + "</div>" +
      '<h3 class="dcc-loot-title">' + esc(data.boxName) + "</h3>" +
      '<div class="dcc-loot-tier">' + esc(tierLabel(data.tier)) + "</div>" +
      (data.crawler ? '<div class="dcc-loot-crawler">' + esc(data.crawler) + "</div>" : "") +
      contentsListHTML(data) +
      (draft ? '<div class="dcc-loot-draft">' + game.i18n.localize("DCCLOOT.Draft") + "</div>" : "") +
      (buttons.length ? '<div class="dcc-loot-buttons">' + buttons.join("") + "</div>" : "") +
      '<div class="dcc-loot-footer"><a href="https://dcc.thebinaryworlds.com" target="_blank" rel="noopener">Crawler Terminal &mdash; home of the World Dungeon</a></div>' +
    "</div>";
}

async function postPublicCard(data) {
  return ChatMessage.create({
    speaker: { alias: "System AI" },
    content: cardHTML(data, { draft: false }),
    flags: { [MODULE_ID]: { [FLAG]: data } }
  });
}

async function makeDraftCard(data) {
  return ChatMessage.create({
    speaker: { alias: "System AI" },
    content: cardHTML(data, { draft: true }),
    whisper: [game.user.id],
    flags: { [MODULE_ID]: { [FLAG]: data } }
  });
}

async function safeDelete(message) {
  try { await message.delete(); } catch (e) { /* already gone - not an error */ }
}

function errText(e) {
  return (e && e.message) ? e.message : String(e);
}

function findCrawlerActor(name) {
  const n = (name || "").toLowerCase();
  if (!n) return null;
  return game.actors.find(a => a.name.toLowerCase() === n) ||
    game.actors.find(a => a.name.toLowerCase().includes(n) || n.includes(a.name.toLowerCase())) ||
    null;
}

/**
 * Copy the forged lootBox onto the named crawler's actor. The box must be
 * owned by a "pc" actor for the system's own opening rules to run, which is
 * exactly what the copy achieves. Returns false (draft kept) when no actor
 * matches, so the GM can fix the name and try again.
 */
async function giveLootToCrawler(data, message) {
  const actor = findCrawlerActor(data.crawler);
  if (!actor) {
    ui.notifications.warn("No actor named \"" + (data.crawler || "?") + "\" found - the box stays in the " + LOOT_FOLDER_NAME + " folder. Fix the name on the box and try again.");
    return false;
  }
  const box = data.boxId ? game.items.get(data.boxId) : null;
  if (!box) {
    ui.notifications.error("The forged box no longer exists in the world items.");
    return false;
  }
  await actor.createEmbeddedDocuments("Item", [box.toObject()]);
  ui.notifications.info(box.name + " given to " + actor.name + " - they can open it from their sheet.");
  await postPublicCard(data);
  await safeDelete(message);
  return true;
}

function bindCardButtons(message, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root) return;
  const data = message.getFlag(MODULE_ID, FLAG);
  if (!data) return;
  root.querySelectorAll("[data-dccloot]").forEach(btn => {
    // Both render hooks below can fire for a single render (the legacy
    // renderChatMessage still fires alongside renderChatMessageHTML in
    // v13), so never bind the same button twice.
    if (btn.dataset.dcclootBound) return;
    btn.dataset.dcclootBound = "1";
    btn.addEventListener("click", async (ev) => {
      ev.preventDefault();
      if (btn.disabled) return;
      btn.disabled = true;
      const action = btn.dataset.dccloot;
      try {
        if (action === "post") {
          await postPublicCard(data);
          await safeDelete(message);
        } else if (action === "give") {
          const done = await giveLootToCrawler(data, message);
          if (!done) btn.disabled = false;
        }
      } catch (e) {
        console.error(MODULE_ID, e);
        ui.notifications.error(game.i18n.localize("DCCLOOT.Failed") + ": " + errText(e));
        btn.disabled = false;
      }
    });
  });
}

Hooks.on("renderChatMessageHTML", (message, html) => bindCardButtons(message, html));
Hooks.on("renderChatMessage", (message, html) => bindCardButtons(message, html));

/* --------------------------------- workflow ---------------------------------- */

async function forgeLoot(promptText, tier, crawlerField) {
  const mode = setting("mode") || "house";
  if (mode !== "house") {
    // Name the missing piece up front, per provider, instead of failing
    // mid-request. generateWithLLM re-checks the same things defensively.
    const provider = (setting("llmProvider") || "anthropic").toString().toLowerCase();
    const missing =
      provider === "openai" ? (!setting("openaiKey") ? "DCCLOOT.NoOpenAIKey" : null) :
      provider === "custom" ? (!(setting("customBaseUrl") || "").toString().trim() ? "DCCLOOT.NoCustomUrl" :
                               !(setting("customModel") || "").toString().trim() ? "DCCLOOT.NoCustomModel" : null) :
      (!setting("anthropicKey") ? "DCCLOOT.NoKeys" : null);
    if (missing) {
      ui.notifications.error(game.i18n.localize(missing));
      return;
    }
  }
  const note = ui.notifications.info(game.i18n.localize("DCCLOOT.Working"), { permanent: true });
  try {
    const raw = mode === "house"
      ? await houseLoot(promptText, tier)
      : await generateWithLLM(promptText, tier, crawlerField);
    const data = normalizeLoot(raw, TIERS.includes(raw?.tier) ? raw.tier : tier);
    if (crawlerField) data.crawler = crawlerField;
    if (game.system.id === TARGET_SYSTEM_ID) {
      data.native = true;
      await createNativeLoot(data, promptText);
      await makeDraftCard(data);
    } else {
      data.native = false;
      ui.notifications.warn(game.i18n.localize("DCCLOOT.NeedsSystem"));
      await postPublicCard(data);
    }
  } catch (e) {
    console.error(MODULE_ID, e);
    ui.notifications.error(game.i18n.localize("DCCLOOT.Failed") + ": " + errText(e));
  } finally {
    note?.remove?.();
  }
}

async function openLootDialog() {
  const tierOptions = TIERS.map(t =>
    '<option value="' + t + '"' + (t === "bronze" ? " selected" : "") + ">" + tierLabel(t) + "</option>"
  ).join("");
  const content =
    '<form class="dcc-loot-dialog">' +
    '<div class="form-group">' +
    "<label>" + game.i18n.localize("DCCLOOT.PromptLabel") + "</label>" +
    '<textarea name="prompt" placeholder="' + foundry.utils.escapeHTML(game.i18n.localize("DCCLOOT.PromptPlaceholder")) + '"></textarea>' +
    "</div>" +
    '<div class="form-group">' +
    "<label>" + game.i18n.localize("DCCLOOT.TierLabel") + "</label>" +
    '<select name="tier">' + tierOptions + "</select>" +
    "</div>" +
    '<div class="form-group">' +
    "<label>" + game.i18n.localize("DCCLOOT.CrawlerLabel") + "</label>" +
    '<input type="text" name="crawler" placeholder="' + foundry.utils.escapeHTML(game.i18n.localize("DCCLOOT.CrawlerPlaceholder")) + '">' +
    "</div></form>";

  const submit = (html) => {
    const root = html instanceof HTMLElement ? html : html?.[0] ?? document;
    const scope = root.querySelector?.("form.dcc-loot-dialog") ? root : (root.closest?.(".window-app") ?? root);
    const prompt = (scope.querySelector?.("textarea[name='prompt']")?.value || "").trim();
    const tierRaw = (scope.querySelector?.("select[name='tier']")?.value || "bronze").toString().toLowerCase();
    const tier = TIERS.includes(tierRaw) ? tierRaw : "bronze";
    const crawler = (scope.querySelector?.("input[name='crawler']")?.value || "").trim();
    if (prompt) forgeLoot(prompt, tier, crawler);
  };

  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2) {
    await DialogV2.prompt({
      window: { title: game.i18n.localize("DCCLOOT.Title") },
      content,
      ok: {
        label: game.i18n.localize("DCCLOOT.Forge"),
        icon: "fas fa-box-open",
        callback: (event, button, dialog) => submit(dialog?.element ?? button?.form)
      },
      rejectClose: false
    }).catch(() => {});
  } else {
    const LegacyDialog = foundry.appv1?.api?.Dialog ?? globalThis.Dialog;
    if (!LegacyDialog) { console.error(MODULE_ID + " | no dialog class available"); return; }
    new LegacyDialog({
      title: game.i18n.localize("DCCLOOT.Title"),
      content,
      buttons: {
        forge: {
          label: game.i18n.localize("DCCLOOT.Forge"),
          icon: '<i class="fas fa-box-open"></i>',
          callback: (html) => submit(html)
        }
      },
      default: "forge"
    }).render(true);
  }
}

/* --------------------------------- entry points ------------------------------- */

Hooks.once("ready", () => {
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = { open: openLootDialog, forge: forgeLoot };
});

/** Box button above the chat input (GM only). */
Hooks.on("renderChatLog", (app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector("#dcc-loot-forge-chat-button")) return;
  const btn = document.createElement("button");
  btn.id = "dcc-loot-forge-chat-button";
  btn.type = "button";
  btn.innerHTML = '<i class="fas fa-box-open"></i> ' + game.i18n.localize("DCCLOOT.ForgeButton");
  btn.addEventListener("click", () => openLootDialog());
  const controls = root.querySelector("#chat-controls") || root;
  controls.parentElement?.insertBefore(btn, controls);
});

/** Scene control tool as a second door in (handles v12 array and v13 object shapes). */
Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  const tool = {
    name: "dcc-loot-forge",
    title: game.i18n.localize("DCCLOOT.Title"),
    icon: "fas fa-box-open",
    button: true
  };
  if (foundry.utils.isNewerVersion(game.version, "12.999")) tool.onChange = () => openLootDialog();
  else tool.onClick = () => openLootDialog();
  try {
    if (Array.isArray(controls)) {
      const token = controls.find(c => c.name === "token") || controls[0];
      if (token && !token.tools.some(t => t.name === tool.name)) token.tools.push(tool);
    } else if (controls && typeof controls === "object") {
      const token = controls.tokens || controls.token;
      if (token?.tools && !token.tools[tool.name]) token.tools[tool.name] = tool;
    }
  } catch (e) {
    console.warn(MODULE_ID + " | scene control registration skipped", e);
  }
});
