import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import type { ReminderAnchor } from '@trplanner/shared';

import { Button, PressableScale, Text, useTheme } from '@/ui';

import { dateTimeLabel, fireTimeInfo, spokenDateTime } from '../format';
import { formatReminderOffset } from '../offset-format';
import {
  presetOrder,
  resolveSubject,
  subjectAnchors,
  suggestedOffsetFor,
  type ReminderSubject,
} from '../subject';
import type { Reminder } from '../types';
import { SegmentedControl } from './SegmentedControl';

export type PresetPanelProps = {
  subject: ReminderSubject;
  existing: readonly Reminder[];
  nowMs: number;
  deviceZone: string;
  anchor: ReminderAnchor;
  onAnchorChange: (anchor: ReminderAnchor) => void;
  onPick: (anchor: ReminderAnchor, offsetMinutes: number) => void;
  onCustom: (anchor: ReminderAnchor) => void;
  onAddTime: (anchor: ReminderAnchor) => void;
};

const ANCHOR_LABEL: Record<ReminderAnchor, string> = {
  start: '',
  check_in: 'Giriş',
  check_out: 'Çıkış',
};

/** The `Önerilen` tag: an outlined pill, so it never depends on colour alone. */
function SuggestedTag() {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.tag,
        {
          borderColor: theme.color.border,
          borderRadius: theme.radius.full,
          paddingHorizontal: theme.space.sm,
          paddingVertical: theme.space.xs,
        },
      ]}
    >
      <Text variant="labelSmall">Önerilen</Text>
    </View>
  );
}

/** Inline presets of the section (spec S2.4): 1 gün, 3 saat, 1 saat, 30 dk and `Özel hatırlatma…`. */
export function PresetPanel({
  subject,
  existing,
  nowMs,
  deviceZone,
  anchor,
  onAnchorChange,
  onPick,
  onCustom,
  onAddTime,
}: PresetPanelProps) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.3;
  const resolved = resolveSubject(subject, anchor);
  const suggested = suggestedOffsetFor(subject, anchor);

  return (
    <View style={{ gap: theme.space.sm }}>
      {subject.type === 'stay' ? (
        <SegmentedControl
          label="Neye göre"
          value={anchor}
          options={subjectAnchors(subject).map((value) => ({
            value,
            label: ANCHOR_LABEL[value],
          }))}
          onChange={onAnchorChange}
        />
      ) : null}

      {!resolved.ok ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="textMuted">
            {`${ANCHOR_LABEL[anchor]} saati yok. Hatırlatma için saat ekle.`}
          </Text>
          <Button
            label="Saat ekle"
            variant="secondary"
            accessibilityHint="Öğe düzenleme ekranını açar"
            onPress={() => onAddTime(anchor)}
          />
        </View>
      ) : (
        <View>
          {presetOrder(suggested).map((offset) => {
            const info = fireTimeInfo(resolved.event, offset, deviceZone);
            const attached = existing.some(
              (reminder) => reminder.anchor === anchor && reminder.offset_minutes === offset,
            );
            const past = info.fireMs <= nowMs;
            const disabled = attached || past;
            const rule = formatReminderOffset(offset);
            const isSuggested = offset === suggested;
            const note = attached ? 'Ekli' : past ? 'Bu zaman geçti' : null;
            const spoken = [
              rule,
              isSuggested ? 'önerilen' : null,
              note ?? spokenDateTime(info.local),
            ]
              .filter((part): part is string => part !== null)
              .join(', ');
            return (
              <PressableScale
                key={offset}
                accessibilityRole="button"
                accessibilityLabel={`${spoken}.`}
                accessibilityHint={disabled ? undefined : 'Hatırlatma ekler'}
                accessibilityState={{ disabled }}
                disabled={disabled}
                restOpacity={disabled ? 0.6 : 1}
                onPress={() => onPick(anchor, offset)}
                style={[
                  styles.preset,
                  ...(stack ? [styles.presetStacked] : []),
                  {
                    minHeight: 56,
                    gap: theme.space.sm,
                    borderTopColor: theme.color.border,
                  },
                ]}
              >
                <View style={[styles.label, { gap: theme.space.sm }]}>
                  <Text variant="labelLarge">{rule}</Text>
                  {isSuggested ? <SuggestedTag /> : null}
                </View>
                {note !== null ? (
                  <View style={styles.inline}>
                    {attached ? <Check size={16} color={theme.color.textMuted} /> : null}
                    <Text variant="bodyMedium" tone="textMuted">
                      {note}
                    </Text>
                  </View>
                ) : (
                  <Text variant="bodyMedium" style={styles.tabular}>
                    {dateTimeLabel(info.local)}
                  </Text>
                )}
              </PressableScale>
            );
          })}
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Özel hatırlatma"
            accessibilityHint="Süreyi kendin seçersin"
            onPress={() => onCustom(anchor)}
            style={[
              styles.preset,
              { minHeight: 56, borderTopColor: theme.color.border, gap: theme.space.sm },
            ]}
          >
            <Text variant="labelLarge" style={styles.grow}>
              Özel hatırlatma…
            </Text>
            <ChevronRight size={18} color={theme.color.textMuted} />
          </PressableScale>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  preset: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  presetStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', flexShrink: 1 },
  tag: { borderWidth: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
  grow: { flex: 1 },
});
