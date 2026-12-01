export const BAND_ORDER = Object.freeze(["engaged", "short", "medium", "long", "extreme"]);
export const DEFAULT_BANDS = Object.freeze({ engaged: 1, short: 6, medium: 24, long: 60, extreme: 120 });
export const MAX_TRAIL_POINTS = 48;

export function normalizeBands(value = DEFAULT_BANDS) {
  const result = {};
  let prior = 0;
  for (const key of BAND_ORDER) {
    const raw = Number(value?.[key]);
    const n = Number.isFinite(raw) ? raw : DEFAULT_BANDS[key];
    result[key] = Math.max(prior + 0.01, Math.round(Math.min(10000, Math.max(0.01, n)) * 100) / 100);
    prior = result[key];
  }
  return result;
}

export function distance(a, b) {
  if (![a?.x, a?.y, b?.x, b?.y].every(Number.isFinite)) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function getBand(distanceInCells, bands = DEFAULT_BANDS) {
  const d = Math.max(0, Number(distanceInCells) || 0);
  const values = normalizeBands(bands);
  return BAND_ORDER.find(key => d <= values[key] + 1e-8) ?? "beyond";
}

export function movementLimit(bands, maneuvers = 1) {
  const values = normalizeBands(bands);
  return Number(maneuvers) >= 2 ? values.medium : values.short;
}

export function samePoint(a, b) {
  return distance(a, b) < 0.001;
}

export function advanceMovement(previous, start, end, roundKey, gridSize = 100) {
  const initial = (previous && previous.roundKey === roundKey &&
      Number.isFinite(previous.x) && Number.isFinite(previous.y))
    ? previous : { x: start.x, y: start.y, roundKey, trail: [] , travelled: 0 };
  const trail = Array.isArray(initial.trail)
    ? initial.trail.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    : [];
  if (trail.length === 0) trail.push([initial.x, initial.y]);
  const delta = distance(start, end);
  if (delta > 0.001) trail.push([end.x, end.y]);
  return {
    x: initial.x,
    y: initial.y,
    roundKey,
    trail: trail.slice(-MAX_TRAIL_POINTS),
    travelled: Math.max(0, Number(initial.travelled) || 0) + delta / Math.max(1, Number(gridSize) || 100)
  };
}

export function freshOrigin(position, roundKey) {
  return { x: position.x, y: position.y, roundKey, trail: [[position.x, position.y]], travelled: 0 };
}
