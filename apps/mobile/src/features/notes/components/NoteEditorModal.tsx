import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Switch, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { NOTE_BODY_MAX } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { Dialog, PressableScale, Text, useTheme, useToast } from '@/ui';

import { formatEdited, noteCounter } from '../note-format';
import { createNote, deleteNote, updateNote, ValidationError } from '../operations';
import { usePendingNoteIds } from '../pending';
import { getLiveNote } from '../repository';
import type { Note, NoteTarget } from '../types';
import { useNote } from '../use-notes';

export type NoteEditorMode =
  { kind: 'create'; target: NoteTarget; pinned?: boolean } | { kind: 'edit'; noteId: string };

export type NoteEditorModalProps = {
  mode: NoteEditorMode;
  /** `Gün 3 · 14 May` / `Uçuş TK1035` / `Hotel Astoria` / `Seyahat`. */
  contextLabel: string;
  onClose: () => void;
};

/**
 * In-screen modal (same chrome as the item/stay forms, not a route): the editor is opened from
 * sheets and from several screens, and a route would have to carry the target through the URL.
 * Closes itself with a toast when the note (or what it is attached to) disappears on another device.
 */
export function NoteEditorModal({ mode, contextLabel, onClose }: NoteEditorModalProps) {
  if (mode.kind === 'create') {
    return (
      <NoteEditorForm
        note={null}
        target={mode.target}
        initialPinned={mode.pinned ?? false}
        contextLabel={contextLabel}
        onClose={onClose}
      />
    );
  }
  return <EditLoader noteId={mode.noteId} contextLabel={contextLabel} onClose={onClose} />;
}

function EditLoader({
  noteId,
  contextLabel,
  onClose,
}: {
  noteId: string;
  contextLabel: string;
  onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const { note, loading } = useNote(noteId);
  // The form takes its initial text once; later live updates must not overwrite what is typed.
  const [first, setFirst] = useState<Note | null>(null);
  const wasSeen = useRef(false);
  const closedByUser = useRef(false);

  useEffect(() => {
    if (note !== null) {
      wasSeen.current = true;
      setFirst((previous) => previous ?? note);
    }
  }, [note]);

  useEffect(() => {
    if (loading || note !== null || closedByUser.current) {
      return;
    }
    // Gone from the readable set: either the note itself was deleted, or its item/stay was.
    void getLiveNote(db, noteId).then((raw) => {
      toast.show({
        message:
          raw === null
            ? 'Bu not başka bir cihazda silindi.'
            : 'Bu notun bağlı olduğu kayıt başka bir cihazda silindi.',
      });
      onClose();
    });
  }, [loading, note, db, noteId, toast, onClose]);

  if (first === null) {
    return null;
  }
  return (
    <NoteEditorForm
      note={first}
      target={null}
      initialPinned={first.pinned}
      contextLabel={contextLabel}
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

type FormProps = {
  note: Note | null;
  target: NoteTarget | null;
  initialPinned: boolean;
  contextLabel: string;
  onClose: () => void;
  /** Called right before the note is deleted here, so the loader does not report a remote delete. */
  onWillDelete?: () => void;
};

function NoteEditorForm({
  note,
  target,
  initialPinned,
  contextLabel,
  onClose,
  onWillDelete,
}: FormProps) {
  const theme = useTheme();
  const db = useDb();
  const toast = useToast();
  const pendingIds = usePendingNoteIds();
  const initialBody = note?.body ?? '';
  const [body, setBody] = useState(initialBody);
  const [pinned, setPinned] = useState(initialPinned);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dirty = body !== initialBody || pinned !== initialPinned;
  const canSave = body.trim() !== '' && !saving;
  const counter = noteCounter(body.length, NOTE_BODY_MAX);

  const save = useCallback(async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      if (note === null) {
        if (target === null) throw new Error('missing target');
        await createNote(db, { target, body, pinned });
        toast.show({ message: 'Eklendi' });
      } else {
        await updateNote(db, note.id, { body, pinned });
      }
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof ValidationError ? error.message : 'Kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  }, [db, note, target, body, pinned, toast, onClose]);

  const remove = async (): Promise<void> => {
    if (note === null) return;
    setConfirmDelete(false);
    try {
      onWillDelete?.();
      await deleteNote(db, note.id);
      toast.show({ message: 'Silindi' });
      onClose();
    } catch {
      setSaveError('Silinemedi. Tekrar dene.');
    }
  };

  const togglePin = (value: boolean): void => {
    setPinned(value);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const isPending = note !== null && (note.version === 0 || pendingIds.has(note.id));

  return (
    <FormModalShell
      title={note === null ? 'Yeni not' : 'Notu düzenle'}
      canSave={canSave}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      <Text variant="bodySmall" tone="textMuted">
        {contextLabel}
      </Text>

      <View style={{ gap: theme.space.xs }}>
        <TextInput
          accessibilityLabel="Not"
          value={body}
          onChangeText={setBody}
          multiline
          autoFocus
          maxLength={NOTE_BODY_MAX}
          placeholder="Notunu yaz"
          placeholderTextColor={theme.color.textMuted}
          textAlignVertical="top"
          style={[
            theme.type.bodyLarge,
            styles.input,
            {
              color: theme.color.text,
              backgroundColor: theme.color.surface,
              borderColor: theme.color.border,
              borderRadius: theme.radius.lg,
              padding: theme.space.md,
            },
          ]}
        />
        {counter !== null ? (
          <Text variant="labelMedium" tone="textMuted" accessibilityLiveRegion="polite">
            {counter}
          </Text>
        ) : null}
      </View>

      <View style={[styles.switchRow, { minHeight: theme.minTouchTarget, gap: theme.space.md }]}>
        <Text variant="bodyMedium" style={styles.flex}>
          Genel bakışta sabitle
        </Text>
        <Switch
          accessibilityRole="switch"
          accessibilityLabel="Genel bakışta sabitle"
          value={pinned}
          onValueChange={togglePin}
        />
      </View>

      {note !== null ? (
        <View style={{ gap: theme.space.xs }}>
          <Text variant="labelMedium" tone="textMuted">
            {formatEdited(note.updated_at)}
          </Text>
          {isPending ? (
            <Text variant="labelMedium" tone="textMuted">
              Henüz eşitlenmedi
            </Text>
          ) : null}
        </View>
      ) : null}

      {note !== null ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Sil"
          onPress={() => setConfirmDelete(true)}
          style={[styles.delete, { minHeight: theme.minTouchTarget }]}
        >
          <Text variant="labelLarge" tone="danger">
            Sil
          </Text>
        </PressableScale>
      ) : null}

      <Dialog
        visible={confirmDelete}
        title="Not silinsin mi?"
        message="Bu işlem geri alınamaz."
        onRequestClose={() => setConfirmDelete(false)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void remove() },
          { label: 'Vazgeç', onPress: () => setConfirmDelete(false) },
        ]}
      />
    </FormModalShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: { minHeight: 240, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center' },
  delete: { alignItems: 'center', justifyContent: 'center' },
});
