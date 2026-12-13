import { useWindowDimensions, View } from 'react-native';
import { Bell, BellOff } from 'lucide-react-native';

import { useTheme } from '@/ui';

/** What a timeline row shows for its reminders: nothing, a bell, or a bell with a slash. */
export type ReminderBell = 'on' | 'off' | null;

export const BELL_A11Y: Record<Exclude<ReminderBell, null>, string> = {
  on: 'Hatırlatma kurulu.',
  off: 'Hatırlatma kurulu, bildirimler kapalı.',
};

/** Row label with the bell sentence appended; the icon itself is not a separate element. */
export function withBellLabel(label: string, bell: ReminderBell): string {
  if (bell === null) return label;
  const base = /[.!?]$/.test(label) ? label : `${label}.`;
  return `${base} ${BELL_A11Y[bell]}`;
}

const BASE = 14;
const MAX_SCALE = 1.5;

/** Spec S8: 14pt glyph in a 16pt box, `textMuted`, scaled with the font up to 1.5x. */
export function ReminderBellIcon({ bell }: { bell: Exclude<ReminderBell, null> }) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(Math.max(fontScale, 1), MAX_SCALE);
  const Icon = bell === 'off' ? BellOff : Bell;
  return (
    <View
      testID={bell === 'off' ? 'reminder-bell-off' : 'reminder-bell'}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 16 * scale,
        height: 16 * scale,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={BASE * scale} strokeWidth={1.5} color={theme.color.textMuted} />
    </View>
  );
}
