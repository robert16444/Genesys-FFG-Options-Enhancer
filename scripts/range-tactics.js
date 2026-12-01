import { BAND_ORDER, DEFAULT_BANDS, getBand, normalizeBands } from './range-bands-rules.js';

export function tokenFootprint(token, gridSize = 100) {
  const doc = token?.document ?? token;
  const size = Math.max(1, Number(gridSize) || 100);
  const x = Number(doc?.x ?? 0), y = Number(doc?.y ?? 0);
  const w = Math.max(0.01, Number(doc?.width ?? 1)) * size;
  const h = Math.max(0.01, Number(doc?.height ?? 1)) * size;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

export function tokenDistanceInCells(a, b, gridSize = 100) {
  const A = tokenFootprint(a, gridSize), B = tokenFootprint(b, gridSize);
  const dx = Math.max(0, A.x - (B.x + B.w), B.x - (A.x + A.w));
  const dy = Math.max(0, A.y - (B.y + B.h), B.y - (A.y + A.h));
  return Math.hypot(dx, dy) / Math.max(1, Number(gridSize) || 100);
}

export function tacticalDistance(a, b, gridSize, bands = DEFAULT_BANDS) {
  const cells = tokenDistanceInCells(a, b, gridSize);
  return { cells, band: getBand(cells, normalizeBands(bands)) };
}

export function rangedDifficulty(band) {
  return ({ engaged: 1, short: 1, medium: 2, long: 3, extreme: 4 })[band] ?? null;
}

export function normalizeWeaponRange(value) {
  const name = String(value?.adjusted ?? value?.value ?? value?.label ?? value ?? '')
    .replace(/^(SWFFG\.)?WeaponRange/i, '').trim().toLowerCase();
  const exact = BAND_ORDER.find(b => name === b);
  return exact ?? BAND_ORDER.find(b => name.includes(b)) ?? null;
}

export function assessWeapon(item, band) {
  const skill = String(item?.system?.skill?.value ?? item?.system?.skill ?? '').toLowerCase();
  const isMelee = /melee|brawl|lightsaber|br[eó]ń bia|walka wr[eę]cz/.test(skill);
  const weaponMax = normalizeWeaponRange(item?.system?.range);
  if (band === 'beyond') return { canHit: false, difficulty: null, warning: 'beyond' };
  if (isMelee) return { canHit: band === 'engaged', difficulty: 2, warning: band === 'engaged' ? null : 'melee' };
  if (!weaponMax) return { canHit: null, difficulty: rangedDifficulty(band), warning: 'unknown' };
  const canHit = BAND_ORDER.indexOf(band) <= BAND_ORDER.indexOf(weaponMax);
  return { canHit, difficulty: rangedDifficulty(band), warning: !canHit ? 'outOfRange' : band === 'engaged' ? 'engagedSpecial' : null };
}

export function movementManeuverHint(band) {
  return ({ engaged: 1, short: 1, medium: 1, long: 3, extreme: 5 })[band] ?? null;
}
