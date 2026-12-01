export const REST_SECONDS = 8 * 60 * 60;
export function safeDamage(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}
export function longRestRecovery(stats) {
  return {
    wounds: Math.max(0, safeDamage(stats?.wounds?.value) - 1),
    strain: 0
  };
}
export function recoveredStrain(current, netSuccesses) {
  return Math.max(0, safeDamage(current) - safeDamage(netSuccesses));
}
export function medicineDifficulty(wounds, maxWounds, { selfTreatment = false, noTools = false } = {}) {
  const suffered = safeDamage(wounds), threshold = Math.max(1, safeDamage(maxWounds));
  const base = suffered > threshold ? 3 : suffered > threshold / 2 ? 2 : 1;
  return Math.min(5, base + (selfTreatment ? 2 : 0) + (noTools ? 1 : 0));
}
export function medicineRecovery(stats, successes, advantages) {
  return {
    wounds: Math.max(0, safeDamage(stats?.wounds?.value) - safeDamage(successes)),
    strain: Math.max(0, safeDamage(stats?.strain?.value) - safeDamage(advantages))
  };
}
export function restVoteOutcome(eligible, votes) {
  const ids = [...new Set(eligible ?? [])];
  if (!ids.length) return 'empty';
  if (ids.some(id => votes?.[id] === 'no')) return 'rejected';
  if (ids.every(id => votes?.[id] === 'yes')) return 'approved';
  return 'pending';
}
export function shouldApplyRest(restId, actorMarker) {
  return Boolean(restId) && String(restId) !== String(actorMarker ?? '');
}

export const CRITICAL_ATTEMPT_COOLDOWN = 7 * 24 * 60 * 60;
export function criticalHealingDifficulty(severity, { selfTreatment = false, noTools = false } = {}) {
  const n = Math.max(1, Math.min(5, Math.trunc(Number(severity) || 1)));
  return Math.min(5, n + (selfTreatment ? 2 : 0) + (noTools ? 1 : 0));
}
export function criticalTreatmentAllowed(worldTime, lastAttemptTime) {
  if (lastAttemptTime == null || !Number.isFinite(Number(lastAttemptTime))) return true;
  return (Number(worldTime) - Number(lastAttemptTime)) >= CRITICAL_ATTEMPT_COOLDOWN;
}
