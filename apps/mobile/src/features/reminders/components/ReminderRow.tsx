import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Bell, BellOff, ChevronRight } from 'lucide-react-native';

import { PressableScale, Text, useTheme } from '@/ui';

import { STATUS_LABEL, type ReminderRowModel } from '../format';

export type ReminderRowProps = {
  model: ReminderRowModel;
  /** Notifications are allowed on this device (permission granted). */
  notificationsOn: boolean;
  /** The outbox still holds an unsent change for this reminder. */
  pending: boolean;
  /** Web shows its reason once in the banner, so the rows carry no status line there. */
  showStatus: boolean;
  onPress: (id: string) => void;
  onDelete: (id: string) => void;
};

const ACTIONS = [
  { name: 'edit', label: 'Düzenle' },
  { name: 'delete', label: 'Sil' },
] as const;

/** One reminder: rule, fire time in the event zone, optional device-zone line and status. */
export function ReminderRow({
  model,
  notificationsOn,
  pending,
  showStatus,
  onPress,
  onDelete,
}: ReminderRowProps) {
  const theme = useTheme();
  const rings = model.status === null && notificationsOn;
  const Icon = rings ? Bell : BellOff;
  const statusText = model.status === null ? null : STATUS_LABEL[model.status];

  const onAction = (event: AccessibilityActionEvent): void => {
    if (event.nativeEvent.actionName === 'delete') onDelete(model.id);
    else onPress(model.id);
  };

  return (
    <PressableScale
      accessible
      accessibilityRole="button"
      accessibilityLabel={pending ? `${model.spoken} Henüz eşitlenmedi.` : model.spoken}
      accessibilityHint="Hatırlatmayı düzenler"
      accessibilityActions={ACTIONS.map((action) => ({ ...action }))}
      onAccessibilityAction={onAction}
      onPress={() => onPress(model.id)}
      style={[
        styles.row,
        {
          minHeight: 56,
          gap: theme.space.md,
          paddingVertical: theme.space.sm,
          borderTopColor: theme.color.border,
        },
      ]}
    >
      <Icon size={20} color={theme.color.textMuted} />
      <View style={styles.body}>
        <Text variant="labelLarge">{model.rule}</Text>
        {model.fireLine !== null ? (
          <Text variant="bodyMedium" style={styles.tabular}>
            {model.fireLine}
            {model.countdown !== null ? (
              <Text variant="bodyMedium" tone="textMuted">
                {` · ${model.countdown}`}
              </Text>
            ) : null}
          </Text>
        ) : null}
        {statusText !== null && showStatus ? (
          <Text variant="bodySmall" tone="textMuted">
            {statusText}
          </Text>
        ) : model.deviceLine !== null ? (
          <Text variant="bodySmall" tone="textMuted">
            {model.deviceLine}
          </Text>
        ) : null}
        {pending ? (
          <Text variant="bodySmall" tone="textMuted">
            Henüz eşitlenmedi
          </Text>
        ) : null}
      </View>
      <ChevronRight size={18} color={theme.color.textMuted} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
});
