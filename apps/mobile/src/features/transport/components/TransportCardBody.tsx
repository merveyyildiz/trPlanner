import { StyleSheet, View } from 'react-native';
import { Clock, Info } from 'lucide-react-native';

import { Text, useTheme, withOpacity } from '@/ui';

import {
  ReminderBellIcon,
  type ReminderBell,
} from '@/features/reminders/components/ReminderBellIcon';

import type { TransportRowModel } from '../transport-model';
import { modeIcon } from './mode-icons';

/**
 * The card content of a transport row: mode badge, route, meta line. Presentation only; the row
 * (TimelineRow) owns the press target, the time column and the copy button.
 */
export function TransportCardBody({
  model,
  reminderBell = null,
}: {
  model: TransportRowModel;
  reminderBell?: ReminderBell;
}) {
  const theme = useTheme();
  const Icon = modeIcon(model.mode);
  const tint = theme.color.kindTransport;
  return (
    <>
      <View style={styles.badgeLine}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: withOpacity(tint, 0.15),
              borderRadius: theme.radius.full,
              gap: theme.space.xs,
            },
          ]}
        >
          <Icon size={14} color={tint} />
          <Text variant="labelMedium">{model.modeLabel}</Text>
        </View>
        {reminderBell !== null ? <ReminderBellIcon bell={reminderBell} /> : null}
      </View>

      <Text variant="titleMedium" style={{ marginTop: theme.space.sm }}>
        {model.route}
      </Text>
      {model.secondary !== null ? (
        <Text variant="bodySmall" tone="textMuted" numberOfLines={2}>
          {model.secondary}
        </Text>
      ) : null}

      {model.carrierLine !== null || model.durationLabel !== null || model.seat !== null ? (
        <View style={[styles.meta, { marginTop: theme.space.sm, gap: theme.space.sm }]}>
          {model.carrierLine !== null ? (
            <Text variant="labelMedium" tone="textMuted">
              {model.carrierLine}
            </Text>
          ) : null}
          {model.durationLabel !== null ? (
            <View style={[styles.inline, { gap: theme.space.xs }]}>
              <Clock size={13} color={theme.color.teal} />
              <Text variant="labelMedium" tone="textMuted">
                {model.durationLabel}
              </Text>
            </View>
          ) : null}
          {model.seat !== null ? (
            <View
              style={{
                backgroundColor: withOpacity(tint, 0.15),
                borderRadius: theme.radius.sm,
                paddingHorizontal: theme.space.sm,
                paddingVertical: 2,
              }}
            >
              <Text variant="labelMedium">{model.seat}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {model.westboundNote !== null ? (
        <View style={[styles.inline, { marginTop: theme.space.sm, gap: theme.space.xs }]}>
          <Info size={13} color={theme.color.textMuted} />
          <Text variant="bodySmall" tone="textMuted" style={styles.flex}>
            {model.westboundNote}
          </Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  badgeLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
