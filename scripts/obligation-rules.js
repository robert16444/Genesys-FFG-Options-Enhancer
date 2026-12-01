export function obligationRanges(entries) {
  let next = 1;
  return (Array.isArray(entries) ? entries : []).map(entry => {
    const magnitude = Math.max(0, Math.trunc(Number(entry?.magnitude) || 0));
    const start = next;
    const end = next + magnitude - 1;
    next += magnitude;
    return { ...entry, magnitude, start, end, reachable: magnitude > 0 && start <= 100 };
  });
}

export function obligationOutcome(entries, result) {
  const roll = Number(result);
  if (!Number.isInteger(roll) || roll < 1 || roll > 100) throw new RangeError('Obligation d100 roll must be 1–100');
  const ranges = obligationRanges(entries);
  const selected = ranges.find(e => e.magnitude > 0 && roll >= e.start && roll <= e.end) ?? null;
  const doubles = selected != null && (roll === 100 || (roll >= 11 && roll <= 99 && roll % 11 === 0));
  return {
    roll,
    ranges,
    total: ranges.reduce((sum, e) => sum + e.magnitude, 0),
    selected,
    doubles,
    triggered: selected !== null,
    ownerPenalty: selected ? (doubles ? 4 : 2) : 0,
    partyPenalty: selected ? (doubles ? 2 : 1) : 0
  };
}

export function obligationPenalties(outcome, partyIds) {
  const result = {};
  for (const id of new Set(partyIds ?? [])) {
    if (typeof id !== 'string' || !id) continue;
    const hasOwner = Boolean(outcome?.selected?.actorId && partyIds.includes(outcome.selected.actorId));
    result[id] = hasOwner
      ? (id === outcome.selected.actorId ? outcome.ownerPenalty : outcome.partyPenalty)
      : 0;
  }
  return result;
}
