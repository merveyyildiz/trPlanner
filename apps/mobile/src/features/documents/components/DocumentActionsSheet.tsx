import { View } from 'react-native';

import { PressableScale, Sheet, Text, useTheme } from '@/ui';

import type { DocumentRow } from '../types';

export type DocumentActionsSheetProps = {
  document: DocumentRow | null;
  onRename: (document: DocumentRow) => void;
  onRelink: (document: DocumentRow) => void;
  onDelete: (document: DocumentRow) => void;
  onDismiss: () => void;
};

/** `…` menu of a row (UX spec F4). Rename and relink both open the edit form. */
export function DocumentActionsSheet({
  document,
  onRename,
  onRelink,
  onDelete,
  onDismiss,
}: DocumentActionsSheetProps) {
  const theme = useTheme();
  const actions: { label: string; danger?: boolean; run: (document: DocumentRow) => void }[] = [
    { label: 'Adı değiştir', run: onRename },
    { label: 'Bağlantıyı değiştir', run: onRelink },
    { label: 'Sil', danger: true, run: onDelete },
  ];
  return (
    <Sheet visible={document !== null} onDismiss={onDismiss} title={document?.display_name}>
      <View>
        {actions.map((action) => (
          <PressableScale
            key={action.label}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={() => {
              if (document !== null) action.run(document);
            }}
            style={{ minHeight: 52, justifyContent: 'center', paddingVertical: theme.space.sm }}
          >
            <Text variant="bodyLarge" tone={action.danger === true ? 'danger' : 'text'}>
              {action.label}
            </Text>
          </PressableScale>
        ))}
      </View>
    </Sheet>
  );
}
