const MODULE_ID = 'genesys-ffg-options-enhancer';
const PILOT_EFFECT_KINDS = new Set(['cover', 'guardedStance']);
const NEXT_CHECK_KINDS = new Set(['boost', 'setback', 'upgradeAbility', 'upgradeDifficulty']);

const PILOT_STATUS_IDS = Object.freeze([
  'starwarsffg-boost-once',
  'starwarsffg-setback-once',
  'starwarsffg-upgrade-once',
  'gfoe-upgrade-difficulty-once',
  'gfoe-guarded-stance',
  'prone', 'starwarsffg-prone', 'gfoe-prone',
  'staggered', 'starwarsffg-staggered',
  'disoriented', 'starwarsffg-disoriented',
  'immobilized', 'starwarsffg-immobilized', 'gfoe-immobilized',
  'invisible', 'gfoe-invisible',
  'blind', 'blinded', 'gfoe-blind'
]);

function moduleFlag(effect, key) {
  try {
    const value = effect?.getFlag?.(MODULE_ID, key);
    if (value !== undefined) return value;
  } catch (_) { }
  return effect?.flags?.[MODULE_ID]?.[key];
}

export function isPilotClearableEffect(effect, supportedStatusIds = PILOT_STATUS_IDS) {
  if (!effect) return false;
  if (/^purchased-/i.test(String(effect.name ?? ''))) return false;

  const statuses = Array.from(effect.statuses ?? []);
  const allowed = supportedStatusIds instanceof Set ? supportedStatusIds : new Set(supportedStatusIds);
  if (statuses.some(id => !allowed.has(id))) return false;

  if (PILOT_EFFECT_KINDS.has(moduleFlag(effect, 'pilotEffect')?.kind)) return true;
  if (NEXT_CHECK_KINDS.has(moduleFlag(effect, 'nextCheckStack')?.kind)) return true;
  return statuses.length > 0;
}

export function pilotClearableActorEffects(actor, additionalStatusIds = []) {
  const supported = new Set([...PILOT_STATUS_IDS, ...additionalStatusIds].filter(Boolean));
  return Array.from(actor?.effects?.contents ?? actor?.effects ?? [])
    .filter(effect => isPilotClearableEffect(effect, supported));
}
