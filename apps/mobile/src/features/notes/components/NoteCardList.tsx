import { useCallback, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { View } from 'react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { Dialog, useTheme, useToast } from '@/ui';

import { deleteNote, updateNote } from '../operations';
import { usePendingNoteIds } from '../pending';
import type { Note } from '../types';
import { NoteCard, type NoteCardAction } from './NoteCard';
import { NoteEditorModal } from './NoteEditorModal';

export type NoteListItem = {
  note: Note;
  /** Shown above the body on the overview (`Gün 3`, `Hotel Astoria`). */
  sourceLabel?: string;
  /** Context line of the editor for this note. */
  contextLabel: string;
};

export type NoteCardListProps = {
  items: readonly NoteListItem[];
  previewLines?: number;
};

/**
 * A stack of note cards with the shared behaviour: tap edits (in-screen editor modal), long-press
 * opens copy / pin, accessibility actions add delete, with the `Not silinsin mi?` confirmation.
 */
export function NoteCardList({ items, previewLines }: NoteCardListProps) {
  const theme = useTheme();
  const db = useDb();
  const toast = useToast();
  const pendingIds = usePendingNoteIds();
  const [editing, setEditing] = useState<NoteListItem | null>(null);
  const [menuFor, setMenuFor] = useState<Note | null>(null);
  const [deleteFor, setDeleteFor] = useState<Note | null>(null);

  const copy = useCallback(
    (note: Note) => {
      void Clipboard.setStringAsync(note.body);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ message: 'Not kopyalandı' });
    },
    [toast],
  );

  const togglePin = useCallback(
    async (note: Note) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      try {
        await updateNote(db, note.id, { pinned: !note.pinned });
      } catch {
        toast.show({ message: 'Kaydedilemedi. Tekrar dene.' });
      }
    },
    [db, toast],
  );

  const handleAction = useCallback(
    (action: Exclude<NoteCardAction, 'edit'>, note: Note) => {
      if (action === 'copy') copy(note);
      else if (action === 'pin') void togglePin(note);
      else setDeleteFor(note);
    },
    [copy, togglePin],
  );

  const confirmDelete = async (): Promise<void> => {
    const note = deleteFor;
    setDeleteFor(null);
    if (note === null) return;
    try {
      await deleteNote(db, note.id);
      toast.show({ message: 'Silindi' });
    } catch {
      toast.show({ message: 'Silinemedi. Tekrar dene.' });
    }
  };

  const byId = useCallback(
    (note: Note) => items.find((entry) => entry.note.id === note.id) ?? null,
    [items],
  );

  return (
    <View style={{ gap: theme.space.sm }}>
      {items.map((entry) => (
        <NoteCard
          key={entry.note.id}
          note={entry.note}
          sourceLabel={entry.sourceLabel}
          previewLines={previewLines}
          pending={entry.note.version === 0 || pendingIds.has(entry.note.id)}
          onOpen={(note) => setEditing(byId(note))}
          onLongPress={setMenuFor}
          onAction={handleAction}
        />
      ))}

      {editing !== null ? (
        <NoteEditorModal
          mode={{ kind: 'edit', noteId: editing.note.id }}
          contextLabel={editing.contextLabel}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <Dialog
        visible={menuFor !== null}
        title="Not"
        onRequestClose={() => setMenuFor(null)}
        actions={[
          {
            label: 'Kopyala',
            onPress: () => {
              if (menuFor !== null) copy(menuFor);
              setMenuFor(null);
            },
          },
          {
            label: menuFor?.pinned === true ? 'Sabitlemeyi kaldır' : 'Sabitle',
            onPress: () => {
              if (menuFor !== null) void togglePin(menuFor);
              setMenuFor(null);
            },
          },
          { label: 'Vazgeç', onPress: () => setMenuFor(null) },
        ]}
      />

      <Dialog
        visible={deleteFor !== null}
        title="Not silinsin mi?"
        message="Bu işlem geri alınamaz."
        onRequestClose={() => setDeleteFor(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete() },
          { label: 'Vazgeç', onPress: () => setDeleteFor(null) },
        ]}
      />
    </View>
  );
}
