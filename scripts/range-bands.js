import { Lang } from "./i18n.js";
import {
  BAND_ORDER, DEFAULT_BANDS, normalizeBands, getBand, movementLimit,
  distance, advanceMovement, freshOrigin
} from "./range-bands-rules.js";
import { tacticalDistance, tokenFootprint, assessWeapon, rangedDifficulty, movementManeuverHint } from "./range-tactics.js";
import { openNativeSkillCheck } from "./native-skill-check.js";
import { createRangeConfigApp } from "./range-config-ui.js";

const MODULE_ID = "genesys-ffg-options-enhancer";
const ORIGIN_FLAG = "rangeMovementOrigin";
const BAND_COLORS = { engaged: 0xa7f3cf, short: 0x28c989, medium: 0x4bb9ed, long: 0xe8bd63, extreme: 0xdd8ce8 };
let overlay = null;
let mapHooksInstalled = false;
let badge = null;
let uiDirty = false;
const chosenWeapon = new Map();

function tr(key, data) { return Lang.t(`ranges.${key}`, data); }
function getSetting(key, fallback) { try { return game.settings.get(MODULE_ID, key); } catch (_) { return fallback; } }
function enabled() { return Boolean(getSetting("rangeEnabled", false)); }
function canUseToken(token) { return Boolean(token?.document && token?.actor && (game.user?.isGM || token.actor.isOwner)); }
function onCanvas() { return Boolean(canvas?.ready && canvas?.scene && canvas?.interface); }
function sceneGridSize() {
  return Math.max(1, Number(canvas?.grid?.size ?? canvas?.dimensions?.size ?? canvas?.scene?.grid?.size ?? 100) || 100);
}
function configuredBands() {
  const b = {};
  for (const key of BAND_ORDER) b[key] = getSetting(`rangeBand${key[0].toUpperCase()}${key.slice(1)}`, DEFAULT_BANDS[key]);
  return normalizeBands(b);
}
function currentRoundKey() {
  if (!getSetting("rangeAutoNewRound", true)) return "continuous";
  const combat = game.combat;
  return combat?.started || (Number(combat?.round) || 0) > 0 ? `${combat.id}:${combat.round}` : "exploration";
}
function center(token, coords = null) {
  const doc = token?.document ?? token;
  const size = sceneGridSize();
  return {
    x: Number(coords?.x ?? doc?.x ?? 0) + Number(doc?.width ?? 1) * size / 2,
    y: Number(coords?.y ?? doc?.y ?? 0) + Number(doc?.height ?? 1) * size / 2
  };
}
function getSelectedToken(actorId = null) {
  if (!onCanvas()) return null;
  const owned = Array.from(canvas.tokens?.controlled ?? []).filter(canUseToken);
  if (!actorId) return owned[0] ?? null;
  return owned.find(tok => tok.actor?.id === actorId)
    ?? Array.from(canvas.tokens?.placeables ?? []).find(tok => tok.actor?.id === actorId && canUseToken(tok))
    ?? null;
}
function originFor(token) {
  const saved = token?.document?.getFlag?.(MODULE_ID, ORIGIN_FLAG);
  return saved && saved.roundKey === currentRoundKey() && Number.isFinite(saved.x) && Number.isFinite(saved.y)
    ? saved : freshOrigin(center(token), currentRoundKey());
}
function clientBudget() { return Number(getSetting("rangeBudget", 1)) === 2 ? 2 : 1; }
function smartEnabled() { return enabled() && Boolean(getSetting("rangeSmartEnabled", false)); }
function selectedTarget() {
  if (!onCanvas()) return null;
  return Array.from(game.user?.targets ?? []).find(tok => tok?.document && tok?.visible !== false) ?? null;
}
function weapons(actor) { return Array.from(actor?.items ?? []).filter(item => item.type === "weapon"); }
export function selectRangeWeapon(actorId, weaponId) {
  if (!actorId) return false;
  chosenWeapon.set(actorId, weaponId);
  scheduleRedraw();
  return true;
}
function currentWeapon(actor) {
  const items = weapons(actor);
  return items.find(item => item.id === chosenWeapon.get(actor?.id)) ?? items[0] ?? null;
}
function currentTactics(token) {
  const target = selectedTarget();
  if (!smartEnabled() || !target || target.id === token?.id) return null;
  const { cells, band } = tacticalDistance(token, target, sceneGridSize(), configuredBands());
  const weapon = currentWeapon(token.actor);
  return { target, cells, band, weapon, assessment: weapon ? assessWeapon(weapon, band) : null, difficulty: rangedDifficulty(band) };
}
function localVisible() { return Boolean(getSetting("rangeShowOverlay", true)); }
function isVisible() { return enabled() && localVisible(); }

function restoreOverlay() {
  try {
    if (!onCanvas()) return;
    if (overlay && overlay.parent === canvas.interface) return;
    destroyOverlay();
    overlay = new PIXI.Graphics();
    overlay.name = "GFOE Range Band Guide";
    overlay.interactive = false;
    overlay.interactiveChildren = false;
    if ("eventMode" in overlay) overlay.eventMode = "none";
    canvas.interface.addChild(overlay);
  } catch (error) {
    console.warn(`${MODULE_ID} | range overlay unavailable`, error);
  }
}
function destroyOverlay() {
  if (!overlay) return;
  try { overlay.parent?.removeChild(overlay); overlay.destroy(); } catch (_) {}
  overlay = null;
}
function drawCircle(graphics, x, y, radius, color, fill = 0, lineWidth = 2) {
  if (typeof graphics.circle === "function") {
    graphics.circle(x, y, radius);
    if (fill > 0) graphics.fill({ color, alpha: fill });
    graphics.stroke({ color, alpha: 0.85, width: lineWidth });
  } else {
    graphics.lineStyle(lineWidth, color, 0.85);
    if (fill > 0) graphics.beginFill(color, fill);
    graphics.drawCircle(x, y, radius);
    if (fill > 0) graphics.endFill();
  }
}
function drawLine(graphics, points, color, width = 2, alpha = 0.8) {
  if (!points || points.length < 2) return;
  if (typeof graphics.moveTo !== "function") return;
  if (typeof graphics.stroke === "function") {
    graphics.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) graphics.lineTo(x, y);
    graphics.stroke({ color, width, alpha });
  } else {
    graphics.lineStyle(width, color, alpha);
    graphics.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) graphics.lineTo(x, y);
  }
}
function clearBadge() { if (badge) badge.remove(); badge = null; }
function makeBadge() {
  if (badge?.isConnected) return badge;
  clearBadge();
  badge = document.createElement("aside");
  badge.className = "gfoe-range-badge";
  badge.dataset.module = MODULE_ID;
  badge.addEventListener("click", async event => {
    const button = event.target.closest?.("[data-range-command]");
    if (!button) return;
    event.preventDefault();
    try { await rangeAction(button.dataset.rangeCommand); } catch (err) { ui.notifications?.error(err.message); }
  });
  badge.addEventListener("change", event => {
    if (!event.target?.matches?.("[data-range-weapon]")) return;
    const token = getSelectedToken();
    if (token?.actor) selectRangeWeapon(token.actor.id, event.target.value);
  });
  document.body.append(badge);
  return badge;
}
function setBadgeText(el, label) { el.textContent = label; }
function renderBadge(token, state, band, distCells, radiusLimit) {
  if (!getSetting("rangeShowBadge", true)) { clearBadge(); return; }
  const root = makeBadge();
  if (!root.dataset.initialized) {
    root.innerHTML = `<div class="gfoe-range-badge-title"><i class="fa-solid fa-ruler-combined"></i> <strong data-range-name></strong><span data-range-band></span></div>
      <div class="gfoe-range-badge-line" data-range-info></div>
      <div class="gfoe-range-badge-actions"><button type="button" data-range-command="reset"><i class="fa-solid fa-location-crosshairs"></i> <span data-range-reset></span></button>
      <button type="button" data-range-command="budget"><i class="fa-solid fa-person-walking"></i> <span data-range-budget></span></button>
      <button type="button" data-range-command="hide"><i class="fa-solid fa-eye-slash"></i> <span data-range-hide></span></button></div>
      <div class="gfoe-range-smart" data-range-smart></div>`;
    root.dataset.initialized = "1";
  }
  setBadgeText(root.querySelector("[data-range-name]"), token.name || token.actor?.name || "Token");
  setBadgeText(root.querySelector("[data-range-band]"), tr(`bands.${band}`));
  setBadgeText(root.querySelector("[data-range-info]"), tr("badgeInfo", {
    moved: Math.round(distCells * 10) / 10,
    limit: Math.round(radiusLimit * 10) / 10,
    travel: Math.round(Number(state.travelled || 0) * 10) / 10
  }));
  setBadgeText(root.querySelector("[data-range-reset]"), tr("startNew"));
  setBadgeText(root.querySelector("[data-range-budget]"), tr("maneuversCount", { count: clientBudget() }));
  setBadgeText(root.querySelector("[data-range-hide]"), tr("hide"));
  const slot = root.querySelector("[data-range-smart]");
  if (!slot) return;
  if (!smartEnabled()) { slot.replaceChildren(); return; }
  const tactical = currentTactics(token);
  if (!tactical) { slot.textContent = tr("smart.targetHint"); return; }
  const { target, cells, band: targetBand, weapon, assessment, difficulty } = tactical;
  const weaponOptions = weapons(token.actor).map(item => `<option value="${esc(item.id)}" ${item.id === weapon?.id ? "selected" : ""}>${esc(item.name)}</option>`).join("");
  let note = assessment?.warning ? tr(`smart.${assessment.warning}`) : "";
  const displayDifficulty = assessment?.difficulty ?? difficulty;
  const dice = displayDifficulty == null ? "—" : `◆`.repeat(displayDifficulty);
  slot.innerHTML = `<div class="gfoe-range-target-title"><i class="fa-solid fa-crosshairs"></i> ${esc(target.name)} · <strong>${esc(tr(`bands.${targetBand}`))}</strong></div>
    <div>${esc(tr("smart.distance", { cells: Math.round(cells * 10) / 10 }))} · ${esc(tr("smart.difficulty"))}: ${esc(dice)}</div>
    <div>${esc(tr("smart.maneuvers", { count: movementManeuverHint(targetBand) ?? "—" }))}</div>
    ${weaponOptions ? `<label class="gfoe-range-select">${esc(tr("smart.weapon"))} <select data-range-weapon>${weaponOptions}</select></label>` : ""}
    ${note ? `<p class="gfoe-range-warning">${esc(note)}</p>` : ""}
    ${weapon?.system?.skill ? `<button type="button" data-range-command="roll" ${assessment?.canHit === false ? "disabled" : ""}><i class="fa-solid fa-dice"></i> ${esc(tr("smart.roll"))}</button>` : ""}`;
}
function repaint() {
  if (!onCanvas() || !isVisible()) { destroyOverlay(); clearBadge(); return; }
  const token = getSelectedToken();
  if (!token) { overlay?.clear?.(); clearBadge(); return; }
  restoreOverlay();
  if (!overlay) return;
  overlay.clear();
  const settings = configuredBands();
  const unit = sceneGridSize();
  const state = originFor(token);
  const current = center(token);
  const showFar = Boolean(getSetting("rangeShowFar", false));
  const alpha = Math.min(0.4, Math.max(0, Number(getSetting("rangeFillOpacity", 0.1)) || 0));
  const movementRadius = movementLimit(settings, clientBudget()) * unit;
  const selectedBands = BAND_ORDER.filter(key => showFar || !["long", "extreme"].includes(key));
  const x = state.x, y = state.y;
  for (const band of selectedBands.slice().reverse()) {
    const r = settings[band] * unit;
    const fill = band === "short" || (band === "medium" && clientBudget() === 2) ? alpha : 0;
    drawCircle(overlay, x, y, r, BAND_COLORS[band], fill, band === "short" || band === "medium" ? 2.6 : 1.5);
  }
  drawCircle(overlay, x, y, movementRadius, 0x71ff9e, 0, 3.3);
  const trail = Array.isArray(state.trail) ? state.trail : [];
  const points = trail.length > 0 ? trail.slice() : [[x, y]];
  if (distance({x: points[0][0], y: points[0][1]}, {x, y}) > 0.1) points.unshift([x,y]);
  const last = points[points.length - 1];
  if (distance({ x: last[0], y: last[1] }, current) > 0.1) points.push([current.x, current.y]);
  drawLine(overlay, points, 0xffe79e, 2.5, 0.95);
  drawCircle(overlay, x, y, Math.max(5, unit * 0.10), 0xffeb95, 0.5, 2);
  drawCircle(overlay, current.x, current.y, Math.max(6, unit * 0.085), 0xffffff, 0.12, 2);
  const distCells = distance(state, current) / unit;
  if (smartEnabled() && getSetting("rangeSmartTargetLine", true)) {
    const tactics = currentTactics(token);
    if (tactics) {
      const a = tokenFootprint(token, unit), b = tokenFootprint(tactics.target, unit);
      drawLine(overlay, [[a.cx, a.cy], [b.cx, b.cy]], 0xffe394, 3, 0.8);
      drawCircle(overlay, b.cx, b.cy, Math.max(8, unit * 0.12), 0xffd586, 0.12, 3);
    }
  }
  renderBadge(token, state, getBand(distCells, settings), distCells, movementLimit(settings, clientBudget()));
}
export function requestRangeRedraw() { repaint(); }
function scheduleRedraw() {
  if (uiDirty) return;
  uiDirty = true;
  queueMicrotask(() => { uiDirty = false; repaint(); });
}

export function captureRangeMovement(document, change, _options, userId) {
  if (!enabled() || !game.user || userId !== game.user.id) return;
  if (!document?.parent || document?.parent?.id !== canvas?.scene?.id) return;
  const isMoving = Object.hasOwn(change, "x") || Object.hasOwn(change, "y");
  if (!isMoving) return;
  const token = document.object ?? canvas?.tokens?.get(document.id);
  if (!token || !canUseToken(token)) return;
  const before = center(document);
  const after = center(document, { x: change.x ?? document.x, y: change.y ?? document.y });
  if (distance(before, after) < 0.001) return;
  const next = advanceMovement(document.getFlag?.(MODULE_ID, ORIGIN_FLAG), before, after, currentRoundKey(), sceneGridSize());
  change.flags ??= {};
  change.flags[MODULE_ID] ??= {};
  change.flags[MODULE_ID][ORIGIN_FLAG] = next;
}
export async function beginNewRangeMovement(token = getSelectedToken()) {
  if (!enabled() || !token || !canUseToken(token)) {
    ui.notifications?.warn(tr("chooseToken"));
    return false;
  }
  await token.document.setFlag(MODULE_ID, ORIGIN_FLAG, freshOrigin(center(token), currentRoundKey()));
  scheduleRedraw();
  return true;
}
async function updateClientSetting(key, value) {
  await game.settings.set(MODULE_ID, key, value);
  scheduleRedraw();
}
export async function rangeRollAttack(actorId = null) {
  const token = getSelectedToken(actorId);
  const tactics = token ? currentTactics(token) : null;
  if (!tactics) { ui.notifications?.warn(tr("smart.targetHint")); return false; }
  if (!tactics.weapon) { ui.notifications?.warn(tr("smart.chooseWeapon")); return false; }
  if (tactics.assessment?.canHit === false) { ui.notifications?.warn(tr("smart.outOfRange")); return false; }
  const raw = tactics.weapon.system?.skill;
  const skillValue = String(raw?.value ?? raw ?? "");
  const skills = token.actor?.system?.skills ?? {};
  const key = Object.keys(skills).find(k => k.toLowerCase() === skillValue.toLowerCase() ||
    k.replace(/[^a-z0-9]/ig, "").toLowerCase() === skillValue.replace(/[^a-z0-9]/ig, "").toLowerCase());
  if (!key) { ui.notifications?.warn(tr("smart.missingSkill", { skill: skillValue })); return false; }
  try {
    await openNativeSkillCheck({ actor: token.actor, skillKey: key,
      difficulty: tactics.assessment?.difficulty ?? tactics.difficulty ?? 0,
      item: tactics.weapon, label: `${tactics.weapon.name} → ${tactics.target.name} (${tr(`bands.${tactics.band}`)})` });
    return true;
  } catch (error) { console.error(`${MODULE_ID} | range check`, error); ui.notifications?.error(error.message); return false; }
}
export async function rangeAction(action, actorId = null) {
  if (!enabled()) return false;
  switch (action) {
    case "roll": return rangeRollAttack(actorId);
    case "reset": return beginNewRangeMovement(getSelectedToken(actorId));
    case "budget": return updateClientSetting("rangeBudget", clientBudget() === 1 ? 2 : 1);
    case "budget-1": return updateClientSetting("rangeBudget", 1);
    case "budget-2": return updateClientSetting("rangeBudget", 2);
    case "hide": return updateClientSetting("rangeShowOverlay", false);
    case "show": return updateClientSetting("rangeShowOverlay", true);
  }
  return false;
}
function esc(s) { return String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"); }
export function rangePilotSection(actor) {
  if (!enabled()) return "";
  const token = getSelectedToken(actor?.id);
  const visible = localVisible();
  const radius = configuredBands();
  const dist = token ? distance(originFor(token), center(token)) / sceneGridSize() : 0;
  const currentBand = token ? tr(`bands.${getBand(dist, radius)}`) : tr("noToken");
  const button = (name, text, icon, active = false, disabled = false) => `<button type="button" data-pilot-action="range-${name}" ${disabled ? "disabled" : ""} class="${active ? "gfoe-range-active" : ""}"><i class="fa-solid ${icon}"></i><span>${esc(text)}</span></button>`;
  const tactics = token ? currentTactics(token) : null;
  const tacticalWeapon = smartEnabled() && tactics ? currentWeapon(token.actor) : null;
  const tacticalWeaponPicker = tacticalWeapon ? `<label class="gfoe-range-pilot-weapon">${esc(tr("smart.weapon"))} <select data-range-pilot-weapon>${weapons(token.actor).map(item => `<option value="${esc(item.id)}" ${item.id === tacticalWeapon.id ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></label>` : "";
  const detail = smartEnabled() ? `<div class="gfoe-range-pilot-info">${esc(tactics ?
    `${tactics.target.name}: ${tr(`bands.${tactics.band}`)} · ${tactics.assessment?.difficulty ?? tactics.difficulty ?? "—"} ${tr("smart.dice")}` : tr("smart.targetHint"))}</div>` : "";
  return `<section class="gfoe-pilot-section gfoe-range-pilot">
    <h3><i class="fa-solid fa-ruler-combined"></i> ${esc(tr("pilotTitle"))}</h3>
    <p class="gfoe-pilot-muted">${esc(tr("pilotDescription"))}</p>
    <div class="gfoe-range-pilot-info">${esc(token?.name ?? tr("noToken"))} — ${esc(currentBand)}</div>
    ${detail}
    ${tacticalWeaponPicker}
    <div class="gfoe-pilot-actions gfoe-pilot-actions-2">
      ${button(visible ? "hide" : "show", visible ? tr("hide") : tr("show"), visible ? "fa-eye-slash" : "fa-eye")}
      ${button("reset", tr("startNew"), "fa-location-crosshairs", false, !token)}
      ${smartEnabled() && tactics ? button("roll", tr("smart.roll"), "fa-dice", false, !tactics.weapon || tactics.assessment?.canHit === false) : ""}
      ${button("budget-1", tr("oneManeuver"), "fa-person-walking", clientBudget() === 1)}
      ${button("budget-2", tr("twoManeuvers"), "fa-person-running", clientBudget() === 2)}
    </div>
    <div class="gfoe-range-legend"><span>🟢 ${esc(tr("bands.short"))}: ${radius.short}</span><span>🔵 ${esc(tr("bands.medium"))}: ${radius.medium}</span><span>🟡 ${esc(tr("bands.long"))}: ${radius.long}</span><span>🟣 ${esc(tr("bands.extreme"))}: ${radius.extreme}</span></div>
    <p class="gfoe-pilot-muted">${esc(tr("unitsHint"))}</p>
  </section>`;
}

function settingText(key, field) {
  const translated = tr(`settings.${key}.${field}`);
  if (!translated.startsWith("ranges.settings.")) return translated;
  const polish = Lang.lang === "pl";
  const labels = {
    rangeEnabled: polish ? "Włącz podgląd range bandów" : "Enable range bands overlay",
    rangeShowFar: polish ? "Pokazuj Long i Extreme" : "Show Long & Extreme",
    rangeAutoNewRound: polish ? "Nowy początek co rundę" : "Reset origin each combat round",
    rangeShowBadge: polish ? "Panel ruchu na mapie" : "Show compact map controls",
    rangeFillOpacity: polish ? "Przezroczystość stref" : "Band fill opacity",
    rangeShowOverlay: polish ? "Moje range bandy na mapie" : "My range overlay",
    rangeSmartEnabled: polish ? "Inteligentne odległości i ataki (2.0)" : "Smart target distances & attacks (2.0)",
    rangeSmartTargetLine: polish ? "Linia między atakującym a celem" : "Show attacker-to-target line",
    rangeBudget: polish ? "Podgląd 1 / 2 manewry" : "Preview 1 / 2 maneuvers",
    rangeAdvancedConfig: polish ? "Range Bands — ustawienia zaawansowane" : "Range Bands — advanced settings"
  };
  if (field === "name") {
    if (key.startsWith("rangeBand")) return `${key.slice(9)} (${polish ? "pola siatki" : "grid cells"})`;
    return labels[key] ?? key;
  }
  if (key === "rangeAdvancedConfig" && field === "label") return polish ? "Konfiguruj Range Bands" : "Configure Range Bands";
  return polish
    ? "Ustawienie opcjonalnego, narracyjnego podglądu ruchu w range bandach."
    : "Optional narrative range-band and movement preview setting.";
}

export function registerRangeBandSettings() {
  const worldBool = (key, defaultValue, visible = false) => game.settings.register(MODULE_ID, key, {
    name: settingText(key, "name"), hint: settingText(key, "hint"),
    scope: "world", config: visible, requiresReload: visible,
    type: Boolean, default: defaultValue, onChange: scheduleRedraw
  });
  worldBool("rangeEnabled", false, true);
  worldBool("rangeSmartEnabled", false, true);
  worldBool("rangeShowFar", false);
  worldBool("rangeAutoNewRound", true);
  worldBool("rangeShowBadge", true);
  worldBool("rangeSmartTargetLine", true);
  for (const key of BAND_ORDER) {
    const label = `rangeBand${key[0].toUpperCase()}${key.slice(1)}`;
    game.settings.register(MODULE_ID, label, {
      name: settingText(label, "name"), hint: settingText(label, "hint"),
      scope: "world", config: false, type: Number, range: {min: 0.1, max: 500, step: 0.1},
      default: DEFAULT_BANDS[key], onChange: scheduleRedraw
    });
  }
  game.settings.register(MODULE_ID, "rangeFillOpacity", {
    name: settingText("rangeFillOpacity", "name"), hint: settingText("rangeFillOpacity", "hint"),
    scope: "world", config: false, type: Number, range: {min: 0, max: 0.4, step: 0.05},
    default: 0.1, onChange: scheduleRedraw
  });
  game.settings.register(MODULE_ID, "rangeShowOverlay", {
    name: settingText("rangeShowOverlay", "name"), hint: settingText("rangeShowOverlay", "hint"),
    scope: "client", config: false, type: Boolean, default: true, onChange: scheduleRedraw
  });
  game.settings.register(MODULE_ID, "rangeBudget", {
    name: settingText("rangeBudget", "name"), hint: settingText("rangeBudget", "hint"),
    scope: "client", config: false, type: Number, default: 1,
    choices: {1: Lang.lang === "pl" ? "1 manewr (Short)" : "1 maneuver (Short)",
              2: Lang.lang === "pl" ? "2 manewry (Medium)" : "2 maneuvers (Medium)"},
    onChange: scheduleRedraw
  });
  const type = createRangeConfigApp();
  if (type && typeof game.settings.registerMenu === "function") {
    game.settings.registerMenu(MODULE_ID, "rangeAdvancedConfig", {
      name: settingText("rangeAdvancedConfig", "name"),
      label: settingText("rangeAdvancedConfig", "label"),
      hint: settingText("rangeAdvancedConfig", "hint"),
      icon: "fa-solid fa-sliders", type, restricted: true
    });
  }
}

export function initializeRangeBands() {
  if (mapHooksInstalled) return;
  mapHooksInstalled = true;
  Hooks.on("canvasReady", scheduleRedraw);
  Hooks.on("canvasTearDown", () => { destroyOverlay(); clearBadge(); });
  Hooks.on("controlToken", scheduleRedraw);
  Hooks.on("targetToken", scheduleRedraw);
  Hooks.on("refreshToken", scheduleRedraw);
  Hooks.on("updateToken", scheduleRedraw);
  Hooks.on("preUpdateToken", captureRangeMovement);
  Hooks.on("updateCombat", scheduleRedraw);
  Hooks.on("deleteCombat", scheduleRedraw);
  Hooks.on("createCombat", scheduleRedraw);
  scheduleRedraw();
}
