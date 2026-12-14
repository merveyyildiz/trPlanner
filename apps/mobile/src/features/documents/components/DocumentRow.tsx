import { StyleSheet, View } from 'react-native';
import { EllipsisVertical, FileText, Image as ImageIcon } from 'lucide-react-native';

import { PressableScale, Text, useTheme } from '@/ui';

import { documentSubtitle, spokenDocument } from '../document-model';
import { isImageType } from '../document-rules';
import type { DocumentRow as DocumentData } from '../types';

export type DocumentRowProps = {
  document: DocumentData;
  /** Title of the linked record; null = a trip document. */
  linkTitle: string | null;
  /** The stored file is gone (UX spec S1 "missing file"). */
  missing: boolean;
  onOpen: (document: DocumentData) => void;
  /** Omitted in the sheet sections, which have no `…` button. */
  onActions?: (document: DocumentData) => void;
  /** Leave the link out of line 2 (the sheet section is already about that record). */
  hideLink?: boolean;
};

/** One document: icon, name, `type · size · link` (UX spec S1). A single screen-reader element. */
export function DocumentRow({
  document,
  linkTitle,
  missing,
  onOpen,
  onActions,
  hideLink = false,
}: DocumentRowProps) {
  const theme = useTheme();
  const Icon = isImageType(document.mime_type) ? ImageIcon : FileText;
  const subtitle = hideLink
    ? documentSubtitle(document, null).split(' · ').slice(0, 2).join(' · ')
    : documentSubtitle(document, linkTitle);

  return (
    <View style={[styles.row, { minHeight: 64, borderBottomColor: theme.color.border }]}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={spokenDocument(document, hideLink ? null : linkTitle, missing)}
        accessibilityHint={missing ? 'Seçenekleri açar' : 'Açmak için çift dokun'}
        onPress={() => onOpen(document)}
        onLongPress={onActions === undefined ? undefined : () => onActions(document)}
        style={[
          styles.main,
          { gap: theme.space.md, paddingVertical: theme.space.sm, paddingLeft: theme.space.lg },
        ]}
      >
        <Icon size={24} color={missing ? theme.color.danger : theme.color.textMuted} />
        <View style={styles.flex} importantForAccessibility="no-hide-descendants">
          <Text variant="titleMedium" numberOfLines={1}>
            {document.display_name}
          </Text>
          {missing ? (
            <Text variant="bodySmall" tone="danger" numberOfLines={1}>
              Dosya bulunamadı
            </Text>
          ) : (
            <Text variant="bodySmall" tone="textMuted" numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>
      </PressableScale>
      {onActions === undefined ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${document.display_name} için işlemler`}
          onPress={() => onActions(document)}
          style={[styles.more, { minHeight: theme.minTouchTarget, minWidth: theme.minTouchTarget }]}
        >
          <EllipsisVertical size={20} color={theme.color.textMuted} />
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  more: { alignItems: 'center', justifyContent: 'center' },
});
