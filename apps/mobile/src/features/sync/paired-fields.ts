// Fields the server validates as a unit (an update patch must carry both halves). The conflict
// code keeps them together so a merge or a resolution never produces a half-pair that the server
// would reject permanently.
const PAIRED_FIELDS: Record<string, readonly (readonly string[])[]> = {
  itinerary_items: [
    ['start_local', 'start_tz'],
    ['end_local', 'end_tz'],
    ['cost_minor', 'cost_currency'],
  ],
  stays: [['cost_minor', 'cost_currency']],
  // Money is one value; a link is one value (unlink sends both as null). Budgets have no pair.
  expenses: [
    ['amount_minor', 'currency'],
    ['item_id', 'stay_id'],
  ],
};

export function pairedFieldGroups(entity: string): readonly (readonly string[])[] {
  return PAIRED_FIELDS[entity] ?? [];
}

/** `fields` plus every other member (present in `candidates`) of any pair they touch. */
export function withPairedFields(
  entity: string,
  fields: readonly string[],
  candidates: readonly string[],
): string[] {
  const result = new Set(fields);
  for (const group of pairedFieldGroups(entity)) {
    if (group.some((field) => result.has(field))) {
      for (const field of group) {
        if (candidates.includes(field)) {
          result.add(field);
        }
      }
    }
  }
  return [...result];
}
