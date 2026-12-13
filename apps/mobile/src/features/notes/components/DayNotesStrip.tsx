import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronRight, StickyNote } from 'lucide-react-native';

import { PressableScale, Sheet, Text, useTheme, withOpacity } from '@/ui';

import { useNotes } from '../use-notes';
import { NotesSection } from './NotesSection';

export type DayNotesStripProps = {
  dayId: string;
  /** `Gün 3 · 14 May`: the editor's context line and the sheet title. */
  contextLabel: string;
};

function firstLine(body: string): string {
  return (
    body
      .split('\n')
      .find((line) => line.trim() !== '')
      ?.trim() ?? ''
  );
}

/**
 * Day-level notes (unpositioned context such as "museums closed on Mondays"), kept visually apart
 * from the timeline's `Not` rows, which are positioned entries in the plan. Always one row: with
 * notes it previews the newest, without it invites the first one.
 */
export function DayNotesStrip({ dayId, contextLabel }: DayNotesStripProps) {
  const theme = useTheme();
  const { notes, loading, error } = useNotes({ kind: 'day', dayId });
  const [open, setOpen] = useState(false);
  const newest = notes[0];
  const extra = notes.length - 1;

  const label =
    newest === undefined
      ? 'Gün notu ekle'
      : `Gün notu: ${firstLine(newest.body)}${extra > 0 ? `, ${extra} not daha` : ''}`;

  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={error !== null ? 'Gün notları yüklenemedi' : label}
        accessibilityHint="Gün notlarını açar"
        onPress={() => setOpen(true)}
        style={[
          styles.strip,
          {
            minHeight: 48,
            borderRadius: theme.radius.lg,
            paddingHorizontal: theme.space.md,
            gap: theme.space.sm,
            marginVertical: theme.space.xs,
            backgroundColor: withOpacity(theme.color.kindNote, 0.1),
          },
        ]}
      >
        <StickyNote size={18} color={theme.color.kindNote} />
        <View style={styles.flex}>
          <Text
            variant="labelLarge"
            tone={newest === undefined ? 'textMuted' : 'text'}
            numberOfLines={1}
          >
            {loading
              ? 'Gün notları'
              : error !== null
                ? 'Notlar yüklenemedi'
                : newest === undefined
                  ? 'Gün notu ekle'
                  : firstLine(newest.body)}
          </Text>
        </View>
        {extra > 0 ? (
          <Text variant="labelMedium" tone="textMuted">
            +{extra} not
          </Text>
        ) : null}
        <ChevronRight size={16} color={theme.color.textMuted} />
      </PressableScale>

      <Sheet visible={open} onDismiss={() => setOpen(false)} title={contextLabel}>
        <NotesSection
          target={{ kind: 'day', dayId }}
          contextLabel={contextLabel}
          title="Gün notları"
        />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
