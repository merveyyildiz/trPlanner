import type { ExactAlarmState, PermissionState } from './notifications/notifications-adapter.types';

export type ReminderBannerKind = 'web' | 'denied' | 'undetermined' | 'exact';

export interface BannerInputs {
  permission: PermissionState;
  exactAlarm: ExactAlarmState;
  prePromptSeen: boolean;
  exactHintDismissed: boolean;
  /** The section lists at least one reminder, or its preset panel / the editor is open. */
  engaged: boolean;
  /** At least one listed reminder will ring (the exact-alarm hint is about their delay). */
  anyRings: boolean;
  /** The preset panel or the editor is open. */
  composing: boolean;
}

/**
 * One banner at a time, in the spec's order: web, permission denied, permission undetermined after
 * "Şimdi değil", Android exact alarms off. Nothing shows before the user has engaged with reminders.
 */
export function pickReminderBanner(input: BannerInputs): ReminderBannerKind | null {
  if (!input.engaged) return null;
  if (input.permission === 'unsupported') return 'web';
  if (input.permission === 'denied') return 'denied';
  if (input.permission === 'undetermined') return input.prePromptSeen ? 'undetermined' : null;
  if (
    input.permission === 'granted' &&
    input.exactAlarm === 'denied' &&
    !input.exactHintDismissed &&
    (input.anyRings || input.composing)
  ) {
    return 'exact';
  }
  return null;
}
