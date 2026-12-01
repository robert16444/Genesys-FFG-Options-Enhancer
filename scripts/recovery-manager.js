import { withScrollPreservationV2 } from './scroll-persistence.js';
import { Lang } from './i18n.js';
import { ownerDocumentOf } from './popout-compat.js';
import { openNativeSkillCheck, nativeSkillPool, nativeSkillSummary } from './native-skill-check.js';
import { REST_SECONDS, longRestRecovery, recoveredStrain, medicineRecovery, medicineDifficulty, restVoteOutcome, shouldApplyRest, criticalHealingDifficulty, criticalTreatmentAllowed } from './recovery-rules.js';

const ID = 'genesys-ffg-options-enhancer';
const REST_KEY = 'longRestVote';
const REST_FLAG = 'lastLongRestId';
let app = null;
let voteBanner = null;
let gmVoteLock = false;
let restExecutionLock = false;
let initialized = false;
const t = (key, args) => Lang.t(`recovery.${key}`, args);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const unique = xs => [...new Set(xs)];
const characters = () => Array.from(game.actors ?? []).filter(actor => actor.type === 'character' && actor.system?.stats?.wounds && actor.system?.stats?.strain);
const onlinePlayers = () => Array.from(game.users ?? []).filter(user => user.active && !user.isGM);
const primaryGM = () => Array.from(game.users ?? []).filter(user => user.active && user.isGM).sort((a,b)=>String(a.id).localeCompare(String(b.id)))[0];
const leadingGM = () => Boolean(game.user?.isGM && primaryGM()?.id === game.user.id);
const world = (key, fallback) => { try { return game.settings.get(ID, key); } catch (_) { return fallback; } };
const nowRest = () => world(REST_KEY, {});
function starterParty() {
  const players = onlinePlayers();
  const owned = new Set(players.map(u => u.character?.id).filter(Boolean));
  for (const actor of characters()) {
    if (Object.entries(actor.ownership ?? {}).some(([id, level]) => players.some(p => p.id === id) && Number(level) >= 3)) owned.add(actor.id);
  }
  return [...owned];
}
function partyIds() {
  const ids = world('recoveryPartyIds', []);
  const defined = Boolean(world('recoveryPartyConfigured', false));
  return (defined && Array.isArray(ids) ? ids : starterParty()).filter(id => characters().some(a => a.id === id));
}
function ownActorChoices() {
  if (game.user?.isGM) return characters();
  return characters().filter(actor => actor.isOwner);
}
function showError(error) { console.error(`${ID} | Recovery Manager`, error); ui.notifications?.error(error?.message ?? String(error)); }
async function setVote(state) {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  return game.settings.set(ID, REST_KEY, state);
}
function chat(html) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker(), content: `<section class="gfoe-recovery-chat">${html}</section>` });
}
function stateSummary() {
  const state = nowRest();
  const label = state.status ? t(`status.${state.status}`) : t('status.idle');
  const voters = (state.voterIds ?? []).map(id => {
    const player = game.users?.get?.(id);
    return `<div class="gfoe-recovery-voter"><span>${esc(player?.name ?? id)}</span><strong>${esc(t(`vote.${state.votes?.[id] ?? 'pending'}`))}</strong></div>`;
  }).join('');
  return `<div class="gfoe-recovery-status"><strong>${esc(label)}</strong>${voters}${state.error ? `<p class="gfoe-recovery-error">${esc(state.error)}</p>` : ''}</div>`;
}
export async function beginLongRestVote() {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  if (!leadingGM()) throw new Error(t('primaryGm'));
  if (game.combat?.started) throw new Error(t('endCombatFirst'));
  const old = nowRest();
  if (['pending', 'applying'].includes(old.status)) throw new Error(t('voteInProgress'));
  const voters = onlinePlayers().map(u => u.id);
  const actorIds = partyIds();
  if (!voters.length) throw new Error(t('noVoters'));
  if (!actorIds.length) throw new Error(t('noParty'));
  const state = {
    id: foundry.utils.randomID(), status: 'pending', voterIds: voters, actorIds,
    votes: {}, createdAt: Date.now(), gmId: game.user.id, hours: 8
  };
  await setVote(state);
  try { await chat(`<h3>${esc(t('requestTitle'))}</h3><p>${esc(t('requestChat', { count: voters.length, actors: actorIds.length }))}</p>`); }
  catch (error) { console.warn(`${ID} | couldn't post Long Rest request`, error); }
  return state;
}
export async function cancelLongRestVote() {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  const state = nowRest();
  if (state.status !== 'pending' && state.status !== 'error') return;
  await setVote({ ...state, status: 'cancelled', finishedAt: Date.now() });
}

export async function castLongRestVote(choice) {
  const state = nowRest();
  if (state.status !== 'pending' || !state.voterIds?.includes(game.user?.id)) return false;
  if (state.votes?.[game.user.id]) return false;
  if (!['yes', 'no'].includes(choice)) return false;
  game.socket?.emit?.(`module.${ID}`, { type: 'GFOE_REST_VOTE', id: state.id, userId: game.user.id, choice });
  ui.notifications?.info(t('voteSent'));
  return true;
}

export async function handleRecoverySocket(payload) {
  if (payload?.type !== 'GFOE_REST_VOTE') return false;
  if (!world('recoveryEnabled', false) || !leadingGM()) return true;
  if (gmVoteLock) return true;
  gmVoteLock = true;
  try {
    const state = nowRest();
    if (state.status !== 'pending' || payload.id !== state.id) return true;
    if (!state.voterIds?.includes(payload.userId) || !['yes','no'].includes(payload.choice)) return true;
    if (state.votes?.[payload.userId]) return true;
    const votes = { ...state.votes, [payload.userId]: payload.choice };
    const outcome = restVoteOutcome(state.voterIds, votes);
    const updated = { ...state, votes, status: outcome === 'rejected' ? 'rejected' : 'pending' };
    await setVote(updated);
    if (outcome === 'rejected') {
      try { await chat(`<h3>${esc(t('rejectedTitle'))}</h3><p>${esc(t('rejectedChat'))}</p>`); }
      catch (error) { console.warn(`${ID} | couldn't post declined rest`, error); }
    }
    if (outcome === 'approved') await completeLongRest(updated);
  } catch (error) { showError(error); }
  finally { gmVoteLock = false; }
  return true;
}

export async function completeLongRest(vote) {
  if (!leadingGM()) throw new Error(t('primaryGm'));
  if (restExecutionLock) return;
  if (vote.status !== 'pending' || restVoteOutcome(vote.voterIds, vote.votes) !== 'approved') return;
  if (nowRest().id !== vote.id || nowRest().status !== 'pending') return;
  restExecutionLock = true;
  let updated = 0;
  let clockAdvanced = false;
  try {
    await setVote({ ...vote, status: 'applying' });
    for (const actorId of vote.actorIds) {
      const actor = game.actors?.get?.(actorId);
      if (!actor) throw new Error(t('missingCharacter', { id: actorId }));
      if (!shouldApplyRest(vote.id, actor.getFlag?.(ID, REST_FLAG))) continue;
      const stats = actor.system?.stats;
      if (!stats?.wounds || !stats?.strain) throw new Error(t('missingStats', { name: actor.name }));
      const recovered = longRestRecovery(stats);
      await actor.update({
        'system.stats.wounds.value': recovered.wounds,
        'system.stats.strain.value': recovered.strain,
        [`flags.${ID}.${REST_FLAG}`]: vote.id
      });
      updated++;
    }
    await game.time.advance(REST_SECONDS);
    clockAdvanced = true;
    await setVote({ ...vote, status: 'completed', finishedAt: Date.now(), appliedActors: updated, clockAdvanced: REST_SECONDS });
    try { await chat(`<h3>${esc(t('completedTitle'))}</h3><p>${esc(t('completedChat', { count: updated }))}</p>`); }
    catch (error) { console.warn(`${ID} | couldn't post completed rest`, error); }
  } catch (error) {
    console.error(`${ID} | failed long rest`, error);
    await setVote({ ...vote, status: 'error', error: String(error?.message ?? error), appliedActors: updated, clockAdvanced, finishedAt: Date.now() });
    ui.notifications?.error(t('failureHelp'));
  } finally { restExecutionLock = false; }
}

function recoveryEncounterId() { return String(world('recoveryEncounter', 1)); }
export async function nextRecoveryEncounter() {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  await game.settings.set(ID, 'recoveryEncounter', Number(world('recoveryEncounter', 1)) + 1);
}
export async function applyPostEncounterRecovery(actor, successes) {
  if (!actor || !(game.user?.isGM || actor.isOwner)) throw new Error(t('notOwner'));
  if (!actor.system?.stats?.strain) throw new Error(t('missingStats', { name: actor.name }));
  const epoch = recoveryEncounterId();
  if (String(actor.getFlag?.(ID, 'recoveryEncounter')) === epoch) throw new Error(t('alreadyRecovered'));
  const current = actor.system.stats.strain.value;
  const next = recoveredStrain(current, successes);
  await actor.update({ 'system.stats.strain.value': next, [`flags.${ID}.recoveryEncounter`]: epoch });
  try { await chat(`<h3>${esc(t('postEncounter'))}</h3><p>${esc(actor.name)}: ${esc(current)} → ${esc(next)} ${esc(t('strain'))}</p>`); }
  catch (error) { console.warn(`${ID} | recovery chat unavailable`, error); }
  return next;
}
export async function applyMedicine(healer, patient, successes, advantages, noTools = false) {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  if (!healer || !patient || !patient.system?.stats?.wounds || !patient.system?.stats?.strain) throw new Error(t('invalidMedicine'));
  const epoch = recoveryEncounterId();
  if (String(patient.getFlag?.(ID, 'medicineEncounter')) === epoch) throw new Error(t('medicineAlready'));
  const stats = patient.system.stats;
  const difficulty = medicineDifficulty(stats.wounds.value, stats.wounds.max, { selfTreatment: healer.id === patient.id, noTools });
  const recovered = medicineRecovery(stats, successes, advantages);
  const oldWounds = stats.wounds.value, oldStrain = stats.strain.value;
  await patient.update({
    'system.stats.wounds.value': recovered.wounds,
    'system.stats.strain.value': recovered.strain,
    [`flags.${ID}.medicineEncounter`]: epoch
  });
  try { await chat(`<h3>${esc(t('medicine'))}</h3><p>${esc(healer.name)} → ${esc(patient.name)} · ${esc(t('difficulty'))}: ${difficulty}</p>
    <p>${esc(t('wounds'))}: ${esc(oldWounds)} → ${recovered.wounds} · ${esc(t('strain'))}: ${esc(oldStrain)} → ${recovered.strain}</p>`); }
  catch (error) { console.warn(`${ID} | medicine chat unavailable`, error); }
  return recovered;
}

export async function applyCriticalTreatment(healer, patient, injury, successes, noTools = false) {
  if (!game.user?.isGM) throw new Error(t('gmOnly'));
  if (!healer || !patient || !injury || injury.type !== 'criticalinjury' || !Array.from(patient.items ?? []).some(i=>i.id===injury.id)) {
    throw new Error(t('invalidCritical'));
  }
  const now = Number(game.time?.worldTime ?? 0);
  const last = injury.getFlag?.(ID, 'criticalTreatmentAt') ?? injury.flags?.[ID]?.criticalTreatmentAt;
  if (!criticalTreatmentAllowed(now, last)) throw new Error(t('criticalCooldown'));
  const difficulty = criticalHealingDifficulty(injury.system?.severity, { selfTreatment: healer.id===patient.id, noTools });
  const success = Number(successes) >= 1;
  if (success) await patient.deleteEmbeddedDocuments('Item', [injury.id]);
  else await injury.update({ [`flags.${ID}.criticalTreatmentAt`]: now });
  try { await chat(`<h3>${esc(t('criticalTreatment'))}</h3><p>${esc(healer.name)} → ${esc(patient.name)}: ${esc(injury.name)}</p>
    <p>${esc(t('difficulty'))}: ${difficulty}; ${esc(t(success ? 'criticalHealed' : 'criticalFailed'))}</p>`); }
  catch (error) { console.warn(`${ID} | critical treatment chat unavailable`, error); }
  return { success, difficulty };
}

function recoveryOptions(actorList, selected) {
  return actorList.map(actor => `<option value="${esc(actor.id)}" ${actor.id === selected ? 'selected' : ''}>${esc(actor.name)}</option>`).join('');
}

const RECOVERY_SKILLS = ['Cool', 'Discipline'];
function recoverySkillKey(actor, skill) {
  return Object.keys(actor?.system?.skills ?? {}).find(key => key.toLowerCase() === skill.toLowerCase()) ?? null;
}
function recoveryDiceFallback(summary) {
  if (!summary) return '';
  const dice = [
    ...Array.from({length:Math.min(10, summary.proficiency)},()=>'<span class="gfoe-recovery-fallback-die proficiency" title="Proficiency">⬢</span>'),
    ...Array.from({length:Math.min(10, summary.ability)},()=>'<span class="gfoe-recovery-fallback-die ability" title="Ability">◆</span>')
  ].join('');
  return dice || `<span class="gfoe-recovery-no-dice">${esc(t('noDice'))}</span>`;
}
function recoverySkillCards(actor, currentSkill) {
  return RECOVERY_SKILLS.map(name => {
    const key = recoverySkillKey(actor,name);
    const summary = key ? nativeSkillSummary(actor,key) : null;
    const selected = name === currentSkill;
    return `<button type="button" class="gfoe-recovery-skill-card ${selected?'is-selected':''}" data-recovery-skill-choice="${name}"
        aria-pressed="${selected}" ${key?'':'disabled'}>
      <span class="gfoe-recovery-skill-title"><i class="fa-solid fa-dice"></i> ${esc(name)}</span>
      <span class="gfoe-recovery-dice" data-recovery-dice-preview="${name}">${recoveryDiceFallback(summary)}</span>
      <span class="gfoe-recovery-skill-detail">${summary ? esc(t('skillStats', { characteristic:summary.characteristic, value:summary.score, rank:summary.rank })) : esc(t('missingSkill',{name}))}</span>
    </button>`;
  }).join('');
}

export class RecoveryManagerApp extends withScrollPreservationV2(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'gfoe-recovery-manager', classes: ['gfoe-recovery-manager'], tag: 'section',
    window: { title: 'Recovery & Long Rest', icon: 'fa-solid fa-bed', resizable: true, minimizable: true },
    position: { width: 630 }
  };
  constructor(options={}) { super(options); this.actorId=options.actorId ?? null; this.healerId=null; this.patientId=null; this.otherPatientId=null; this.recoverySkill='Cool'; this.noTools=false; this.critId=null; this.busy=false; }
  async _renderHTML() {
    const gm = Boolean(game.user?.isGM), candidates = characters(), own = ownActorChoices();
    const chosen = new Set(partyIds());
    const selectedActor = own.find(a=>a.id===this.actorId) ?? own[0] ?? null;
    this.actorId = selectedActor?.id ?? null;
    const healer = candidates.find(a=>a.id===this.healerId) ?? selectedActor ?? candidates[0];
    const patient = candidates.find(a=>a.id===this.patientId) ?? candidates.find(a=>a.id !== healer?.id) ?? healer ?? candidates[0];
    const injuries = Array.from(patient?.items ?? []).filter(item => item.type==='criticalinjury');
    const selectedInjury = injuries.find(item => item.id===this.critId) ?? injuries[0] ?? null;
    const criticalOptions = injuries.map(i => `<option value="${esc(i.id)}" ${i.id===selectedInjury?.id?'selected':''}>${esc(i.name)} · ${esc(t('severity'))} ${esc(i.system?.severity)}</option>`).join('');
    const criticalDifficulty = selectedInjury ? criticalHealingDifficulty(selectedInjury.system?.severity, { selfTreatment: healer?.id===patient?.id }) : null;
    const lastTreatment = selectedInjury?.getFlag?.(ID,'criticalTreatmentAt') ?? selectedInjury?.flags?.[ID]?.criticalTreatmentAt;
    const criticalAllowed = selectedInjury && criticalTreatmentAllowed(Number(game.time?.worldTime ?? 0), lastTreatment);
    const state = nowRest();
    const canStart = !['pending','applying'].includes(state.status);
    const partyHtml = candidates.map(actor => `<label class="gfoe-recovery-character"><input type="checkbox" data-party="${esc(actor.id)}" ${chosen.has(actor.id)?'checked':''} ${gm && canStart?'':'disabled'}><img src="${esc(actor.img)}" alt=""><span>${esc(actor.name)}</span><small>${esc(t('wounds'))}: ${esc(actor.system.stats.wounds.value)} · ${esc(t('strain'))}: ${esc(actor.system.stats.strain.value)}</small></label>`).join('');
    const mine = state.status === 'pending' && state.voterIds?.includes(game.user?.id) && !state.votes?.[game.user.id];
    const selfSelect = own.length ? `<select data-recovery-actor>${recoveryOptions(own,selectedActor?.id)}</select>` : esc(t('noCharacters'));
    const activeRecovery = RECOVERY_SKILLS.includes(this.recoverySkill) && recoverySkillKey(selectedActor,this.recoverySkill) ? this.recoverySkill : RECOVERY_SKILLS.find(name=>recoverySkillKey(selectedActor,name)) ?? 'Cool';
    this.recoverySkill=activeRecovery;
    const isSelfTreatment = Boolean(healer?.id && healer.id===patient?.id);
    const html = `<main class="gfoe-recovery-root"><header><h2><i class="fa-solid fa-bed"></i> ${esc(t('title'))}</h2><p>${esc(t('intro'))}</p></header>
    ${gm ? `<section><h3>${esc(t('party'))}</h3><p class="gfoe-recovery-help">${esc(t('partyHint'))}</p><div class="gfoe-recovery-party">${partyHtml}</div></section>` : ''}
    <section><h3>${esc(t('longRest'))}</h3><p class="gfoe-recovery-help">${esc(t('longRestHint'))}</p>
      ${stateSummary()}
      <div class="gfoe-recovery-buttons">${gm ? `<button data-recovery-command="begin" ${canStart?'':'disabled'}><i class="fa-solid fa-mug-hot"></i> ${esc(t('propose'))}</button>
      <button data-recovery-command="cancel" ${['pending','error'].includes(state.status)?'':'disabled'}>${esc(t('cancel'))}</button>` : ''}
      ${mine ? `<button data-recovery-command="yes">${esc(t('agree'))}</button><button data-recovery-command="no">${esc(t('decline'))}</button>` : ''}</div></section>
    <section data-post-encounter><h3>${esc(t('postEncounter'))}</h3><p class="gfoe-recovery-help">${esc(t('postEncounterHint'))}</p>
      <div class="gfoe-recovery-row"><label>${esc(t('character'))} ${selfSelect}</label></div>
      <p class="gfoe-recovery-help">${esc(t('chooseRecoverySkill'))}</p>
      <div class="gfoe-recovery-skill-grid" role="group" aria-label="${esc(t('chooseRecoverySkill'))}">${recoverySkillCards(selectedActor,activeRecovery)}</div>
      <div class="gfoe-recovery-row"><button data-recovery-command="roll-recovery" ${selectedActor&&recoverySkillKey(selectedActor,activeRecovery)?'':'disabled'}>${esc(t('rollNative'))}</button>
      <label>${esc(t('netSuccesses'))}<input type="number" min="0" max="99" step="1" data-recovery-successes value="0"></label>
      <button data-recovery-command="apply-recovery" ${selectedActor?'':'disabled'}>${esc(t('applyRecovery'))}</button></div>
      ${gm ? `<button data-recovery-command="new-encounter">${esc(t('newEncounter'))}</button>`:''}
    </section>
    ${gm ? `<section><h3>${esc(t('medicine'))}</h3><p class="gfoe-recovery-help">${esc(t('medicineHint'))}</p>
      <div class="gfoe-recovery-row"><label>${esc(t('healer'))}<select data-healer>${recoveryOptions(candidates,healer?.id)}</select></label><label>${esc(t('patient'))}<select data-patient>${recoveryOptions(candidates,patient?.id)}</select></label></div>
      <div class="gfoe-recovery-row gfoe-recovery-medicine-toggles">
        <label class="gfoe-recovery-toggle"><input type="checkbox" data-self-treatment ${isSelfTreatment?'checked':''}> ${esc(t('selfTreatment'))}</label>
        <label class="gfoe-recovery-toggle"><input type="checkbox" data-no-tools ${this.noTools?'checked':''}> ${esc(t('noTools'))}</label>
      </div><p class="gfoe-recovery-help">${esc(t('selfTreatmentHint'))}</p>
      <div class="gfoe-recovery-row"><strong data-medicine-difficulty></strong></div>
      <div class="gfoe-recovery-row"><button data-recovery-command="roll-medicine">${esc(t('rollNative'))}</button>
      <label>${esc(t('netSuccesses'))}<input type="number" min="0" max="99" data-medicine-successes value="0"></label>
      <label>${esc(t('netAdvantages'))}<input type="number" min="0" max="99" data-medicine-advantages value="0"></label>
      <button data-recovery-command="apply-medicine">${esc(t('applyMedicine'))}</button></div></section>
      <section><h3>${esc(t('criticalTreatment'))}</h3><p class="gfoe-recovery-help">${esc(t('criticalTreatmentHint'))}</p>
      <div class="gfoe-recovery-row"><label>${esc(t('criticalInjury'))}<select data-critical-injury ${selectedInjury?'':'disabled'}>${criticalOptions || `<option>${esc(t('noCritical'))}</option>`}</select></label>
      <strong data-critical-difficulty>${selectedInjury ? `${esc(t('difficulty'))}: ${criticalDifficulty}` : ''}</strong></div>
      ${selectedInjury && !criticalAllowed ? `<p class="gfoe-recovery-error">${esc(t('criticalCooldown'))}</p>` : ''}
      <div class="gfoe-recovery-row"><button data-recovery-command="roll-critical" ${criticalAllowed?'':'disabled'}>${esc(t('rollNative'))}</button>
      <label>${esc(t('netSuccesses'))}<input type="number" min="0" max="99" data-critical-successes value="0"></label>
      <button data-recovery-command="apply-critical" ${criticalAllowed?'':'disabled'}>${esc(t('applyCritical'))}</button></div></section>`:''}
    <p class="gfoe-recovery-help">${esc(t('manualResultsHint'))}</p></main>`;
    const template = ownerDocumentOf(this).createElement('template'); template.innerHTML = html; return template.content;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element?.querySelector('.gfoe-recovery-root'); if (!root) return;
    const actor = id => game.actors?.get?.(id);
    const settingActor = () => actor(root.querySelector('[data-recovery-actor]')?.value);
    const healer = () => actor(root.querySelector('[data-healer]')?.value);
    const patient = () => actor(root.querySelector('[data-patient]')?.value);
    const number = selector => Math.max(0, Math.min(99, Math.trunc(Number(root.querySelector(selector)?.value) || 0)));
    const previewRecoveryDice = () => {
      const a = settingActor();
      for (const button of root.querySelectorAll('[data-recovery-skill-choice]')) {
        const name = button.dataset.recoverySkillChoice;
        button.classList.toggle('is-selected',this.recoverySkill === name);
        button.setAttribute('aria-pressed', String(this.recoverySkill === name));
        const host = button.querySelector('[data-recovery-dice-preview]');
        const key = recoverySkillKey(a,name);
        if (!host || !key || !globalThis.DicePoolFFG) continue;
        try {
          const preview = nativeSkillPool({actor:a,skillKey:key,difficulty:0}).renderPreview();
          if (preview) host.replaceChildren(preview);
        } catch (error) { console.warn(`${ID} | recovery dice preview unavailable`, error); }
      }
    };
    previewRecoveryDice();
    root.querySelectorAll('[data-recovery-skill-choice]').forEach(button=>button.addEventListener('click',()=> {
      if (button.disabled) return;
      this.recoverySkill=button.dataset.recoverySkillChoice;
      for (const choice of root.querySelectorAll('[data-recovery-skill-choice]')) {
        const active=choice.dataset.recoverySkillChoice===this.recoverySkill;
        choice.classList.toggle('is-selected',active);
        choice.setAttribute('aria-pressed',String(active));
      }
    }));
    const selfInput = root.querySelector('[data-self-treatment]');
    const healerSelect = root.querySelector('[data-healer]');
    const patientSelect = root.querySelector('[data-patient]');
    const syncSelfTreatment = () => {
      if (!selfInput || !healerSelect || !patientSelect) return;
      if (selfInput.checked) {
        if (patientSelect.value !== healerSelect.value) this.otherPatientId=patientSelect.value;
        patientSelect.value=healerSelect.value;
        this.patientId=patientSelect.value;
        patientSelect.disabled=true;
      } else {
        patientSelect.disabled=false;
        if (patientSelect.value===healerSelect.value) {
          const other=[...patientSelect.options].find(o=>o.value===this.otherPatientId && o.value!==healerSelect.value)
            ?? [...patientSelect.options].find(o=>o.value!==healerSelect.value);
          if (other) {patientSelect.value=other.value;this.patientId=other.value;}
          else {selfInput.checked=true;patientSelect.disabled=true;this.patientId=healerSelect.value;}
        }
      }
    };
    syncSelfTreatment();
    const difficultyView = () => {
      const med = root.querySelector('[data-medicine-difficulty]'); if (!med) return;
      const p = patient(); if (!p) return;
      const noTools = root.querySelector('[data-no-tools]')?.checked;
      med.textContent = `${t('difficulty')}: ${medicineDifficulty(p.system.stats.wounds.value, p.system.stats.wounds.max, { selfTreatment: Boolean(selfInput?.checked && healer()?.id === p.id), noTools })}`;
      const injury = Array.from(p.items ?? []).find(item=>item.id===root.querySelector('[data-critical-injury]')?.value);
      const view = root.querySelector('[data-critical-difficulty]');
      if (view && injury) view.textContent = `${t('difficulty')}: ${criticalHealingDifficulty(injury.system?.severity,{ selfTreatment: Boolean(selfInput?.checked && healer()?.id===p.id), noTools })}`;
    };
    root.querySelector('[data-no-tools]')?.addEventListener('change',e=>{this.noTools=e.target.checked;difficultyView();});
    root.querySelector('[data-critical-injury]')?.addEventListener('change', difficultyView);
    selfInput?.addEventListener('change',()=>{syncSelfTreatment();this.critId=null;difficultyView();if(this.rendered)this.render({force:true});});
    difficultyView();
    root.querySelector('[data-recovery-actor]')?.addEventListener('change', e=>{this.actorId=e.target.value;if(this.rendered)this.render({force:true});});
    healerSelect?.addEventListener('change', e=>{
      this.healerId=e.target.value;
      if (selfInput?.checked) {patientSelect.value=e.target.value;this.patientId=e.target.value;}
      else if(patientSelect?.value===e.target.value) syncSelfTreatment();
      this.critId=null;difficultyView();if(this.rendered)this.render({force:true});
    });
    patientSelect?.addEventListener('change', e=>{this.patientId=e.target.value;this.critId=null;
      if (selfInput) selfInput.checked=e.target.value===healerSelect?.value;
      syncSelfTreatment();difficultyView();if(this.rendered)this.render({force:true});
    });
    root.querySelector('[data-critical-injury]')?.addEventListener('change', e=>{this.critId=e.target.value;});
    root.querySelectorAll('[data-party]').forEach(input => input.addEventListener('change', async () => {
      if (!game.user?.isGM) return;
      const ids = new Set(partyIds());
      if (input.checked) ids.add(input.dataset.party); else ids.delete(input.dataset.party);
      await game.settings.set(ID, 'recoveryPartyIds', [...ids]);
      await game.settings.set(ID, 'recoveryPartyConfigured', true);
    }));
    root.addEventListener('click', async event => {
      const command = event.target.closest?.('[data-recovery-command]')?.dataset.recoveryCommand;
      if (!command || this.busy) return;
      this.busy = true;
      try {
        switch (command) {
          case 'begin': await beginLongRestVote(); break;
          case 'cancel': await cancelLongRestVote(); break;
          case 'yes': case 'no': await castLongRestVote(command); break;
          case 'new-encounter': await nextRecoveryEncounter(); break;
          case 'roll-recovery': {
            const a = settingActor(); if (!a) throw new Error(t('noCharacters'));
            const key = recoverySkillKey(a, this.recoverySkill);
            if (!key) throw new Error(t('missingSkill', { name: this.recoverySkill }));
            await openNativeSkillCheck({ actor:a, skillKey:key, difficulty:0, label:t('postEncounter') });
            break;
          }
          case 'apply-recovery': await applyPostEncounterRecovery(settingActor(), number('[data-recovery-successes]')); break;
          case 'roll-medicine': {
            const a = healer(), p = patient();
            const key = Object.keys(a?.system?.skills ?? {}).find(k=>k.toLowerCase()==='medicine');
            if (!key) throw new Error(t('missingSkill', { name:'Medicine' }));
            const difficulty = medicineDifficulty(p.system.stats.wounds.value,p.system.stats.wounds.max, { selfTreatment:Boolean(selfInput?.checked && a.id===p.id), noTools:root.querySelector('[data-no-tools]')?.checked });
            await openNativeSkillCheck({ actor:a, skillKey:key, difficulty, label:`Medicine → ${p.name}` });
            break;
          }
          case 'apply-medicine': await applyMedicine(healer(),patient(),number('[data-medicine-successes]'),number('[data-medicine-advantages]'),root.querySelector('[data-no-tools]')?.checked); break;
          case 'roll-critical': {
            const a = healer(), p = patient();
            const injury = Array.from(p?.items ?? []).find(item=>item.id===root.querySelector('[data-critical-injury]')?.value);
            if (!injury) throw new Error(t('invalidCritical'));
            const now = Number(game.time?.worldTime ?? 0);
            const last = injury.getFlag?.(ID,'criticalTreatmentAt') ?? injury.flags?.[ID]?.criticalTreatmentAt;
            if (!criticalTreatmentAllowed(now,last)) throw new Error(t('criticalCooldown'));
            const key = Object.keys(a?.system?.skills ?? {}).find(k=>k.toLowerCase()==='medicine');
            if (!key) throw new Error(t('missingSkill',{name:'Medicine'}));
            await openNativeSkillCheck({actor:a,skillKey:key,difficulty:criticalHealingDifficulty(injury.system?.severity,{selfTreatment:a.id===p.id,noTools:root.querySelector('[data-no-tools]')?.checked}),label:`Medicine (Critical Injury) → ${p.name}`});
            break;
          }
          case 'apply-critical': {
            const p = patient(), injury = Array.from(p?.items ?? []).find(item=>item.id===root.querySelector('[data-critical-injury]')?.value);
            await applyCriticalTreatment(healer(),p,injury,number('[data-critical-successes]'),root.querySelector('[data-no-tools]')?.checked);
            break;
          }
        }
        if (this.rendered && !['roll-recovery','roll-medicine','roll-critical'].includes(command)) await this.render({force:true});
      } catch (error) { showError(error); }
      finally { this.busy=false; }
    });
  }
}
export function openRecoveryManager({ actorId } = {}) {
  if (!world('recoveryEnabled', false)) return ui.notifications?.warn(t('disabled'));
  if (!app) app = new RecoveryManagerApp({ actorId });
  if (actorId) app.actorId = actorId;
  app.render({ force: true });
  return app;
}
function renderVoteBanner() {
  if (voteBanner) { voteBanner.remove(); voteBanner=null; }
  if (!world('recoveryEnabled', false) || game.user?.isGM) return;
  const state = nowRest();
  if (state.status !== 'pending' || !state.voterIds?.includes(game.user?.id)) return;
  if (!globalThis.document?.body) return;
  const root = document.createElement('aside'); root.className='gfoe-recovery-banner';
  const voted = state.votes?.[game.user.id];
  root.innerHTML = `<h3><i class="fa-solid fa-campground"></i> ${esc(t('requestTitle'))}</h3>
    <p>${esc(t('bannerHint'))}</p><p>${esc(t('votesLeft',{count:state.voterIds.filter(id=>!state.votes?.[id]).length}))}</p>
    ${voted ? `<strong>${esc(t(`vote.${voted}`))}</strong>` : `<div><button data-vote="yes">${esc(t('agree'))}</button><button data-vote="no">${esc(t('decline'))}</button></div>`}`;
  root.addEventListener('click', async e => { const vote=e.target.closest('[data-vote]')?.dataset.vote; if (vote) await castLongRestVote(vote); });
  document.body.append(root); voteBanner=root;
}
export function registerRecoverySettings() {
  game.settings.register(ID,'recoveryEnabled',{ name:'Recovery & Healing Manager / Long Rest vote', hint:'Optional Genesys recovery, Medicine and party long rest voting (off by default).',scope:'world',config:true,requiresReload:true,type:Boolean,default:false,onChange:()=>{renderVoteBanner();app?.rendered&&app.render({force:true});try{ui.controls?.render?.({force:true});}catch(_){} } });
  game.settings.register(ID,'recoveryPartyConfigured',{ name:'Recovery party selection configured',scope:'world',config:false,type:Boolean,default:false });
  game.settings.register(ID,'recoveryPartyIds',{ name:'Recovery party actors',scope:'world',config:false,type:Array,default:[],onChange:()=>app?.rendered&&app.render({force:true}) });
  game.settings.register(ID,REST_KEY,{ name:'Long rest voting state',scope:'world',config:false,type:Object,default:{},onChange:()=>{renderVoteBanner();app?.rendered&&app.render({force:true});} });
  game.settings.register(ID,'recoveryEncounter',{name:'Recovery encounter counter',scope:'world',config:false,type:Number,default:1,
    onChange:()=>{
      if (!world('recoveryEnabled',false) || game.user?.isGM) return;
      const actor=ownActorChoices().find(a=>Number(a.system?.stats?.strain?.value)>0 &&
        RECOVERY_SKILLS.some(skill=>recoverySkillKey(a,skill)));
      if (actor) {
        openRecoveryManager({actorId:actor.id});
        ui.notifications?.info(t('encounterRecoveryReady'));
      }
    }
  });
}
export function initializeRecoveryManager() {
  if (initialized) return; initialized=true;
  renderVoteBanner();
  Hooks.on('deleteCombat', async () => {
    if (leadingGM() && world('recoveryEnabled',false)) {
      try { await nextRecoveryEncounter(); } catch (error) { showError(error); }
    }
  });
}
