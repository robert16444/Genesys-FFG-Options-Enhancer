import { withScrollPreservationV2 } from './scroll-persistence.js';
import { Lang } from './i18n.js';
import { ownerDocumentOf } from './popout-compat.js';
import { obligationRanges, obligationOutcome, obligationPenalties } from './obligation-rules.js';

const MODULE_ID = 'genesys-ffg-options-enhancer';
const STATE_KEY = 'obligationManagerState';
const EFFECT_FLAG = 'sessionObligation';
const EFFECT_NAME = 'Session Obligation — Strain Threshold';
const MAX_PENALTY = 99;
let activeApp = null;
let refreshHooksRegistered = false;

const t = (key, values) => Lang.t(`obligations.${key}`, values);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
const integer = (value, fallback = 0) => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback;
const validPenalty = value => Math.max(0, Math.min(MAX_PENALTY, integer(value)));
const newId = () => foundry.utils.randomID?.() ?? Math.random().toString(36).slice(2, 12);
const actors = () => Array.from(game.actors ?? []).filter(actor => actor.type === 'character');
const actorById = id => game.actors?.get?.(id) ?? null;
const effectOf = actor => Array.from(actor?.effects ?? []).find(effect => effect.flags?.[MODULE_ID]?.[EFFECT_FLAG] === true) ?? null;

function possibleParty() {
  const nonGms = Array.from(game.users ?? []).filter(user => !user.isGM);
  const assignedIds = new Set(nonGms.map(user => user.character?.id).filter(Boolean));
  const playerIds = new Set(nonGms.map(user => user.id));
  const playerOwned = actor => Object.entries(actor.ownership ?? {}).some(([id, level]) => playerIds.has(id) && Number(level) >= 3);
  return actors().sort((a, b) => a.name.localeCompare(b.name)).map(actor => ({ actor, suggested: assignedIds.has(actor.id) || playerOwned(actor) }));
}

function safeState(data) {
  const state = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  return {
    entries: Array.isArray(state.entries) ? state.entries.filter(e => e && typeof e === 'object').map(e => ({
      id: String(e.id || newId()), actorId: String(e.actorId || ''),
      name: String(e.name || '').slice(0, 200), magnitude: Math.max(0, Math.min(1000, integer(e.magnitude))),
      source: typeof e.source === 'string' ? e.source : ''
    })) : [],
    partyIds: Array.isArray(state.partyIds) ? [...new Set(state.partyIds.filter(v => typeof v === 'string'))] : [],
    partyConfigured: Boolean(state.partyConfigured),
    lastRoll: state.lastRoll && typeof state.lastRoll === 'object' ? state.lastRoll : null
  };
}

function stateOf() {
  const state = safeState(game.settings.get(MODULE_ID, STATE_KEY));
  if (!state.partyConfigured) state.partyIds = possibleParty().filter(p => p.suggested).map(p => p.actor.id);
  return state;
}

async function saveState(state) {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  return game.settings.set(MODULE_ID, STATE_KEY, safeState(state));
}

async function applyEffect(actor, penalty) {
  const previous = effectOf(actor);
  if (!previous && !penalty) return;
  if (previous && !penalty) {
    await actor.deleteEmbeddedDocuments('ActiveEffect', [previous.id]);
    return;
  }
  if (!actor.system?.stats?.strain || !Number.isFinite(Number(actor.system.stats.strain.max))) {
    throw new Error(t('missingStrain', { name: actor.name }));
  }
  const change = [{ key: 'system.stats.strain.max', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-penalty), priority: 20 }];
  if (previous) {
    await actor.updateEmbeddedDocuments('ActiveEffect', [{ _id: previous.id, name: EFFECT_NAME, disabled: false, changes: change,
      [`flags.${MODULE_ID}.${EFFECT_FLAG}`]: true, [`flags.${MODULE_ID}.obligationPenalty`]: penalty }]);
  } else {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: EFFECT_NAME,
      icon: 'icons/svg/downgrade.svg',
      img: 'icons/svg/downgrade.svg',
      disabled: false,
      transfer: false,
      changes: change,
      flags: { [MODULE_ID]: { [EFFECT_FLAG]: true, obligationPenalty: penalty } }
    }]);
  }
}

export async function setSessionObligationPenalties(penalties = {}) {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  const all = Array.from(game.actors ?? []);
  const changes = all.filter(actor => effectOf(actor) || validPenalty(penalties[actor.id]) > 0);
  const updated = [];
  for (const actor of changes) {
    const previousPenalty = validPenalty(effectOf(actor)?.flags?.[MODULE_ID]?.obligationPenalty);
    try {
      await applyEffect(actor, validPenalty(penalties[actor.id]));
      updated.push({ actor, previousPenalty });
    } catch (error) {
      console.error(`${MODULE_ID} | Obligation effect on ${actor.name}`, error);
      for (const step of updated.reverse()) {
        try { await applyEffect(step.actor, step.previousPenalty); }
        catch (rollbackError) { console.error(`${MODULE_ID} | Obligation rollback on ${step.actor.name}`, rollbackError); }
      }
      throw new Error(t('applyFailures', { names: actor.name }));
    }
  }
}

export function importCharacterObligations(state) {
  const party = new Set(state.partyIds);
  const currentlyFound = new Set();
  let count = 0;
  for (const actor of actors().filter(a => party.has(a.id))) {
    for (const item of Array.from(actor.items ?? []).filter(i => i.type === 'obligation')) {
      const source = `${actor.id}:${item.id}`;
      currentlyFound.add(source);
      const magnitude = Math.max(0, Math.min(1000, integer(item.system?.magnitude?.value ?? item.system?.magnitude)));
      const existing = state.entries.find(entry => entry.source === source);
      if (existing) Object.assign(existing, { actorId: actor.id, name: item.name, magnitude });
      else state.entries.push({ id: newId(), actorId: actor.id, name: item.name, magnitude, source });
      count++;
    }
  }
  state.entries = state.entries.filter(entry => !entry.source || !party.has(entry.source.split(':')[0]) || currentlyFound.has(entry.source));
  return count;
}

function rangeLabel(entry) {
  if (!entry.magnitude) return '—';
  return `${String(entry.start).padStart(2, '0')}–${String(Math.min(entry.end, 100)).padStart(2, '0')}${entry.end > 100 ? ' *' : ''}`;
}

export class ObligationManagerApp extends withScrollPreservationV2(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'gfoe-obligation-manager',
    classes: ['gfoe-obligation-manager'],
    tag: 'section',
    window: { title: 'Obligation Manager', icon: 'fa-solid fa-scale-balanced', resizable: true, minimizable: true },
    position: { width: 800, height: 740 }
  };

  constructor(options = {}) {
    super({ ...options, window: { ...options.window, title: t('title') } });
    this.lastScroll = 0;
    this.manualOwner = '';
    this.manualOwnerPenalty = 2;
    this.manualPartyPenalty = 1;
    this.manualValues = {};
    this.busy = false;
  }

  _prepareState() {
    const state = stateOf();
    const candidates = possibleParty();
    const ranges = obligationRanges(state.entries);
    const total = ranges.reduce((sum, entry) => sum + entry.magnitude, 0);
    if (this.manualOwner && !candidates.some(p => p.actor.id === this.manualOwner)) this.manualOwner = '';
    return { state, candidates, ranges, total };
  }

  async _renderHTML() {
    const { state, candidates, ranges, total } = this._prepareState();
    const chosen = new Set(state.partyIds);
    const selected = state.lastRoll?.entryId ? state.entries.find(e => e.id === state.lastRoll.entryId) : null;
    const personOptions = candidates.map(p => `<option value="${escapeHTML(p.actor.id)}">${escapeHTML(p.actor.name)}</option>`).join('');
    const ownerOptions = `<option value="">${escapeHTML(t('unassigned'))}</option>${personOptions}`;
    const ownerName = id => candidates.find(p => p.actor.id === id)?.actor.name ?? t('unassigned');
    const totalLabel = total > 100 ? t('over100', { total }) : t('totalValue', { total });
    const partyHTML = candidates.length ? candidates.map(({ actor }) => {
      const previous = effectOf(actor);
      const penalty = validPenalty(previous?.flags?.[MODULE_ID]?.obligationPenalty ?? 0);
      const max = Number(actor.system?.stats?.strain?.max);
      const displayMax = Number.isFinite(max) ? `${max}` : '—';
      const manualValue = this.manualValues[actor.id] ?? penalty;
      return `<div class="gfoe-obl-person" title="${escapeHTML(actor.name)}">
        <input type="checkbox" data-party="${escapeHTML(actor.id)}" ${chosen.has(actor.id) ? 'checked' : ''}>
        <img src="${escapeHTML(actor.img || 'icons/svg/mystery-man.svg')}" alt="">
        <span class="gfoe-obl-person-name">${escapeHTML(actor.name)}<small>${escapeHTML(t('threshold'))}: ${escapeHTML(displayMax)}</small></span>
        <span class="gfoe-obl-penalty ${penalty ? 'active' : ''}">${penalty ? `−${penalty}` : '—'}</span>
        <input class="gfoe-obl-person-manual" type="number" min="0" max="99" step="1" data-manual-person="${escapeHTML(actor.id)}" value="${escapeHTML(manualValue)}" title="${escapeHTML(t('customForActor'))}">
      </div>`;
    }).join('') : `<p class="gfoe-obl-muted">${escapeHTML(t('noPlayers'))}</p>`;

    const entryHTML = ranges.length ? ranges.map((entry, index) => {
      const isSelected = selected?.id === entry.id;
      return `<tr class="${isSelected ? 'gfoe-obl-highlight' : ''}">
        <td class="gfoe-obl-number">${escapeHTML(rangeLabel(entry))}</td>
        <td><select data-entry-owner="${escapeHTML(entry.id)}">${[...candidates.map(p => ({ id: p.actor.id, name: p.actor.name })), { id: '', name: t('unassigned') }].map(p => `<option value="${escapeHTML(p.id)}" ${p.id === entry.actorId ? 'selected' : ''}>${escapeHTML(p.name)}</option>`).join('')}</select></td>
        <td><input type="text" maxlength="200" data-entry-name="${escapeHTML(entry.id)}" value="${escapeHTML(entry.name)}"></td>
        <td><input class="gfoe-obl-magnitude" type="number" min="0" max="1000" data-entry-value="${escapeHTML(entry.id)}" value="${entry.magnitude}"></td>
        <td class="gfoe-obl-table-buttons"><button type="button" data-move-up="${escapeHTML(entry.id)}" title="${escapeHTML(t('moveUp'))}" ${index === 0 ? 'disabled' : ''}><i class="fa-solid fa-chevron-up"></i></button><button type="button" data-move-down="${escapeHTML(entry.id)}" title="${escapeHTML(t('moveDown'))}" ${index === ranges.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-chevron-down"></i></button><button type="button" data-remove="${escapeHTML(entry.id)}" title="${escapeHTML(t('remove'))}"><i class="fa-solid fa-trash"></i></button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="5" class="gfoe-obl-muted">${escapeHTML(t('noObligations'))}</td></tr>`;

    const lastHTML = state.lastRoll ? `<div class="gfoe-obl-last">
      <div class="gfoe-obl-d100">${escapeHTML(String(state.lastRoll.roll).padStart(2, '0'))}</div>
      <div><strong>${escapeHTML(state.lastRoll.label || t('noHit'))}</strong>
      <div class="gfoe-obl-muted">${escapeHTML(state.lastRoll.doubles ? t('doubles') : t('regularRoll'))} · ${escapeHTML(state.lastRoll.date || '')}</div>
      <div>${escapeHTML(state.lastRoll.note || '')}</div></div></div>` : `<p class="gfoe-obl-muted">${escapeHTML(t('notRolled'))}</p>`;

    const html = `<main class="gfoe-obl-root">
      <header class="gfoe-obl-heading"><div><h2><i class="fa-solid fa-scale-balanced"></i> ${escapeHTML(t('title'))}</h2><p>${escapeHTML(t('intro'))}</p></div><span class="gfoe-obl-total">${escapeHTML(totalLabel)}</span></header>
      <section class="gfoe-obl-section"><div class="gfoe-obl-section-title"><h3><i class="fa-solid fa-users"></i> ${escapeHTML(t('party'))}</h3><button type="button" data-action="select-players">${escapeHTML(t('selectPlayers'))}</button></div>
      <p class="gfoe-obl-muted">${escapeHTML(t('partyHelp'))}</p><div class="gfoe-obl-people">${partyHTML}</div></section>
      <section class="gfoe-obl-section"><div class="gfoe-obl-section-title"><h3><i class="fa-solid fa-list-ol"></i> ${escapeHTML(t('list'))}</h3><div class="gfoe-obl-toolbar"><button type="button" data-action="import"><i class="fa-solid fa-file-import"></i> ${escapeHTML(t('import'))}</button><button type="button" data-action="add"><i class="fa-solid fa-plus"></i> ${escapeHTML(t('add'))}</button></div></div>
      <p class="gfoe-obl-muted">${escapeHTML(t('importHelp'))}</p>
      <div class="gfoe-obl-table-scroll"><table class="gfoe-obl-table"><thead><tr><th>${escapeHTML(t('range'))}</th><th>${escapeHTML(t('owner'))}</th><th>${escapeHTML(t('name'))}</th><th>${escapeHTML(t('magnitude'))}</th><th></th></tr></thead><tbody>${entryHTML}</tbody></table></div>
      ${total > 100 ? `<p class="gfoe-obl-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHTML(t('over100Help'))}</p>` : ''}
      <p class="gfoe-obl-muted">${escapeHTML(t('rangeHelp'))}</p></section>
      <section class="gfoe-obl-section"><h3><i class="fa-solid fa-dice"></i> ${escapeHTML(t('rollSection'))}</h3>
      <div class="gfoe-obl-roll-layout"><button type="button" class="gfoe-obl-primary" data-action="roll"><i class="fa-solid fa-dice-d20"></i> ${escapeHTML(t('rollButton'))}</button><div class="gfoe-obl-roll-result">${lastHTML}</div></div>
      <p class="gfoe-obl-muted">${escapeHTML(t('rollHelp'))}</p></section>
      <section class="gfoe-obl-section"><h3><i class="fa-solid fa-sliders"></i> ${escapeHTML(t('override'))}</h3>
      <p class="gfoe-obl-muted">${escapeHTML(t('overrideHelp'))}</p>
      <div class="gfoe-obl-override-grid">
        <label>${escapeHTML(t('priorityActor'))}<select data-override-owner><option value="">${escapeHTML(t('noPriority'))}</option>${personOptions}</select></label>
        <label>${escapeHTML(t('ownerReduction'))}<input type="number" min="0" max="99" data-override-owner-value value="${escapeHTML(this.manualOwnerPenalty)}"></label>
        <label>${escapeHTML(t('partyReduction'))}<input type="number" min="0" max="99" data-override-party-value value="${escapeHTML(this.manualPartyPenalty)}"></label>
      </div>
      <div class="gfoe-obl-footer"><button type="button" data-action="apply-bulk"><i class="fa-solid fa-check"></i> ${escapeHTML(t('applyOverride'))}</button><button type="button" data-action="apply-each"><i class="fa-solid fa-user-pen"></i> ${escapeHTML(t('applyCustom'))}</button><button type="button" class="gfoe-obl-danger" data-action="clear"><i class="fa-solid fa-rotate-left"></i> ${escapeHTML(t('clearAll'))}</button></div></section>
    </main>`;
    const template = ownerDocumentOf(this).createElement('template');
    template.innerHTML = html;
    return template.content;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element?.querySelector('.gfoe-obl-root');
    if (!root) return;
    root.scrollTop = this.lastScroll;
    root.addEventListener('scroll', () => { this.lastScroll = root.scrollTop; }, { passive: true });
    const owner = root.querySelector('[data-override-owner]');
    if (owner) owner.value = this.manualOwner;

    const run = (action, rerender = true) => async () => {
      if (this.busy) return;
      this.busy = true;
      root.classList.add('gfoe-obl-busy');
      try {
        await action();
        if (rerender && this.rendered) await this.render({ force: true });
      } catch (error) {
        console.error(`${MODULE_ID} | Obligation Manager`, error);
        ui.notifications?.error(error?.message ?? t('error'));
      } finally { this.busy = false; root.classList.remove('gfoe-obl-busy'); }
    };

    root.querySelectorAll('[data-party]').forEach(control => control.addEventListener('change', run(async () => {
      const state = stateOf();
      const id = control.dataset.party;
      const ids = new Set(state.partyIds);
      if (control.checked) ids.add(id); else ids.delete(id);
      state.partyConfigured = true;
      state.partyIds = [...ids];
      await saveState(state);
    })));

    root.querySelector('[data-action="select-players"]')?.addEventListener('click', run(async () => {
      const state = stateOf();
      state.partyConfigured = true;
      state.partyIds = possibleParty().filter(p => p.suggested).map(p => p.actor.id);
      await saveState(state);
    }));
    root.querySelector('[data-action="import"]')?.addEventListener('click', run(async () => {
      const state = stateOf();
      const count = importCharacterObligations(state);
      await saveState(state);
      ui.notifications?.info(t('imported', { count }));
    }));
    root.querySelector('[data-action="add"]')?.addEventListener('click', run(async () => {
      const state = stateOf();
      state.entries.push({ id: newId(), actorId: state.partyIds[0] ?? '', name: t('newEntry'), magnitude: 5, source: '' });
      await saveState(state);
    }));

    for (const kind of ['entry-owner', 'entry-name', 'entry-value']) {
      root.querySelectorAll(`[data-${kind}]`).forEach(input => input.addEventListener('change', run(async () => {
        const state = stateOf();
        const target = state.entries.find(e => e.id === input.getAttribute(`data-${kind}`));
        if (!target) return;
        if (kind === 'entry-owner') target.actorId = input.value;
        if (kind === 'entry-name') target.name = input.value.trim().slice(0, 200) || t('newEntry');
        if (kind === 'entry-value') target.magnitude = Math.max(0, Math.min(1000, integer(input.value)));
        await saveState(state);
      })));
    }

    root.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', run(async () => {
      const state = stateOf();
      state.entries = state.entries.filter(e => e.id !== button.dataset.remove);
      await saveState(state);
    })));
    for (const [attr, delta] of [['move-up', -1], ['move-down', 1]]) {
      root.querySelectorAll(`[data-${attr}]`).forEach(button => button.addEventListener('click', run(async () => {
        const state = stateOf();
        const index = state.entries.findIndex(e => e.id === button.getAttribute(`data-${attr}`));
        const other = index + delta;
        if (index < 0 || other < 0 || other >= state.entries.length) return;
        [state.entries[index], state.entries[other]] = [state.entries[other], state.entries[index]];
        await saveState(state);
      })));
    }

    owner?.addEventListener('change', () => { this.manualOwner = owner.value; });
    root.querySelector('[data-override-owner-value]')?.addEventListener('change', e => { this.manualOwnerPenalty = validPenalty(e.target.value); });
    root.querySelector('[data-override-party-value]')?.addEventListener('change', e => { this.manualPartyPenalty = validPenalty(e.target.value); });
    root.querySelectorAll('[data-manual-person]').forEach(input => input.addEventListener('change', () => {
      this.manualValues[input.dataset.manualPerson] = validPenalty(input.value);
    }));
    root.querySelector('[data-action="roll"]')?.addEventListener('click', run(() => this._roll()));
    root.querySelector('[data-action="apply-bulk"]')?.addEventListener('click', run(() => this._applyBulk()));
    root.querySelector('[data-action="apply-each"]')?.addEventListener('click', run(() => this._applyPerPlayer(root)));
    root.querySelector('[data-action="clear"]')?.addEventListener('click', run(() => this._clear()));
  }

  async _roll() {
    const state = stateOf();
    if (!state.entries.some(entry => entry.magnitude > 0)) throw new Error(t('noObligations'));
    const roll = await (new Roll('1d100')).evaluate();
    const outcome = obligationOutcome(state.entries, integer(roll.total));
    const selected = outcome.selected;
    const owningActor = selected?.actorId ? actorById(selected.actorId) : null;
    const activeOwner = owningActor && state.partyIds.includes(owningActor.id);
    const label = !selected ? t('noHit') : selected.name || t('newEntry');
    const note = !selected ? t('noHitEffect') : !activeOwner ? t('unassignedEffect') : t('effectsApplied', {
      owner: owningActor.name, special: outcome.ownerPenalty, others: outcome.partyPenalty
    });
    const penalties = obligationPenalties(outcome, state.partyIds);
    await setSessionObligationPenalties(penalties);
    state.lastRoll = {
      roll: outcome.roll, entryId: selected?.id ?? null, label: selected ? `${label}${activeOwner ? ` (${owningActor.name})` : ''}` : label,
      doubles: outcome.doubles, note, date: new Date().toLocaleString(game.i18n?.lang === 'pl' ? 'pl-PL' : 'en-US'), kind: 'roll'
    };
    await saveState(state);
    this.manualValues = {};
    const content = `<div class="gfoe-obl-chat"><h3>${escapeHTML(t('chatTitle'))}</h3><p>${escapeHTML(label)} ${activeOwner ? `— ${escapeHTML(owningActor.name)}` : ''}</p><p>${escapeHTML(note)}</p>${outcome.doubles ? `<p><strong>${escapeHTML(t('doubles'))}</strong></p>` : ''}</div>`;
    try { await roll.toMessage({ speaker: ChatMessage.getSpeaker(), flavor: content }, { rollMode: 'publicroll' }); }
    catch (error) { console.warn(`${MODULE_ID} | could not send obligation roll to chat`, error); ui.notifications?.warn(t('chatFailed')); }
  }

  async _applyBulk() {
    const state = stateOf();
    const ownerId = state.partyIds.includes(this.manualOwner) ? this.manualOwner : '';
    const values = {};
    for (const id of state.partyIds) values[id] = ownerId && id === ownerId ? this.manualOwnerPenalty : this.manualPartyPenalty;
    await setSessionObligationPenalties(values);
    state.lastRoll = { roll: '—', entryId: null, label: t('manualEffect'), doubles: false,
      note: ownerId ? t('effectsApplied', { owner: actorById(ownerId)?.name ?? '—', special: this.manualOwnerPenalty, others: this.manualPartyPenalty }) : t('manualPartyEffect', { value: this.manualPartyPenalty }),
      date: new Date().toLocaleString(), kind: 'manual' };
    await saveState(state);
    this.manualValues = {};
    ui.notifications?.info(t('manualApplied'));
  }

  async _applyPerPlayer(root) {
    const state = stateOf();
    const values = {};
    root.querySelectorAll('[data-manual-person]').forEach(input => {
      if (state.partyIds.includes(input.dataset.manualPerson)) values[input.dataset.manualPerson] = validPenalty(input.value);
    });
    await setSessionObligationPenalties(values);
    state.lastRoll = { roll: '—', entryId: null, label: t('manualEachEffect'), doubles: false,
      note: t('manualApplied'), date: new Date().toLocaleString(), kind: 'individual' };
    await saveState(state);
    this.manualValues = {};
    ui.notifications?.info(t('manualApplied'));
  }

  async _clear() {
    await setSessionObligationPenalties({});
    const state = stateOf();
    state.lastRoll = null;
    await saveState(state);
    this.manualValues = {};
    ui.notifications?.info(t('cleared'));
  }
}

export function registerObligationManagerSettings() {
  game.settings.register(MODULE_ID, 'enableObligationManager', {
    name: game.i18n?.localize?.('obligations.settingName') ?? t('settingName'),
    hint: game.i18n?.localize?.('obligations.settingHint') ?? t('settingHint'),
    scope: 'world', config: true, requiresReload: true, type: Boolean, default: true,
    onChange: () => { ui.controls?.render?.({ force: true }); }
  });
  game.settings.register(MODULE_ID, STATE_KEY, {
    name: 'Session obligation data', scope: 'world', config: false, type: Object,
    default: { entries: [], partyIds: [], partyConfigured: false, lastRoll: null }
  });
}

export function openObligationManager() {
  if (!game.user?.isGM || !game.settings.get(MODULE_ID, 'enableObligationManager')) return;
  if (!activeApp) activeApp = new ObligationManagerApp();
  activeApp.render({ force: true });
}

export function initializeObligationManager() {
  if (refreshHooksRegistered) return;
  refreshHooksRegistered = true;
  Hooks.on('updateSetting', setting => {
    if (setting.key === `${MODULE_ID}.${STATE_KEY}` && activeApp?.rendered && !activeApp.busy) activeApp.render({ force: true });
  });
}
