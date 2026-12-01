import { BAND_ORDER, DEFAULT_BANDS } from "./range-bands-rules.js";

export const RANGE_PRESETS = Object.freeze({
  compact: Object.freeze({ engaged: 1, short: 4, medium: 12, long: 30, extreme: 60 }),
  standard: DEFAULT_BANDS,
  wide: Object.freeze({ engaged: 1, short: 8, medium: 30, long: 90, extreme: 180 })
});

export function detectRangePreset(bands) {
  for (const [name, radii] of Object.entries(RANGE_PRESETS)) {
    if (BAND_ORDER.every(band => Number(bands?.[band]) === radii[band])) return name;
  }
  return "custom";
}

export function prepareRangeSettings({preset = "standard", custom = {}, options = {}} = {}) {
  const candidate = preset === "custom" ? custom : RANGE_PRESETS[preset];
  if (!candidate) throw new Error("Unknown range preset");
  let previous = 0;
  const patch = {};
  for (const band of BAND_ORDER) {
    const value = Number(candidate[band]);
    if (!Number.isFinite(value) || value < 0.1 || value > 500 || value <= previous)
      throw new Error(`Invalid ${band} radius: set increasing values between 0.1 and 500.`);
    patch[`rangeBand${band[0].toUpperCase()}${band.slice(1)}`] = value;
    previous = value;
  }
  for (const key of ["rangeShowFar", "rangeAutoNewRound", "rangeShowBadge", "rangeSmartTargetLine"]) {
    if (typeof options[key] !== "boolean") throw new Error(`Invalid option ${key}`);
    patch[key] = options[key];
  }
  const opacity = Number(options.rangeFillOpacity);
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 0.4) throw new Error("Invalid overlay opacity");
  patch.rangeFillOpacity = opacity;
  return patch;
}
