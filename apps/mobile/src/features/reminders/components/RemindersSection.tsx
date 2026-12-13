import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { REMINDERS_PER_TARGET_MAX, type ReminderAnchor } from '@trplanner/shared';

import { useNow } from '@/features/overview/use-now';
import { Button, PressableScale, Skeleton, Text, useTheme } from '@/ui';

import { buildReminderRow, sortReminderRows } from '../format';
import { REMINDER_MESSAGES } from '../operations';
import { useReminderPlatform } from '../RemindersProvider';
import {
  defaultStayAnchor,
  resolveSubject,
  subjectAnchors,
  subjectNoun,
  subjectTarget,
  type ReminderSubject,
} from '../subject';
import { usePendingReminderIds, useReminders } from '../use-reminders';
import { PresetPanel } from './PresetPanel';
import { ReminderBanner } from './ReminderBanner';
import { ReminderEditorModal, type ReminderEditorMode } from './ReminderEditorModal';
import { ReminderRow } from './ReminderRow';
import { useReminderUi } from './ReminderUiProvider';

export type RemindersSectionProps = {
  subject: ReminderSubject;
  /** `Uçuş TK1035`, the stay or item title: the start of the editor's context line. */
  contextLabel: string;
  /**
   * `Saat ekle`: opens the record's form on its time field. For an item in Fikirler the screen
   * opens the day picker instead, because the form has no day or time there.
   */
  onAddTime: (anchor: ReminderAnchor) => void;
};

function unavailableCopy(subject: ReminderSubject, idea: boolean): string {
  if (idea) {
    return 'Fikirlerdeki öğelere hatırlatma kurulamaz. Bir güne ve saate yerleştirince ekleyebilirsin.';
  }
  if (subject.type === 'stay') return 'Hatırlatma için giriş ya da çıkış saati ekle.';
  if (subject.transportMode !== null) return 'Hatırlatma için kalkış saati ekle.';
  return 'Hatırlatma için önce bu öğeye saat ekle. Hatırlatmalar etkinlik saatinden önceye kurulur.';
}

/** Reminders of one item, transport leg or stay: list, inline presets, custom editor (spec S2). */
export function RemindersSection({ subject, contextLabel, onAddTime }: RemindersSectionProps) {
  const theme = useTheme();
  const now = useNow();
  const platform = useReminderPlatform();
  const ui = useReminderUi();
  const target = useMemo(() => subjectTarget(subject), [subject]);
  const { reminders, loading, error, refresh } = useReminders(target);
  const pendingIds = usePendingReminderIds();

  const [manualOpen, setManualOpen] = useState(false);
  const [anchorChoice, setAnchorChoice] = useState<ReminderAnchor | null>(null);
  const [editor, setEditor] = useState<ReminderEditorMode | null>(null);

  const nowMs = now.getTime();
  const isTransport = subject.type === 'item' && subject.transportMode !== null;
  const anchors = subjectAnchors(subject);
  const anyTimed = anchors.some((anchor) => resolveSubject(subject, anchor).ok);
  const idea = subject.type === 'item' && subject.item.day_id === null;
  const anchor = anchorChoice ?? defaultStayAnchor(subject, nowMs);

  const rows = useMemo(
    () =>
      sortReminderRows(
        reminders.map((reminder) =>
          buildReminderRow({
            reminder,
            resolved: resolveSubject(subject, reminder.anchor),
            isTransport,
            nowMs,
            deviceZone: platform.deviceTimeZone,
          }),
        ),
      ),
    [reminders, subject, isTransport, nowMs, platform.deviceTimeZone],
  );

  const atLimit = reminders.length >= REMINDERS_PER_TARGET_MAX;
  const empty = reminders.length === 0;
  // An empty timed event shows its presets at once; otherwise the user opens them (never at the limit).
  const panelOpen = anyTimed && !atLimit && (empty || manualOpen);
  const notificationsOn = platform.permission === 'granted';
  const showStatus = platform.permission !== 'unsupported';

  const pick = async (pickedAnchor: ReminderAnchor, offsetMinutes: number): Promise<void> => {
    const ok = await ui.addReminder({
      target,
      anchor: subject.type === 'stay' ? pickedAnchor : undefined,
      offsetMinutes,
      noun: subjectNoun(subject),
    });
    if (ok) setManualOpen(false);
  };

  const showAdd = anyTimed && !(empty && !atLimit);
  const addLabel = atLimit
    ? `Hatırlatma ekle, devre dışı. ${REMINDER_MESSAGES.limit.split('. ')[0]}.`
    : 'Hatırlatma ekle';

  return (
    <View style={{ gap: theme.space.sm }}>
      <View style={[styles.header, { gap: theme.space.sm }]}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {`Hatırlatmalar${reminders.length > 0 ? ` (${reminders.length})` : ''}`}
        </Text>
        {showAdd ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={addLabel}
            accessibilityState={{ expanded: panelOpen, disabled: atLimit }}
            disabled={atLimit}
            restOpacity={atLimit ? 0.6 : 1}
            onPress={() => setManualOpen((open) => !open)}
            style={[
              styles.add,
              {
                minHeight: theme.minTouchTarget,
                minWidth: theme.minTouchTarget,
                gap: theme.space.xs,
              },
            ]}
          >
            <Plus size={16} color={atLimit ? theme.color.textMuted : theme.color.accent} />
            <Text variant="labelLarge" tone={atLimit ? 'textMuted' : 'accent'}>
              Hatırlatma ekle
            </Text>
          </PressableScale>
        ) : null}
      </View>

      {loading ? (
        <View testID="reminders-loading">
          <Skeleton shape="text" lines={1} />
        </View>
      ) : error !== null ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="danger" accessibilityRole="alert">
            Hatırlatmalar yüklenemedi.
          </Text>
          <Button label="Tekrar dene" variant="secondary" onPress={refresh} />
        </View>
      ) : (
        <>
          <ReminderBanner
            engaged={!empty || panelOpen}
            anyRings={rows.some((row) => row.status === null)}
            composing={panelOpen}
          />

          {!anyTimed ? (
            <View style={{ gap: theme.space.sm }}>
              <Text variant="bodyMedium" tone="textMuted">
                {unavailableCopy(subject, idea)}
              </Text>
              <Button
                label={idea ? 'Güne ekle' : 'Saat ekle'}
                variant="secondary"
                accessibilityHint={idea ? 'Gün seçimini açar' : 'Öğe düzenleme ekranını açar'}
                onPress={() => onAddTime(anchors[0] ?? 'start')}
              />
            </View>
          ) : null}

          {anyTimed && empty ? (
            <Text variant="bodyMedium" tone="textMuted">
              Hatırlatma yok. Bir tanesini seç:
            </Text>
          ) : null}

          {panelOpen ? (
            <PresetPanel
              subject={subject}
              existing={reminders}
              nowMs={nowMs}
              deviceZone={platform.deviceTimeZone}
              anchor={anchor}
              onAnchorChange={setAnchorChoice}
              onPick={(pickedAnchor, offset) => void pick(pickedAnchor, offset)}
              onCustom={(pickedAnchor) => setEditor({ kind: 'create', anchor: pickedAnchor })}
              onAddTime={onAddTime}
            />
          ) : null}

          {rows.length > 0 ? (
            <View>
              {rows.map((row) => (
                <ReminderRow
                  key={row.id}
                  model={row}
                  notificationsOn={notificationsOn}
                  showStatus={showStatus}
                  pending={
                    pendingIds.has(row.id) ||
                    (reminders.find((reminder) => reminder.id === row.id)?.version ?? 1) === 0
                  }
                  onPress={(id) => setEditor({ kind: 'edit', reminderId: id })}
                  onDelete={(id) => ui.requestDelete(id)}
                />
              ))}
            </View>
          ) : null}

          {atLimit ? (
            <Text variant="bodySmall" tone="textMuted">
              {REMINDER_MESSAGES.limit}
            </Text>
          ) : null}
        </>
      )}

      {editor !== null ? (
        <ReminderEditorModal
          mode={editor}
          subject={subject}
          contextLabel={contextLabel}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
