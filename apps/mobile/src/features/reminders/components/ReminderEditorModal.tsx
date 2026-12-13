import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { TriangleAlert } from 'lucide-react-native';
import type { ReminderAnchor } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { useNow } from '@/features/overview/use-now';
import { PressableScale, Text, TextField, useTheme, useToast } from '@/ui';

import {
  CHIP_OFFSETS,
  UNITS,
  chipLabel,
  initialEditorState,
  offsetOf,
  type EditorState,
  type OffsetUnit,
} from '../editor-model';
import { eventContextLine, fireTimeInfo } from '../format';
import { REMINDER_MESSAGES, ValidationError, updateReminder } from '../operations';
import { useReminderPlatform } from '../RemindersProvider';
import {
  resolveSubject,
  subjectNoun,
  subjectTarget,
  suggestedOffsetFor,
  type ReminderSubject,
} from '../subject';
import type { Reminder } from '../types';
import { useReminder, useReminders } from '../use-reminders';
import { ReminderBanner } from './ReminderBanner';
import { useReminderUi } from './ReminderUiProvider';
import { SegmentedControl } from './SegmentedControl';

export type ReminderEditorMode =
  { kind: 'create'; anchor: ReminderAnchor } | { kind: 'edit'; reminderId: string };

export type ReminderEditorModalProps = {
  mode: ReminderEditorMode;
  subject: ReminderSubject;
  /** `Uçuş TK1035`, `Hotel Astoria`, the item title: the start of the context line. */
  contextLabel: string;
  onClose: () => void;
};

/**
 * Custom offset editor (spec S3), offset only: chips + `Özel süre`, a live preview of when it
 * fires, a past-time warning and duplicate blocking. Target and anchor are fixed once created.
 */
export function ReminderEditorModal({
  mode,
  subject,
  contextLabel,
  onClose,
}: ReminderEditorModalProps) {
  if (mode.kind === 'create') {
    return (
      <EditorForm
        subject={subject}
        contextLabel={contextLabel}
        reminder={null}
        initialAnchor={mode.anchor}
        onClose={onClose}
      />
    );
  }
  return (
    <EditLoader
      reminderId={mode.reminderId}
      subject={subject}
      contextLabel={contextLabel}
      onClose={onClose}
    />
  );
}

function EditLoader({
  reminderId,
  subject,
  contextLabel,
  onClose,
}: {
  reminderId: string;
  subject: ReminderSubject;
  contextLabel: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const { reminder, loading } = useReminder(reminderId);
  // The form takes its initial offset once; later live updates must not overwrite what is typed.
  const [first, setFirst] = useState<Reminder | null>(null);
  const closedByUser = useRef(false);

  useEffect(() => {
    if (reminder !== null) setFirst((previous) => previous ?? reminder);
  }, [reminder]);

  useEffect(() => {
    if (loading || reminder !== null || first === null || closedByUser.current) return;
    toast.show({ message: 'Bu hatırlatma başka bir cihazda silindi.' });
    onClose();
  }, [loading, reminder, first, toast, onClose]);

  if (first === null) return null;
  return (
    <EditorForm
      subject={subject}
      contextLabel={contextLabel}
      reminder={first}
      initialAnchor={first.anchor}
      onClose={() => {
        closedByUser.current = true;
        onClose();
      }}
      onWillDelete={() => {
        closedByUser.current = true;
      }}
    />
  );
}

function EditorForm({
  subject,
  contextLabel,
  reminder,
  initialAnchor,
  onClose,
  onWillDelete,
}: {
  subject: ReminderSubject;
  contextLabel: string;
  reminder: Reminder | null;
  initialAnchor: ReminderAnchor;
  onClose: () => void;
  onWillDelete?: () => void;
}) {
  const theme = useTheme();
  const db = useDb();
  const now = useNow();
  const { fontScale } = useWindowDimensions();
  const ui = useReminderUi();
  const platform = useReminderPlatform();
  const target = useMemo(() => subjectTarget(subject), [subject]);
  const { reminders } = useReminders(target);

  const [anchor, setAnchor] = useState<ReminderAnchor>(initialAnchor);
  const initial = useMemo(
    () => initialEditorState(reminder?.offset_minutes ?? null),
    [reminder?.offset_minutes],
  );
  const [state, setState] = useState<EditorState>(initial);
  const [shown, setShown] = useState(false);
  // Focus the number field when the user chose custom (or arrived from `Özel hatırlatma…`).
  const [focusAmount] = useState(reminder === null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const editing = reminder !== null;
  const resolved = resolveSubject(subject, anchor);
  const parsed = offsetOf(state);
  const offset = parsed.ok ? parsed.minutes : null;
  const duplicate =
    offset !== null &&
    reminders.some(
      (other) =>
        other.id !== reminder?.id && other.anchor === anchor && other.offset_minutes === offset,
    );
  const changed = editing ? offset !== reminder.offset_minutes : offset !== null;
  const dirty = editing
    ? offset !== reminder.offset_minutes
    : state.amount !== '' || state.choice.kind === 'chip';
  const canSave = offset !== null && !duplicate && resolved.ok && changed && !saving;
  const suggested = suggestedOffsetFor(subject, anchor);
  const stack = fontScale > 1.3;

  const preview =
    resolved.ok && offset !== null
      ? fireTimeInfo(resolved.event, offset, platform.deviceTimeZone)
      : null;
  const past = preview !== null && preview.fireMs <= now.getTime();
  const showRange = shown && state.choice.kind === 'custom' && offset === null;

  const context = resolved.ok
    ? eventContextLine(
        contextLabel,
        anchor,
        resolved.event,
        fireTimeInfo(resolved.event, 0, platform.deviceTimeZone).zoneDiffers,
        subject.type === 'item' && subject.transportMode !== null,
      )
    : contextLabel;

  const save = async (): Promise<void> => {
    if (offset === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (reminder === null) {
        const ok = await ui.addReminder({
          target,
          anchor: subject.type === 'stay' ? anchor : undefined,
          offsetMinutes: offset,
          noun: subjectNoun(subject),
        });
        if (ok) onClose();
        else setSaving(false);
        return;
      }
      await updateReminder(db, reminder.id, { offsetMinutes: offset });
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof ValidationError ? error.message : 'Hatırlatma kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  };

  const setUnit = (unit: OffsetUnit): void => {
    setState((previous) => ({ ...previous, unit }));
    setShown(true);
  };

  return (
    <FormModalShell
      title={editing ? 'Hatırlatmayı düzenle' : 'Yeni hatırlatma'}
      canSave={canSave}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      <Text variant="bodySmall" tone="textMuted">
        {context}
      </Text>

      <ReminderBanner onlyExact engaged composing anyRings={false} />

      {subject.type === 'stay' ? (
        editing ? (
          <Text variant="bodyMedium">
            {anchor === 'check_in' ? 'Giriş saatine göre' : 'Çıkış saatine göre'}
          </Text>
        ) : (
          <View style={{ gap: theme.space.xs }}>
            <Text variant="labelLarge" tone="textMuted">
              Neye göre
            </Text>
            <SegmentedControl
              label="Neye göre"
              value={anchor}
              onChange={setAnchor}
              options={(['check_in', 'check_out'] as const).map((value) => {
                const event = resolveSubject(subject, value);
                const word = value === 'check_in' ? 'Giriş' : 'Çıkış';
                return {
                  value,
                  label: word,
                  caption: event.ok ? event.event.local.slice(11, 16) : 'saat yok',
                  disabled: !event.ok,
                  accessibilityLabel: event.ok ? word : `${word}, saat yok, devre dışı`,
                };
              })}
            />
          </View>
        )
      ) : null}

      <View style={{ gap: theme.space.sm }}>
        <Text variant="labelLarge" tone="textMuted">
          Ne kadar önce
        </Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Ne kadar önce"
          style={[styles.wrap, { gap: theme.space.sm }]}
        >
          {CHIP_OFFSETS.map((minutes) => (
            <OptionChip
              key={minutes}
              label={chipLabel(minutes)}
              caption={minutes === suggested ? 'Önerilen' : null}
              selected={state.choice.kind === 'chip' && state.choice.minutes === minutes}
              onPress={() =>
                setState((previous) => ({ ...previous, choice: { kind: 'chip', minutes } }))
              }
            />
          ))}
          <OptionChip
            label="Özel süre"
            caption={null}
            selected={state.choice.kind === 'custom'}
            onPress={() => setState((previous) => ({ ...previous, choice: { kind: 'custom' } }))}
          />
        </View>
      </View>

      {state.choice.kind === 'custom' ? (
        <View style={[stack ? styles.column : styles.row, { gap: theme.space.md }]}>
          <View style={styles.amount}>
            <TextField
              label="Süre"
              value={state.amount}
              onChangeText={(text) =>
                setState((previous) => ({ ...previous, amount: text.replace(/\D/g, '') }))
              }
              onBlur={() => setShown(true)}
              keyboardType="number-pad"
              maxLength={5}
              autoFocus={focusAmount}
              returnKeyType="done"
            />
          </View>
          <View style={styles.unit}>
            <SegmentedControl
              label="Birim"
              value={state.unit}
              onChange={setUnit}
              options={UNITS.map((unit) => ({ value: unit, label: unit }))}
            />
          </View>
        </View>
      ) : null}

      {showRange ? (
        <Text
          variant="bodySmall"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {REMINDER_MESSAGES.range}
        </Text>
      ) : null}

      {duplicate ? (
        <Text
          variant="bodySmall"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {REMINDER_MESSAGES.duplicate}
        </Text>
      ) : null}

      <View accessibilityLiveRegion="polite" style={{ gap: theme.space.xs }}>
        {!resolved.ok ? (
          <Text variant="bodyMedium" tone="textMuted">
            Saat yok, bildirim gönderilmeyecek
          </Text>
        ) : preview !== null ? (
          <>
            <Text variant="bodyMedium" style={styles.tabular}>
              {`Bildirim: ${preview.line}`}
            </Text>
            {preview.deviceLine !== null ? (
              <Text variant="bodySmall" tone="textMuted">
                {preview.deviceLine}
              </Text>
            ) : null}
            {past ? (
              <View style={[styles.row, { gap: theme.space.sm }]}>
                <TriangleAlert size={16} color={theme.color.warning} />
                <Text variant="bodyMedium" style={styles.flex}>
                  Bu zaman geçti. Hatırlatma kaydedilir ama bildirim gönderilmez.
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </View>

      {reminder !== null ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Sil"
          onPress={() => ui.requestDelete(reminder.id, { onWillDelete, onDeleted: onClose })}
          style={[styles.delete, { minHeight: theme.minTouchTarget }]}
        >
          <Text variant="labelLarge" tone="danger">
            Sil
          </Text>
        </PressableScale>
      ) : null}
    </FormModalShell>
  );
}

function OptionChip({
  label,
  caption,
  selected,
  onPress,
}: {
  label: string;
  caption: string | null;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={caption === null ? label : `${label}, ${caption.toLocaleLowerCase('tr')}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          minHeight: theme.minTouchTarget,
          paddingHorizontal: theme.space.md,
          borderRadius: theme.radius.md,
          borderColor: selected ? theme.color.accent : theme.color.border,
          backgroundColor: selected ? theme.color.surfaceRaised : theme.color.surface,
        },
      ]}
    >
      <Text variant="labelLarge">{label}</Text>
      {caption !== null ? (
        <Text variant="labelSmall" tone="textMuted">
          {caption}
        </Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center' },
  column: { flexDirection: 'column' },
  amount: { flex: 1 },
  unit: { flex: 1, justifyContent: 'flex-end' },
  flex: { flex: 1 },
  chip: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  tabular: { fontVariant: ['tabular-nums'] },
  delete: { alignItems: 'center', justifyContent: 'center' },
});
