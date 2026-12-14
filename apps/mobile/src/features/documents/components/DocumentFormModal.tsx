import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FileText, Image as ImageIcon, Link2, X } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { useLinkOptions } from '@/features/expenses/link-options';
import { FieldRow } from '@/features/expenses/components/ExpenseFormModal';
import { LinkSheet } from '@/features/expenses/components/LinkSheet';
import { expenseTargetKey } from '@/features/expenses/types';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { useTripDetail } from '@/features/trips/use-trips';
import { PressableScale, Text, TextField, useTheme, useToast } from '@/ui';

import { useDocumentStore } from '../DocumentStoreProvider';
import { typeLabelOf } from '../document-model';
import { defaultDisplayName, formatFileSize, isImageType, MIME_BY_TYPE } from '../document-rules';
import { addDocument, DOCUMENT_MESSAGES, updateDocument, ValidationError } from '../operations';
import type { PendingDocument } from '../use-add-document';
import type { DocumentRow, DocumentTarget } from '../types';

export type DocumentFormMode =
  | { kind: 'create'; tripId: string; pending: PendingDocument }
  | { kind: 'edit'; document: DocumentRow };

export type DocumentFormModalProps = {
  mode: DocumentFormMode;
  /** `Uçuş TK1035 için`, shown when the form was opened from a record's sheet. */
  contextLabel?: string;
  onClose: () => void;
};

const NAME_MAX = 200;

/** Add (after the file passed the checks), rename or relink a document (UX spec S3). */
export function DocumentFormModal({ mode, contextLabel, onClose }: DocumentFormModalProps) {
  const theme = useTheme();
  const db = useDb();
  const store = useDocumentStore();
  const toast = useToast();
  const isEdit = mode.kind === 'edit';
  const tripId = mode.kind === 'create' ? mode.tripId : mode.document.trip_id;

  const initialName =
    mode.kind === 'create'
      ? defaultDisplayName(mode.pending.file.name)
      : mode.document.display_name;
  const initialLink: DocumentTarget | null =
    mode.kind === 'create'
      ? mode.pending.link
      : mode.document.item_id !== null
        ? { kind: 'item', itemId: mode.document.item_id }
        : mode.document.stay_id !== null
          ? { kind: 'stay', stayId: mode.document.stay_id }
          : null;

  const [name, setName] = useState(initialName);
  const [link, setLink] = useState<DocumentTarget | null>(initialLink);
  const [nameError, setNameError] = useState<string | undefined>();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [linkPicker, setLinkPicker] = useState(false);

  const { days } = useTripDetail(tripId);
  const {
    options,
    loading: linksLoading,
    error: linksError,
    refresh,
  } = useLinkOptions(tripId, days);

  const dirty = name !== initialName || expenseTargetKey(link) !== expenseTargetKey(initialLink);

  const save = useCallback(async (): Promise<void> => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setNameError(DOCUMENT_MESSAGES.nameRequired);
      return;
    }
    setNameError(undefined);
    setSaveError(null);
    setSaving(true);
    try {
      if (mode.kind === 'create') {
        await addDocument(db, store, {
          tripId: mode.tripId,
          file: mode.pending.file,
          displayName: trimmed,
          link,
        });
        toast.show({ message: 'Belge eklendi' });
      } else {
        await updateDocument(db, mode.document.id, { displayName: trimmed, link });
        toast.show({ message: 'Belge kaydedildi' });
      }
      setSaving(false);
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof ValidationError ? error.message : 'Belge kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  }, [name, mode, db, store, link, toast, onClose]);

  const summary =
    mode.kind === 'create'
      ? {
          name: mode.pending.file.name,
          detail: `${typeLabelOf(MIME_BY_TYPE[mode.pending.type])} · ${formatFileSize(mode.pending.sizeBytes)}`,
          image: mode.pending.type !== 'pdf',
        }
      : {
          name: mode.document.file_name,
          detail: `${typeLabelOf(mode.document.mime_type)} · ${formatFileSize(mode.document.size_bytes)}`,
          image: isImageType(mode.document.mime_type),
        };
  const SummaryIcon = summary.image ? ImageIcon : FileText;
  const selectedOption = options.find((o) => o.key === expenseTargetKey(link)) ?? null;
  const linkValue = link === null ? 'Bu seyahat' : (selectedOption?.title ?? 'Bağlı kayıt');

  return (
    <FormModalShell
      title={isEdit ? 'Belgeyi düzenle' : 'Belge ekle'}
      canSave={!saving && (!isEdit || dirty)}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void save()}
      // The copy reads the picker's temporary file: it must not be discarded mid-save.
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      {contextLabel !== undefined ? (
        <Text variant="bodySmall" tone="textMuted">
          {contextLabel}
        </Text>
      ) : null}

      {isEdit ? null : (
        <View
          style={[
            styles.summary,
            {
              gap: theme.space.md,
              padding: theme.space.md,
              borderRadius: theme.radius.lg,
              borderColor: theme.color.border,
              backgroundColor: theme.color.surface,
            },
          ]}
        >
          <SummaryIcon size={24} color={theme.color.textMuted} />
          <View style={styles.flex}>
            <Text variant="bodyLarge" numberOfLines={1}>
              {summary.name}
            </Text>
            <Text variant="bodySmall" tone="textMuted">
              {summary.detail}
            </Text>
          </View>
        </View>
      )}

      <TextField
        label="Ad"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setNameError(undefined);
        }}
        maxLength={NAME_MAX}
        autoFocus={!isEdit}
        error={nameError}
        returnKeyType="done"
      />

      <FieldRow
        label="Bağlantı"
        value={linkValue}
        muted={link === null}
        icon={<Link2 size={16} color={theme.color.textMuted} />}
        accessibilityLabel={`Bağlantı, ${linkValue}`}
        onPress={() => setLinkPicker(true)}
        trailing={
          link !== null ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Bağlantıyı kaldır"
              onPress={() => setLink(null)}
              style={[
                styles.clear,
                { minHeight: theme.minTouchTarget, minWidth: theme.minTouchTarget },
              ]}
            >
              <X size={18} color={theme.color.textMuted} />
            </PressableScale>
          ) : null
        }
      />

      {isEdit ? null : (
        <Text variant="bodySmall" tone="textMuted">
          Dosyanın bir kopyası bu telefonda saklanır. Orijinal dosyana dokunulmaz. Belgeler yalnızca
          bu telefonda kalır; telefonu kaybedersen belgeler de kaybolur.
        </Text>
      )}

      <LinkSheet
        visible={linkPicker}
        options={options}
        loading={linksLoading}
        error={linksError !== null}
        onRetry={refresh}
        selectedKey={expenseTargetKey(link)}
        noneLabel="Bu seyahat"
        onSelect={(option) => {
          setLink(option === null ? null : option.target);
          setLinkPicker(false);
        }}
        onDismiss={() => setLinkPicker(false)}
      />
    </FormModalShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  summary: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  clear: { alignItems: 'center', justifyContent: 'center' },
});
