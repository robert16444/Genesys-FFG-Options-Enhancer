export const MODULE_ID = "genesys-ffg-options-enhancer";
export const BACKPACK_TYPE = MODULE_ID + ".backpack";
export const PERSONAL_ACTORS = new Set(["character", "rival", "nemesis", "minion"]);
export const PACKABLE_TYPES = new Set(["weapon", "armour", "gear"]);

export function backpackFor(actor) {
  return PERSONAL_ACTORS.has(actor?.type) ? actor.items?.find(i => i.type === BACKPACK_TYPE) : undefined;
}

export function containerId(item) {
  return item?.flags?.[MODULE_ID]?.backpackId ?? null;
}

export function isPacked(item) {
  const actor = item?.actor ?? item?.parent;
  const bag = backpackFor(actor);
  return !!bag && PACKABLE_TYPES.has(item.type) && containerId(item) === bag.id;
}

export function contentsOf(bag) {
  const actor = bag?.actor ?? bag?.parent;
  if (!actor || backpackFor(actor)?.id !== bag.id) return [];
  return Array.from(actor.items).filter(isPacked).sort((a, b) => (a.sort || 0) - (b.sort || 0));
}

export function nonnegative(value, fallback = 0) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export function itemQuantity(item) {
  return nonnegative(item?.system?.quantity?.value, 1);
}

export function itemEncumbrance(item) {
  const enc = item?.system?.encumbrance;
  const value = PACKABLE_TYPES.has(item?.type) && item.type !== "gear" ? enc?.adjusted ?? enc?.value : enc?.value;
  return nonnegative(value) * itemQuantity(item);
}

export function backpackSummary(bag) {
  const items = contentsOf(bag);
  const own = nonnegative(bag?.system?.encumbrance?.value, 1);
  const bonus = nonnegative(bag?.system?.thresholdBonus);
  const contents = items.reduce((sum, item) => sum + itemEncumbrance(item), 0);
  const countOwn = bag?.system?.countOwnEncumbrance !== false;
  const countContents = bag?.system?.countContentsEncumbrance !== false;
  return { items, own, bonus, contents, countOwn, countContents,
    total: (countOwn ? own : 0) + (countContents ? contents : 0),
    quantity: items.reduce((sum, item) => sum + itemQuantity(item), 0) };
}

export function relocationUpdate(item, bag) {
  if (!PACKABLE_TYPES.has(item?.type)) return null;
  const actor = item.actor ?? item.parent;
  if (!actor || (bag && (backpackFor(actor)?.id !== bag.id || (bag.actor ?? bag.parent)?.uuid !== actor.uuid))) return null;
  const update = {
    ["flags." + MODULE_ID + ".backpackId"]: bag?.id ?? null,
    ["flags." + MODULE_ID + ".backpackActor"]: bag ? actor.uuid : null
  };
  if (bag && item.system?.equippable && typeof item.system.equippable.equipped !== "undefined") update["system.equippable.equipped"] = false;
  if (bag && typeof item.system?.stowed !== "undefined") update["system.stowed"] = false;
  return update;
}

export function excludedEncumbrance(bag) {
  if (!bag) return 0;
  let excluded = 0;
  if (bag.system?.countOwnEncumbrance === false && !bag.system?.stowed) {
    excluded += nonnegative(bag.system?.encumbrance?.value, 1) * itemQuantity(bag);
  }
  if (bag.system?.countContentsEncumbrance === false) {
    for (const item of contentsOf(bag)) {
      if (item.system?.stowed) continue;
      if (item.type === "armour" && item.system?.equippable?.equipped) {
        excluded += Math.max(0, nonnegative(item.system?.encumbrance?.adjusted ?? item.system?.encumbrance?.value) - 3);
      } else {
        excluded += itemEncumbrance(item);
      }
    }
  }
  return excluded;
}

export const inventoryMoveLocks = new Set();

export function inventoryLockKey(actor, item) {
  return `${actor.uuid ?? actor.id}:${item.id}`;
}

export function parseMoveQuantity(value, available) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= available ? number : null;
}

export function matchesBagSearch(name, type, query) {
  const text = value => String(value ?? "").normalize("NFC").toLocaleLowerCase();
  const haystack = text(name) + " " + text(type);
  return text(query).trim().split(/\s+/).every(word => haystack.includes(word));
}

export function clearBackpackLocation(data) {
  const flags = data.flags?.[MODULE_ID];
  if (!flags) return data;
  delete flags.backpackId;
  delete flags.backpackActor;
  if (!Object.keys(flags).length) delete data.flags[MODULE_ID];
  if (!Object.keys(data.flags).length) delete data.flags;
  return data;
}
