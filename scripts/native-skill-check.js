import { applyNextCheckDifficultyUpgradeToPool } from './next-check-effects.js';
const ID = 'genesys-ffg-options-enhancer';
export function nativeSkillPool({ actor, skillKey, difficulty = 0 }) {
  if (!actor || !skillKey) throw new Error('Choose an actor and a skill.');
  if (!globalThis.DicePoolFFG) throw new Error('StarWarsFFG DicePoolFFG is unavailable.');
  const skills = actor.system?.skills ?? {}, skill = skills[skillKey];
  if (!skill) throw new Error(`Skill ${skillKey} not found on ${actor.name}.`);
  const rank = Math.max(0, Number(skill.rank) || 0);
  const characteristic = Math.max(0, Number(actor.system?.characteristics?.[skill.characteristic]?.value) || 0);
  const pool = new globalThis.DicePoolFFG({
    ability: Math.max(rank, characteristic),
    difficulty: Math.max(0, Math.min(5, Math.trunc(Number(difficulty) || 0))),
    boost: Number(skill.boost) || 0, setback: Number(skill.setback) || 0,
    force: Number(skill.force) || 0, success: Number(skill.success) || 0,
    failure: Number(skill.failure) || 0, advantage: Number(skill.advantage) || 0,
    threat: Number(skill.threat) || 0, triumph: Number(skill.triumph) || 0,
    despair: Number(skill.despair) || 0, upgrades: Number(skill.upgrades) || 0,
    challenge: 0, dark: Number(skill.dark) || 0, light: Number(skill.light) || 0
  });
  pool.upgrade?.(Math.min(rank, characteristic) + (pool.upgrades ?? 0));
  try { applyNextCheckDifficultyUpgradeToPool(actor, pool); }
  catch (error) { console.warn(`${ID} | next check upgrades unavailable`, error); }
  return pool;
}

export function nativeSkillSummary(actor, skillKey) {
  const skill = actor?.system?.skills?.[skillKey];
  if (!skill) return null;
  const rank = Math.max(0, Math.trunc(Number(skill.rank) || 0));
  const characteristic = skill.characteristic ?? '';
  const score = Math.max(0, Math.trunc(Number(actor?.system?.characteristics?.[characteristic]?.value) || 0));
  return { rank, characteristic, score, ability: Math.max(rank, score) - Math.min(rank, score), proficiency: Math.min(rank, score) };
}

export async function openNativeSkillCheck({ actor, skillKey, difficulty = 0, item = null, label = '' }) {
  const pool = nativeSkillPool({ actor, skillKey, difficulty });
  const skills = actor.system?.skills ?? {};
  const skill = skills[skillKey];
  let rollData;
  try { rollData = await actor.sheet?.getData?.(); } catch (_) {}
  rollData ??= { actor, data: { skills, characteristics: actor.system?.characteristics ?? {} } };
  rollData.document ??= actor;
  rollData.actor ??= { _id: actor.id };
  const { default: RollBuilderFFG } = await import('/systems/starwarsffg/modules/dice/roll-builder.js');
  const builder = new RollBuilderFFG(rollData, pool, label || skill.label || skillKey, skillKey, item ?? {}, '', null);
  builder.render(true);
  return builder;
}
