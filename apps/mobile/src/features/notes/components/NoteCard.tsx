import { memo, useMemo, useState } from 'react';
import { Linking, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Pin } from 'lucide-react-native';

import { PressableScale, Text, useTheme, useToast } from '@/ui';

import {
  NOTE_PREVIEW_LINES,
  formatEdited,
  mayNeedExpand,
  noteAccessibilityLabel,
} from '../note-format';
import type { Note } from '../types';
import { NoteBody, noteLinkTargets } from './NoteBody';

export type NoteCardAction = 'edit' | 'pin' | 'copy' | 'delete';

export type NoteCardProps = {
  note: Note;
  pending: boolean;
  previewLines?: number;
  /** Show the source (`Gün 3`, `Hotel Astoria`) above the body: used on the overview. */
  sourceLabel?: string;
  onOpen: (note: Note) => void;
  onLongPress: (note: Note) => void;
  onAction: (action: Exclude<NoteCardAction, 'edit'>, note: Note) => void;
};

function NoteCardBase({
  note,
  pending,
  previewLines = NOTE_PREVIEW_LINES,
  sourceLabel,
  onOpen,
  onLongPress,
  onAction,
}: NoteCardProps) {
  const theme = useTheme();
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const expandable = mayNeedExpand(note.body, previewLines);

  const links = useMemo(() => noteLinkTargets(note.body), [note.body]);
  // Links and numbers sit inside one accessible card, so each gets its own action for screen readers.
  const actions = [
    { name: 'activate' },
    { name: 'edit', label: 'Düzenle' },
    { name: 'pin', label: note.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle' },
    { name: 'copy', label: 'Kopyala' },
    { name: 'delete', label: 'Sil' },
    ...links.map((link, index) => ({ name: `link:${index}`, label: link.label })),
  ];
  const onAccessibilityAction = (event: AccessibilityActionEvent): void => {
    const name = event.nativeEvent.actionName;
    if (name.startsWith('link:')) {
      const link = links[Number(name.slice(5))];
      if (link !== undefined) {
        Linking.openURL(link.target).catch(() => toast.show({ message: 'Bağlantı açılamadı.' }));
      }
      return;
    }
    if (name === 'activate' || name === 'edit') onOpen(note);
    else if (name === 'pin' || name === 'copy' || name === 'delete') onAction(name, note);
  };

  return (
    <View
      style={[
        styles.card,
        {
          borderRadius: theme.radius.lg,
          borderColor: theme.color.border,
          backgroundColor: theme.color.surfaceRaised,
        },
      ]}
    >
      <PressableScale
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${sourceLabel === undefined ? '' : `${sourceLabel}. `}${noteAccessibilityLabel(note.body, note.pinned, pending)}`}
        accessibilityHint="Düzenlemek için iki kez dokun. Uzun basınca seçenekler açılır."
        accessibilityActions={actions}
        onAccessibilityAction={onAccessibilityAction}
        onPress={() => onOpen(note)}
        onLongPress={() => onLongPress(note)}
        delayLongPress={350}
        style={[styles.press, { minHeight: theme.minTouchTarget, padding: theme.space.md }]}
      >
        <View style={[styles.top, { gap: theme.space.sm }]}>
          {sourceLabel !== undefined ? (
            <Text variant="labelMedium" tone="textMuted" style={styles.flex} numberOfLines={1}>
              {sourceLabel}
            </Text>
          ) : (
            <View style={styles.flex} />
          )}
          {note.pinned ? <Pin size={16} color={theme.color.accent} /> : null}
        </View>
        <NoteBody body={note.body} numberOfLines={expanded ? undefined : previewLines} />
      </PressableScale>

      {expandable ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Daha az göster' : 'Devamını göster'}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={[styles.expand, { minHeight: theme.minTouchTarget, paddingHorizontal: 12 }]}
        >
          <Text variant="labelLarge" tone="accent">
            {expanded ? 'Daha az göster' : 'Devamını göster'}
          </Text>
        </PressableScale>
      ) : null}

      <View style={[styles.footer, { paddingHorizontal: theme.space.md, gap: theme.space.sm }]}>
        <Text variant="labelMedium" tone="textMuted">
          {formatEdited(note.updated_at)}
        </Text>
        {pending ? (
          <Text variant="labelMedium" tone="textMuted">
            Henüz eşitlenmedi
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const NoteCard = memo(NoteCardBase);

const styles = StyleSheet.create({
  card: { borderWidth: 1, paddingBottom: 10 },
  press: { gap: 6 },
  top: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  expand: { alignSelf: 'flex-start', justifyContent: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap' },
});
