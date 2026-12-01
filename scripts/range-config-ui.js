import { withScrollPreservationV2 } from './scroll-persistence.js';
import { Lang } from "./i18n.js";
import { BAND_ORDER, DEFAULT_BANDS } from "./range-bands-rules.js";
import { RANGE_PRESETS, detectRangePreset, prepareRangeSettings } from "./range-config-rules.js";
import { offerWorldReload } from "./settings-reload.js";

const MODULE_ID = "genesys-ffg-options-enhancer";
const settingsKeys = ["rangeShowFar", "rangeAutoNewRound", "rangeShowBadge", "rangeSmartTargetLine"];
const label = key => Lang.t(`rangeConfig.${key}`);
function read(key, fallback) { try {return game.settings.get(MODULE_ID, key) ?? fallback;} catch (_) {return fallback;} }

export function createRangeConfigApp() {
  const { ApplicationV2, HandlebarsApplicationMixin } = globalThis.foundry?.applications?.api ?? {};
  if (!ApplicationV2 || !HandlebarsApplicationMixin) return null;
  return class RangeBandsConfig extends HandlebarsApplicationMixin(withScrollPreservationV2(ApplicationV2)) {
    static DEFAULT_OPTIONS = {
      id: `${MODULE_ID}-range-config`,
      tag: "form",
      classes: ["gfoe-range-config"],
      position: {width: 570, height: "auto"},
      window: {icon: "fa-solid fa-ruler-combined", resizable: true},
      form: {closeOnSubmit: false, handler: this.#onSubmit}
    };
    static PARTS = {content: {template: `modules/${MODULE_ID}/templates/range-config.hbs`}};
    get title() {return label("title");}
    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const bands = Object.fromEntries(BAND_ORDER.map(band => [band, read(`rangeBand${band[0].toUpperCase()}${band.slice(1)}`, DEFAULT_BANDS[band])]));
      const preset = detectRangePreset(bands);
      return {
        ...context,
        intro: label("intro"), presetLabel: label("preset"),
        customLabel: label("custom"), customHint: label("customHint"),
        radiusLabel: label("radii"), cellLabel: label("cells"),
        saveLabel: label("save"), reloadHint: label("reloadHint"),
        presetOptions: ["compact", "standard", "wide", "custom"].map(value => ({value, name:label(value), selected:preset===value})),
        bands: BAND_ORDER.map(band => ({key:band, name:Lang.t(`ranges.bands.${band}`), value:bands[band]})),
        settings: settingsKeys.map(key => ({key, name:label(key), checked:Boolean(read(key, key === "rangeShowFar" ? false : true))})),
        opacity: Number(read("rangeFillOpacity", 0.1)), opacityLabel: label("opacity"),
      };
    }
    async _onRender(context, options) {
      await super._onRender(context, options);
      const selector = this.element?.querySelector?.('[name="rangePreset"]');
      const radii = this.element?.querySelector?.('[data-gfoe-custom-radii]');
      if (!selector || !radii) return;
      const toggle = () => {
        radii.hidden = selector.value !== "custom";
        for (const input of radii.querySelectorAll?.("input[data-range-band]") ?? []) input.disabled = selector.value !== "custom";
      };
      selector.addEventListener("change", toggle);
      toggle();
    }
    static async #onSubmit(_event, form) {
      if (!game.user?.isGM) return;
      const preset = form.querySelector('[name="rangePreset"]')?.value;
      const custom = Object.fromEntries(BAND_ORDER.map(key => [key, form.querySelector(`[data-range-band="${key}"]`)?.value]));
      const options = Object.fromEntries(settingsKeys.map(key => [key, Boolean(form.querySelector(`[name="${key}"]`)?.checked)]));
      options.rangeFillOpacity = form.querySelector('[name="rangeFillOpacity"]')?.value;
      let patch;
      try { patch = prepareRangeSettings({preset, custom, options}); }
      catch (error) {ui.notifications?.error(error.message); return;}
      const changed = Object.entries(patch).filter(([key, value]) => read(key, key.startsWith("rangeBand") ? undefined : null) !== value);
      if (!changed.length) {await this.close(); return;}
      try {for (const [key, value] of changed) await game.settings.set(MODULE_ID, key, value);}
      catch (error) {ui.notifications?.error(`${label("saveError")}: ${error.message}`); return;}
      await this.close();
      await offerWorldReload();
    }
  };
}
