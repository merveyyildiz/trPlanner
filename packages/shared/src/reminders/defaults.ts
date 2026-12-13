// ADR 0022 Part 1: a SUGGESTED preset the user confirms with one tap. Nothing is ever created
// automatically; this only picks which preset the editor marks "Önerilen".

export type SuggestionTarget =
  | { type: 'item'; kind: string; transportMode: string | null }
  | { type: 'stay'; anchor: 'check_in' | 'check_out' };

export const SUGGESTED_OFFSET_FLIGHT = 180;
export const SUGGESTED_OFFSET_TRANSPORT = 60;
export const SUGGESTED_OFFSET_CHECK_IN = 180;
export const SUGGESTED_OFFSET_CHECK_OUT = 60;
export const SUGGESTED_OFFSET_OTHER = 30;

/** Suggested offset in minutes: flight 3 h, other transport 1 h, check-in 3 h, check-out 1 h, rest 30 min. */
export function suggestedReminderOffset(target: SuggestionTarget): number {
  if (target.type === 'stay') {
    return target.anchor === 'check_in' ? SUGGESTED_OFFSET_CHECK_IN : SUGGESTED_OFFSET_CHECK_OUT;
  }
  if (target.kind === 'transport') {
    return target.transportMode === 'flight' ? SUGGESTED_OFFSET_FLIGHT : SUGGESTED_OFFSET_TRANSPORT;
  }
  return SUGGESTED_OFFSET_OTHER;
}
