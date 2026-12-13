import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Plus } from 'lucide-react-native';

import { Button, PressableScale, Skeleton, Text, useTheme } from '@/ui';

import type { NoteTarget } from '../types';
import { useNotes } from '../use-notes';
import { NoteCardList } from './NoteCardList';
import { NoteEditorModal } from './NoteEditorModal';

export type NotesSectionProps = {
  target: NoteTarget;
  /** Context line of the editor: `Gün 3 · 14 May`, the transport route, the stay name, `Seyahat`. */
  contextLabel: string;
  /** Header text; `Notlar` by default (`Seyahat notları` on the overview). */
  title?: string;
};

/** Notes of one target with add / edit / pin / copy / delete (UX spec S8). */
export function NotesSection({ target, contextLabel, title = 'Notlar' }: NotesSectionProps) {
  const theme = useTheme();
  const { notes, loading, error, refresh } = useNotes(target);
  const [creating, setCreating] = useState(false);
  const items = useMemo(() => notes.map((note) => ({ note, contextLabel })), [notes, contextLabel]);

  return (
    <View style={{ gap: theme.space.sm }}>
      <View style={[styles.header, { gap: theme.space.sm }]}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {title}
          {notes.length > 0 ? ` (${notes.length})` : ''}
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Not ekle"
          onPress={() => setCreating(true)}
          style={[
            styles.add,
            {
              minHeight: theme.minTouchTarget,
              minWidth: theme.minTouchTarget,
              gap: theme.space.xs,
            },
          ]}
        >
          <Plus size={16} color={theme.color.accent} />
          <Text variant="labelLarge" tone="accent">
            Not ekle
          </Text>
        </PressableScale>
      </View>

      {loading ? (
        <View testID="notes-loading">
          <Skeleton shape="text" lines={2} />
        </View>
      ) : error !== null ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="danger" accessibilityRole="alert">
            Notlar yüklenemedi.
          </Text>
          <Button label="Tekrar dene" variant="secondary" onPress={refresh} />
        </View>
      ) : notes.length === 0 ? (
        <Text variant="bodyMedium" tone="textMuted">
          Henüz not yok.
        </Text>
      ) : (
        <NoteCardList items={items} />
      )}

      {creating ? (
        <NoteEditorModal
          mode={{ kind: 'create', target }}
          contextLabel={contextLabel}
          onClose={() => setCreating(false)}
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
