import { Lang } from "./i18n.js";
import {
  MODULE_ID, BACKPACK_TYPE, PERSONAL_ACTORS, PACKABLE_TYPES, backpackFor, containerId,
  isPacked, backpackSummary, itemQuantity, itemEncumbrance, relocationUpdate, nonnegative, excludedEncumbrance, inventoryMoveLocks, inventoryLockKey, parseMoveQuantity, matchesBagSearch
} from "./backpack-rules.js";

import { isItemTransferEnabled, onSendItemClicked, canStackItems } from "./item-transfer.js";

const PATH = "modules/" + MODULE_ID;
const LEGACY_ICON = PATH + "/images/backpack.svg";
const NATIVE_ICON = "icons/containers/bags/pack-leather-white-tan.webp";
const FALLBACK_ICON = "icons/svg/item-bag.svg";
let ICON = NATIVE_ICON;
const legacyIcon = item => item?.type === BACKPACK_TYPE && item.img === LEGACY_ICON;
const defaultIcon = img => !img || img === LEGACY_ICON || img === FALLBACK_ICON || img === "icons/svg/mystery-man.svg";
const MOVE_MIME = "application/x-gfoe-backpack";

const creating = new Set();
const mounted = new WeakSet();
const wrapped = Symbol("gfoeBackpack");
const t = (key, data) => Lang.t("backpack." + key, data);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const actorOf = doc => doc?.actor ?? doc?.parent;
const rootOf = html => html?.nodeType === 1 ? html : html?.[0];
const warn = key => ui.notifications?.warn(t(key));
const editable = actor => !!actor?.isOwner && !actor.flags?.starwarsffg?.config?.enableEditMode;
const safe = async task => { try { return await task(); } catch (e) { console.error(MODULE_ID + " | Backpack", e); ui.notifications?.error(t("failed")); } };

function dragData(event) {
  try { return JSON.parse(event.dataTransfer?.getData("text/plain") || "{}"); } catch { return {}; }
}
function ownDraggedItem(actor, data) {
  if (data.type !== "Item") return null;
  if (data.uuid) return Array.from(actor.items).find(i => i.uuid === data.uuid) ?? null;
  if (data.actorId === actor.id && (data.data?._id || data.id)) return actor.items.get(data.data?._id ?? data.id);
  return null;
}
function stop(event) { event.preventDefault(); event.stopImmediatePropagation(); }
function button(action, label, icon, itemId = "") {
  return '<button type="button" class="gfoe-bag-icon" data-bag-action="' + action + '" data-bag-item-id="' + esc(itemId) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><i class="' + icon + '"></i></button>';
}

function refreshInventory(actor, app = null) {
  if (!actor) return;
  const sheets = new Set([app, actor.sheet, backpackFor(actor)?.sheet]);
  for (const sheet of sheets) if (sheet?.rendered) sheet.render(false);
}

async function chooseQuantity(item, available, bag) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2) throw new Error("Foundry DialogV2 API is unavailable.");
  return await DialogV2.wait({
    window:{title:t(bag ? "pack" : "unpack"),icon:"fas fa-briefcase"},
    position:{width:360,height:"auto"}, modal:true, rejectClose:false,
    content:`<p><strong>${esc(item.name)}</strong></p>
      <div class="form-group">
        <label>${esc(t("moveQuantity"))}</label>
        <div class="gfoe-bag-quantity-stepper">
          <button type="button" data-bag-qty="down" title="${esc(Lang.t("itemTransfer.decreaseQuantity"))}" aria-label="${esc(Lang.t("itemTransfer.decreaseQuantity"))}"><i class="fas fa-chevron-down"></i></button>
          <output data-bag-qty-display aria-live="polite">1</output>
          <input type="hidden" name="bagQuantity" value="1">
          <button type="button" data-bag-qty="up" title="${esc(Lang.t("itemTransfer.increaseQuantity"))}" aria-label="${esc(Lang.t("itemTransfer.increaseQuantity"))}"><i class="fas fa-chevron-up"></i></button>
          <button type="button" data-bag-qty="max" title="${esc(t("maxQuantity"))}">MAX</button>
        </div>
      </div>
      <p class="notes">${esc(t("moveAvailable",{quantity:available}))}</p>`,
    buttons:[
      {action:"move",label:t(bag ? "pack" : "unpack"),default:true,callback:(_event,button)=>button.form?.elements?.bagQuantity?.value},
      {action:"cancel",label:Lang.t("common.cancel"),callback:()=>null}
    ],
    render:(_event,app)=>{
      const root=app.element;
      const input=root?.querySelector('input[name="bagQuantity"]');
      const display=root?.querySelector("[data-bag-qty-display]");
      const down=root?.querySelector('[data-bag-qty="down"]');
      const up=root?.querySelector('[data-bag-qty="up"]');
      const max=root?.querySelector('[data-bag-qty="max"]');
      if (!input || !display || !down || !up || !max) return;
      const setQuantity=value=>{
        const next=Math.max(1,Math.min(available,value));
        input.value=String(next);
        display.textContent=String(next);
        down.disabled=next===1;
        up.disabled=max.disabled=next===available;
      };
      for (const [control,change] of [[down,n=>n-1],[up,n=>n+1],[max,()=>available]]) {
        control.addEventListener("click",event=>{
          event.preventDefault();
          setQuantity(change(parseMoveQuantity(input.value,available)??1));
        });
      }
      setQuantity(parseMoveQuantity(input.value,available)??1);
    }
  });
}

function stock(item) {
  return item ? Number(item.system?.quantity?.value ?? 1) : NaN;
}

function stackTarget(actor, source, targetId, update) {
  const projected = source.toObject();
  foundry.utils.mergeObject(projected, foundry.utils.expandObject(update), {inplace:true});
  const candidates = Array.from(actor.items).filter(other =>
    other.id !== source.id && PACKABLE_TYPES.has(other.type) &&
    (targetId ? containerId(other) === targetId : !isPacked(other)) &&
    Number.isSafeInteger(stock(other)) && stock(other) >= 0 &&
    canStackItems(projected, other));
  return candidates.find(other => !inventoryMoveLocks.has(inventoryLockKey(actor, other))) ?? (candidates.length ? false : null);
}

async function mergeIntoStack(actor, source, destination, quantity, available) {
  const destinationStock=stock(destination);
  const next=destinationStock+quantity;
  if (!Number.isSafeInteger(next)) return false;
  const destinationKey=inventoryLockKey(actor,destination);
  if (inventoryMoveLocks.has(destinationKey)) return false;
  inventoryMoveLocks.add(destinationKey);
  const sourceExpected=available-quantity;
  const sourceDone=()=>sourceExpected===0 ? !actor.items.has(source.id) : stock(actor.items.get(source.id))===sourceExpected;
  try {
    try {
      await actor.updateEmbeddedDocuments("Item", [{_id:destination.id,"system.quantity.value":next}]);
      if (stock(actor.items.get(destination.id))!==next) throw new Error("Destination quantity did not persist");
      if (stock(actor.items.get(source.id))!==available) throw new Error("Source stack changed during merge");
      if (sourceExpected===0) await actor.deleteEmbeddedDocuments("Item",[source.id]);
      else await actor.updateEmbeddedDocuments("Item", [{_id:source.id,"system.quantity.value":sourceExpected}]);
      if (!sourceDone()) throw new Error("Source quantity did not persist");
      return true;
    } catch (error) {
      if (sourceDone() && stock(actor.items.get(destination.id))===next) return true;
      if (stock(actor.items.get(destination.id))===next) {
        if (stock(actor.items.get(source.id))!==available) throw new Error("Source changed during merge rollback", {cause:error});
        await actor.updateEmbeddedDocuments("Item", [{_id:destination.id,"system.quantity.value":destinationStock}]);
        if (stock(actor.items.get(destination.id))!==destinationStock) throw new Error("Could not roll back destination stack", {cause:error});
      } else if (stock(actor.items.get(destination.id))!==destinationStock) {
        throw new Error("Destination changed during merge rollback", {cause:error});
      }
      console.warn(MODULE_ID+" | Backpack merge rolled back",error);
      return false;
    }
  } finally {inventoryMoveLocks.delete(destinationKey);}
}

async function relocate(actor, item, bag = null, app = null, choose = false) {
  if (!editable(actor)) return warn("notEditable");
  let live = actor.items.get(item?.id);
  if (!live || !PACKABLE_TYPES.has(live.type) || (bag && !actor.items.has(bag.id))) return warn("invalidItem");
  const targetId = bag?.id ?? null;
  const sourceId = containerId(live);
  if (sourceId === targetId) { refreshInventory(actor, app); return; }
  const lockKey = inventoryLockKey(actor, live);
  if (inventoryMoveLocks.has(lockKey)) return warn("moveBusy");
  inventoryMoveLocks.add(lockKey);
  try {
    let available = Number(live.system?.quantity?.value ?? 1);
    if (!Number.isSafeInteger(available) || available < 1) return warn("invalidQuantity");
    let quantity = available;
    if (choose && available > 1) {
      const result = await chooseQuantity(live, available, bag);
      if (result == null || result === "cancel") return;
      quantity = parseMoveQuantity(result, available);
      if (!quantity) return warn("invalidQuantity");
    }
    live = actor.items.get(item.id);
    if (!editable(actor) || !live || containerId(live) !== sourceId) return warn("moveFailed");
    available = Number(live.system?.quantity?.value ?? 1);
    if (!choose) quantity = available;
    if (!Number.isSafeInteger(available) || !parseMoveQuantity(quantity, available)) return warn("invalidQuantity");
    const update = relocationUpdate(live, bag ? actor.items.get(targetId) : null);
    if (!update || (bag && backpackFor(actor)?.id !== targetId)) return warn("invalidItem");
    const destination=stackTarget(actor,live,targetId,update);
    if (destination===false) return warn("moveBusy");
    if (destination) {
      if (!await mergeIntoStack(actor,live,destination,quantity,available)) {
        refreshInventory(actor,app);
        return warn("moveFailed");
      }
    } else if (quantity === available) {
      await actor.updateEmbeddedDocuments("Item", [{_id:live.id, ...update}]);
      if (containerId(actor.items.get(live.id)) !== targetId || !actor.items.has(live.id)) return warn("moveFailed");
    } else {
      const copy = live.toObject();
      delete copy._id;
      delete copy._stats;
      delete copy.folder;
      foundry.utils.mergeObject(copy, foundry.utils.expandObject({...update,"system.quantity.value":quantity}), {inplace:true});
      const created = await actor.createEmbeddedDocuments("Item", [copy]);
      const split = created?.[0];
      if (!split) return warn("moveFailed");
      try {
        if (containerId(split) !== targetId || itemQuantity(split) !== quantity) throw new Error("Split item was not created in the requested location");
        const current = actor.items.get(live.id);
        if (!current || itemQuantity(current) !== available || containerId(current) !== sourceId) throw new Error("Source stack changed during split");
        await actor.updateEmbeddedDocuments("Item", [{_id:live.id,"system.quantity.value":available-quantity}]);
        if (itemQuantity(actor.items.get(live.id)) !== available-quantity || !actor.items.has(live.id)) throw new Error("Source quantity did not persist");
      } catch (error) {
        const current = actor.items.get(live.id);
        if (current && itemQuantity(current) === available-quantity && containerId(current) === sourceId) {
          await actor.updateEmbeddedDocuments("Item", [{_id:live.id,"system.quantity.value":available}]);
          if (itemQuantity(actor.items.get(live.id)) !== available) throw new Error("Could not restore source stack");
        }
        await actor.deleteEmbeddedDocuments("Item", [split.id]);
        if (actor.items.has(split.id)) throw new Error("Could not roll back split item");
        console.warn(MODULE_ID + " | Backpack split rolled back", error);
        refreshInventory(actor, app);
        return warn("moveFailed");
      }
    }
    refreshInventory(actor, app);
    ui.notifications?.info?.(t(bag ? "packed" : "unpacked"));
  } finally { inventoryMoveLocks.delete(lockKey); }
}

function updateOpenBag(actor, except = null) {
  const bag = backpackFor(actor);
  if (bag && bag.id !== except && bag.sheet?.rendered) bag.sheet.render(false);
}

function bagSlot(actor, canEdit) {
  const bag = backpackFor(actor);
  const s = bag ? backpackSummary(bag) : null;
  return '<section class="gfoe-bag-slot" data-gfoe-bag-slot>' +
    '<div class="gfoe-bag-slot-head"><span><i class="fa-solid fa-briefcase"></i> ' + esc(t("slot")) + '</span><span class="gfoe-bag-slot-count">' + (bag ? "1 / 1" : "0 / 1") + '</span></div>' +
    (bag ? '<div class="gfoe-bag-slot-row"><button type="button" class="gfoe-bag-open" data-bag-action="open"><img src="' + esc((legacyIcon(bag) ? ICON : bag.img) || ICON) + '" alt=""><span><strong>' + esc(bag.name) + '</strong><small>' + esc(t("items")) + ': ' + s.quantity + ' · ' + esc(t("contentsEnc")) + ': ' + s.contents + '</small></span></button><span class="gfoe-bag-chip" title="' + esc(t(s.countOwn ? "ownEnc" : "ownExcluded")) + '">ENC ' + (s.countOwn ? s.own : "0 (" + s.own + ")") + '</span><span class="gfoe-bag-chip bonus" title="' + esc(t("bonus")) + '">+' + s.bonus + '</span>' +
      (canEdit ? button("remove", t("removeBag"), "fas fa-trash") : "") + '</div>' :
      '<div class="gfoe-bag-empty-slot"><i class="fas fa-briefcase"></i><span>' + esc(t(canEdit ? "emptySlotDrop" : "emptySlot")) + '</span></div>') +
    '</section>';
}

function mountActorSheet(app, html) {
  const actor = app.actor ?? app.document ?? app.object;
  const root = rootOf(html);
  if (!root || !PERSONAL_ACTORS.has(actor?.type)) return;
  const equipment = root.querySelector('.tab[data-tab="items"], .tab[data-tab="equipment"]');
  if (!equipment || mounted.has(equipment)) return;
  mounted.add(equipment);
  const canEdit = editable(actor) && app.options?.editable !== false;
  const bag = backpackFor(actor);
  if (bag) {
    for (const row of equipment.querySelectorAll(".item[data-item-id]")) {
      const item = actor.items.get(row.dataset.itemId);
      if (!item || !PACKABLE_TYPES.has(item.type)) continue;
      if (isPacked(item)) {
        row.remove();
        continue;
      }
      if (!canEdit) continue;
      const controls = row.querySelector(".item-controls");
      if (controls) controls.insertAdjacentHTML("afterbegin", button("pack", t("pack"), "fas fa-arrow-right-to-bracket", item.id));
      row.classList.add("gfoe-bag-packable");
    }
  }
  const firstList = equipment.querySelector("ul.items, .items-list");
  if (firstList) firstList.insertAdjacentHTML("beforebegin", bagSlot(actor, canEdit));
  else equipment.insertAdjacentHTML("afterbegin", bagSlot(actor, canEdit));
  const slot = equipment.querySelector("[data-gfoe-bag-slot]");
  equipment.addEventListener("click", event => {
    const control = event.target.closest?.("[data-bag-action]");
    if (!control) return;
    stop(event);
    const action = control.dataset.bagAction;
    safe(async () => {
      const current = backpackFor(actor);
      if (action === "open") return current?.sheet?.render(true);
      if (!canEdit || !editable(actor)) return warn("notEditable");
      if (action === "pack") {
        if (!current) return warn("emptySlot");
        const item = actor.items.get(control.dataset.bagItemId || control.closest("[data-item-id]")?.dataset.itemId);
        await relocate(actor, item, current, app, true);
      } else if (action === "remove" && current) {
        const DialogV2 = foundry.applications?.api?.DialogV2;
        const yes = DialogV2 ? await DialogV2.confirm({window:{title:t("removeBag")}, content:"<p>"+esc(t("removeConfirm"))+"</p>", modal:true, rejectClose:false}) :
          await Dialog.confirm({title:t("removeBag"), content:"<p>"+esc(t("removeConfirm"))+"</p>"});
        if (yes) await current.delete();
      }
    });
  }, true);
  if (!canEdit) return;
  equipment.addEventListener("dragover", event => {
    if (event.target.closest?.("[data-gfoe-bag-slot]") || Array.from(event.dataTransfer?.types ?? []).includes(MOVE_MIME)) {
      event.preventDefault();
      slot.classList.toggle("gfoe-bag-over", !!event.target.closest?.("[data-gfoe-bag-slot]"));
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    }
  }, true);
  equipment.addEventListener("dragleave", event => { if (!event.relatedTarget?.nodeType || !slot.contains(event.relatedTarget)) slot.classList.remove("gfoe-bag-over"); }, true);
  equipment.addEventListener("drop", event => {
    slot.classList.remove("gfoe-bag-over");
    const onSlot = !!event.target.closest?.("[data-gfoe-bag-slot]");
    const data = dragData(event);
    const item = ownDraggedItem(actor, data);
    const current = backpackFor(actor);
    if (data.gfoeBackpack) {
      stop(event);
      if (!item || !isPacked(item)) return warn("invalidItem");
      if (!onSlot) safe(() => relocate(actor, item, null, app));
      return;
    }
    if (onSlot && current) {
      stop(event);
      if (!item || !PACKABLE_TYPES.has(item.type)) return warn("invalidItem");
      safe(() => relocate(actor, item, current, app));
    } else if (onSlot) {
      stop(event);
      if (data.type !== "Item" || item) return warn("emptySlotDrop");
      safe(async () => {
        if (!editable(actor)) return warn("notEditable");
        const source = await Item.implementation.fromDropData(data);
        if (!source || source.type !== BACKPACK_TYPE || source.actor || source.isEmbedded) return warn("emptySlotDrop");
        if (backpackFor(actor)) return warn("oneBag");
        const copy = source.toObject();
        delete copy._id;
        delete copy.folder;
        await actor.createEmbeddedDocuments("Item", [copy]);
      });
    }
  }, true);
}

function typeLabel(item) {
  return game.i18n.localize("TYPES.Item." + item.type);
}

function patchActor() {
  const proto = CONFIG.Actor.documentClass?.prototype;
  if (!proto || typeof proto._calculateDerivedValues !== "function" || Object.hasOwn(proto, wrapped)) return;
  proto[wrapped] = true;
  const calculate = proto._calculateDerivedValues;
  proto._calculateDerivedValues = function (actorData, ...args) {
    const result = calculate.call(this, actorData, ...args);
    const bag = backpackFor(actorData);
    const enc = actorData?.system?.stats?.encumbrance;
    if (bag && enc) enc.value = Math.max(0, nonnegative(enc.value) - excludedEncumbrance(bag));
    return result;
  };
  const original = proto.prepareDerivedData;
  proto.prepareDerivedData = function (...args) {
    const result = original.apply(this, args);
    const bag = backpackFor(this);
    const enc = this.system?.stats?.encumbrance;
    if (bag && enc && !this.suspendedEffects && !this.flags?.starwarsffg?.config?.enableEditMode) {
      enc.max = nonnegative(enc.max) + nonnegative(bag.system.thresholdBonus);
    }
    return result;
  };
  const create = proto.createEmbeddedDocuments;
  proto.createEmbeddedDocuments = function (name, data, ...args) {
    if (name === "Item" && Array.isArray(data)) {
      const count = data.filter(i => i.type === BACKPACK_TYPE).length;
      if (count && (!PERSONAL_ACTORS.has(this.type) || count > 1 || backpackFor(this) || creating.has(this.uuid))) {
        warn(PERSONAL_ACTORS.has(this.type) ? "oneBag" : "invalidActor");
        return Promise.resolve([]);
      }
      if (count) {
        creating.add(this.uuid);
        return Promise.resolve().then(() => create.call(this, name, data, ...args)).finally(() => creating.delete(this.uuid));
      }
    }
    return create.call(this, name, data, ...args);
  };
}

async function migrateLegacyBackpackIcons() {
  if (typeof Image !== "undefined") {
    const available = await new Promise(resolve => {
      const probe = new Image();
      probe.onload = () => resolve(true);
      probe.onerror = () => resolve(false);
      probe.src = NATIVE_ICON;
    });
    if (!available) ICON = FALLBACK_ICON;
  }
  if (!game.user?.isGM) return;
  if (game.users?.activeGM && game.users.activeGM.id !== game.user.id) return;
  const report = error => console.warn(MODULE_ID + " | Backpack icon migration", error);
  const items = Array.from(game.items ?? []).filter(legacyIcon);
  for (const item of items) {
    try { await item.update({img:ICON}); } catch (error) { report(error); }
  }
  const actors = new Map(Array.from(game.actors ?? []).map(actor => [actor.uuid, actor]));
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (token.actorLink) continue;
      const actor = token.actor;
      if (actor) actors.set(actor.uuid, actor);
    }
  }
  for (const actor of actors.values()) {
    const updates = Array.from(actor.items ?? []).filter(legacyIcon).map(item => ({_id:item.id,img:ICON}));
    if (!updates.length) continue;
    try { await actor.updateEmbeddedDocuments("Item", updates); } catch (error) { report(error); }
  }
}

function registerHooks() {
  for (const hook of ["renderActorSheet", "renderActorSheetV2", "renderActorSheetFFG", "renderActorSheetFFGV2", "renderAdversarySheetFFG", "renderAdversarySheetFFGV2"]) Hooks.on(hook, mountActorSheet);
  Hooks.on("preCreateActor", actor => {
    const count = Array.from(actor.items ?? []).filter(i => i.type === BACKPACK_TYPE).length;
    if (count > 1 || (count && !PERSONAL_ACTORS.has(actor.type))) {
      warn(count > 1 ? "oneBag" : "invalidActor");
      return false;
    }
  });
  Hooks.on("preCreateItem", (item) => {
    const actor = actorOf(item);
    if (item.type === BACKPACK_TYPE) {
      if (actor?.documentName === "Actor" && (!PERSONAL_ACTORS.has(actor.type) || (backpackFor(actor) && backpackFor(actor).id !== item.id))) {
        warn(PERSONAL_ACTORS.has(actor.type) ? "oneBag" : "invalidActor");
        return false;
      }
      if (defaultIcon(item.img)) item.updateSource({img: ICON});
    } else if (containerId(item)) {
      const owner = item.flags?.[MODULE_ID]?.backpackActor;
      if (!actor || owner !== actor.uuid || backpackFor(actor)?.id !== containerId(item) || !PACKABLE_TYPES.has(item.type)) {
        item.updateSource({["flags." + MODULE_ID + ".backpackId"]: null, ["flags." + MODULE_ID + ".backpackActor"]: null});
      }
    }
  });
  Hooks.on("preUpdateItem", (item, changes, options, userId) => {
    const expanded = foundry.utils.expandObject(changes);
    if (item.type === BACKPACK_TYPE) {
      const user = game.users?.get?.(userId) ?? game.user;
      if (!user?.isGM && ["countOwnEncumbrance", "countContentsEncumbrance"].some(key =>
        Object.hasOwn(expanded.system ?? {}, key) && expanded.system[key] !== (item.system?.[key] !== false))) {
        warn("gmOnly");
        return false;
      }
    }
    if (!isPacked(item)) return;
    const newId = expanded.flags?.[MODULE_ID]?.backpackId;
    if (newId === null) return;
    if (expanded.system?.equippable?.equipped === true || expanded.system?.stowed === true) {
      warn("unpackFirst");
      return false;
    }
  });
  Hooks.on("preUpdateActor", (actor, changes) => {
    const bag = backpackFor(actor);
    if (!bag || actor.suspendedEffects || actor.flags?.starwarsffg?.config?.enableEditMode) return;
    const brawn = changes.system?.characteristics?.Brawn?.value;
    const enc = changes.system?.stats?.encumbrance;
    const priorBrawn = Number(actor.system?.characteristics?.Brawn?.value);
    const priorMax = Number(actor.system?.stats?.encumbrance?.max);
    if (brawn != null && Number(brawn) !== priorBrawn && enc?.max === priorMax + Number(brawn) - priorBrawn) enc.max -= nonnegative(bag.system.thresholdBonus);
  });
  Hooks.on("createItem", item => updateOpenBag(actorOf(item), item.id));
  Hooks.on("updateItem", (item, changes) => {
    const actor = actorOf(item);
    const expanded = foundry.utils.expandObject(changes ?? {});
    const membership = expanded.flags?.[MODULE_ID];
    if (actor?.documentName === "Actor" && (item.type === BACKPACK_TYPE || Object.hasOwn(membership ?? {}, "backpackId"))) {
      refreshInventory(actor);
    } else updateOpenBag(actor, item.id);
  });
  Hooks.on("deleteItem", (item, options, userId) => {
    const actor = actorOf(item);
    if (item.type === BACKPACK_TYPE && actor?.documentName === "Actor" && userId === game.user.id) {
      const updates = Array.from(actor.items).filter(i => containerId(i) === item.id).map(i => ({
        _id: i.id, ["flags." + MODULE_ID + ".backpackId"]: null, ["flags." + MODULE_ID + ".backpackActor"]: null
      }));
      if (updates.length) safe(() => actor.updateEmbeddedDocuments("Item", updates));
    }
    updateOpenBag(actor, item.id);
  });
  Hooks.on("dropActorSheetData", (actor, sheet, data) => {
    if (data?.gfoeBackpack) return false;
  });
}

export function registerBackpackFeature() {
  const fields = foundry.data.fields;
  const num = initial => new fields.NumberField({required:true, nullable:false, integer:true, min:0, initial});
  class BackpackData extends foundry.abstract.TypeDataModel {
    static defineSchema() {
      return {
        description: new fields.HTMLField({required:true, blank:true, initial:""}),
        encumbrance: new fields.SchemaField({value:num(1)}),
        countOwnEncumbrance: new fields.BooleanField({required:true, initial:true}),
        countContentsEncumbrance: new fields.BooleanField({required:true, initial:true}),
        quantity: new fields.SchemaField({value:new fields.NumberField({required:true, integer:true, nullable:false, min:1, max:1, initial:1})}),
        thresholdBonus: num(4),
        price: new fields.SchemaField({value:num(50)}),
        rarity: new fields.SchemaField({value:num(0)})
      };
    }
  }
  CONFIG.Item.dataModels[BACKPACK_TYPE] = BackpackData;
  if (CONFIG.Item.typeLabels) CONFIG.Item.typeLabels[BACKPACK_TYPE] = "TYPES.Item." + BACKPACK_TYPE;
  class BackpackSheet extends foundry.appv1.sheets.ItemSheet {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        classes:["starwarsffg","sheet","item","gfoe-backpack-sheet"], template:PATH+"/templates/backpack.hbs",
        width:570,height:610, resizable:true, scrollY:[".gfoe-bag-content"], submitOnChange:true, submitOnClose:false
      });
    }
    async getData(options) {
      const data = await super.getData(options);
      const bag = this.item ?? this.object;
      const actor = actorOf(bag);
      const summary = backpackSummary(bag);
      const labels = Object.fromEntries(["ownEnc","bonus","price","rarity","contentsEnc","totalEnc","contents","items","empty","dragHint","unpack","edit","description","unowned","summaryHint","quantity","enc","name","type","owner","threshold","notEditable","gmSettings","countOwn","countContents","encSettingsHint","effectiveEnc","ownExcluded","search","noMatches","send"].map(k => [k,t(k)]));
      return {...data, bag:{...bag.toObject(), img:legacyIcon(bag) ? ICON : bag.img || ICON}, labels, summary, owned:!!(actor?.documentName === "Actor"),
        canEdit: !!bag.isOwner && (!actor || editable(actor)) && this.isEditable,
        searchQuery:this._gfoeSearch ?? "",
        canSend: actor?.documentName === "Actor" && !actor.isToken && editable(actor) && this.isEditable && isItemTransferEnabled(),
        canConfigure: !!game.user?.isGM && !!bag.isOwner && (!actor || editable(actor)) && this.isEditable,
        rows:summary.items.map(i => ({id:i.id, img:i.img, name:i.name, type:typeLabel(i), qty:itemQuantity(i), enc:itemEncumbrance(i)})),
        actorName:actor?.name ?? "", threshold:actor?.system?.stats?.encumbrance?.max ?? ""};
    }
    async _updateObject(event, formData) {
      const bag = this.item ?? this.object;
      const actor = actorOf(bag);
      if (!bag.isOwner || (actor?.documentName === "Actor" && !editable(actor))) return warn("notEditable");
      const data = foundry.utils.expandObject(formData);
      if (!game.user?.isGM && data.system) {
        delete data.system.countOwnEncumbrance;
        delete data.system.countContentsEncumbrance;
      }
      await bag.update(data);
      if (actor?.documentName === "Actor") refreshInventory(actor);
      this.render(false);
    }
    activateListeners(html) {
      super.activateListeners(html);
      const root = rootOf(html);
      const bag = this.item ?? this.object;
      const actor = actorOf(bag);
      if (!root) return;
      const canMove = actor?.documentName === "Actor" && editable(actor) && this.isEditable;
      const search = root.querySelector("[data-bag-search]");
      if (search) {
        const filter = () => {
          this._gfoeSearch = search.value;
          let matches = 0;
          const rows = root.querySelectorAll(".gfoe-bag-content-row");
          for (const row of rows) {
            row.hidden = !matchesBagSearch(row.dataset.searchName, row.dataset.searchType, search.value);
            if (!row.hidden) matches++;
          }
          const empty = root.querySelector("[data-bag-no-matches]");
          if (empty) empty.hidden = !rows.length || matches > 0;
        };
        search.addEventListener("input", filter);
        root.addEventListener("change", event => { if (event.target === search) event.stopImmediatePropagation(); }, true);
        search.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); } });
        filter();
      }
      root.addEventListener("click", event => {
        const target = event.target.closest?.("[data-bag-action]");
        if (!target) return;
        stop(event);
        const item = actor?.items?.get(target.closest("[data-item-id]")?.dataset.itemId);
        if (!item || !isPacked(item)) return;
        if (target.dataset.bagAction === "edit") return item.sheet?.render(true);
        if (target.dataset.bagAction === "unpack" && canMove) safe(() => relocate(actor, item, null, this, true));
        if (target.dataset.bagAction === "send" && canMove && !actor.isToken && isItemTransferEnabled()) safe(() => onSendItemClicked(actor, item.id, target));
      }, true);
      if (!canMove) return;
      root.addEventListener("dragstart", event => {
        const row = event.target.closest?.("[data-item-id]");
        const item = actor.items.get(row?.dataset.itemId);
        if (!item || !isPacked(item)) return;
        event.stopImmediatePropagation();
        event.dataTransfer.setData("text/plain", JSON.stringify({...item.toDragData(), gfoeBackpack:true}));
        event.dataTransfer.setData(MOVE_MIME, "1");
        event.dataTransfer.effectAllowed = "move";
      }, true);
      root.addEventListener("dragover", event => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        root.querySelector(".gfoe-bag-content")?.classList.add("gfoe-bag-over");
      });
      root.addEventListener("dragleave", event => { if (!event.relatedTarget?.nodeType || !root.contains(event.relatedTarget)) root.querySelector(".gfoe-bag-content")?.classList.remove("gfoe-bag-over"); });
      root.addEventListener("drop", event => {
        stop(event);
        root.querySelector(".gfoe-bag-content")?.classList.remove("gfoe-bag-over");
        const item = ownDraggedItem(actor, dragData(event));
        if (!item || !PACKABLE_TYPES.has(item.type)) return warn("invalidItem");
        safe(() => relocate(actor, item, bag, this));
      }, true);
    }
  }
  const Items = foundry.documents.collections.Items;
  const sheetId = MODULE_ID + "." + BackpackSheet.name;
  const sheetOptions = {types:[BACKPACK_TYPE], makeDefault:true, label:"Backpack / Bag"};
  Items.registerSheet(MODULE_ID, BackpackSheet, sheetOptions);

  function ensureBackpackSheet() {
    const all = CONFIG.Item.sheetClasses;
    if (!all) return;
    if (!all[BACKPACK_TYPE]?.[sheetId]) Items.registerSheet(MODULE_ID, BackpackSheet, sheetOptions);
    const entries = all[BACKPACK_TYPE];
    if (!entries?.[sheetId]) return;
    for (const [id, entry] of Object.entries(entries)) {
      if (id === sheetId) continue;
      const scope = id.slice(0, id.lastIndexOf("."));
      if (scope && entry.cls) {
        try { Items.unregisterSheet(scope, entry.cls, {types:[BACKPACK_TYPE]}); }
        catch (error) { console.debug(MODULE_ID + " | Removing incompatible backpack sheet locally", error); }
      }
      if (all[BACKPACK_TYPE]?.[id]) delete all[BACKPACK_TYPE][id];
    }
    const own = all[BACKPACK_TYPE]?.[sheetId];
    if (own) own.default = true;
  }
  patchActor();
  Hooks.once("setup", () => { patchActor(); ensureBackpackSheet(); });
  Hooks.once("ready", ensureBackpackSheet);
  Hooks.once("ready", () => safe(migrateLegacyBackpackIcons));
  registerHooks();
}
