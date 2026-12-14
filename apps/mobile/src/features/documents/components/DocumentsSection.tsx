import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { Platform } from 'react-native';

import { Banner, PressableScale, Skeleton, Text, useTheme } from '@/ui';

import { documentTargetKey, type DocumentTarget } from '../types';
import { useAddDocument } from '../use-add-document';
import { useDocumentsForTarget } from '../use-documents';
import { DocumentFormModal } from './DocumentFormModal';
import { DocumentRow } from './DocumentRow';
import { useOpenDocument } from './useOpenDocument';

export type DocumentsSectionProps = {
  tripId: string;
  target: DocumentTarget;
  /** `Uçuş TK1035` / `Hotel Astoria`: the form's context line reads `<label> için`. */
  contextLabel: string;
  /** Called before navigating to the tab (the sheet closes itself). */
  onNavigate: () => void;
};

const PREVIEW_LIMIT = 3;

/** Documents of one record inside its detail sheet (UX spec S7). Not shown on web. */
export function DocumentsSection({
  tripId,
  target,
  contextLabel,
  onNavigate,
}: DocumentsSectionProps) {
  if (Platform.OS === 'web') return null;
  return (
    <DocumentsSectionBody
      tripId={tripId}
      target={target}
      contextLabel={contextLabel}
      onNavigate={onNavigate}
    />
  );
}

function DocumentsSectionBody({ tripId, target, contextLabel, onNavigate }: DocumentsSectionProps) {
  const theme = useTheme();
  const router = useRouter();
  const { documents, loading, error, refresh } = useDocumentsForTarget(target);
  const add = useAddDocument(tripId);
  const opener = useOpenDocument();
  const [shown, setShown] = useState(false);

  const preview = documents.slice(0, PREVIEW_LIMIT);
  const showForm = add.pending !== null;

  return (
    <View style={{ gap: theme.space.sm }}>
      <View style={[styles.header, { gap: theme.space.sm }]}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          Belgeler{documents.length > 0 ? ` (${documents.length})` : ''}
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Belge ekle"
          onPress={() => {
            setShown(true);
            void add.start(target);
          }}
          disabled={add.busy}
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
            Belge ekle
          </Text>
        </PressableScale>
      </View>

      {shown && add.rejection !== null ? (
        <Banner variant="error" message={add.rejection} onDismiss={add.clearRejection} />
      ) : null}

      {loading ? (
        <View testID="documents-section-loading">
          <Skeleton shape="text" lines={1} />
        </View>
      ) : error !== null ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="danger" accessibilityRole="alert">
            Belgeler yüklenemedi.
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Tekrar dene"
            onPress={refresh}
            style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
          >
            <Text variant="labelLarge" tone="accent">
              Tekrar dene
            </Text>
          </PressableScale>
        </View>
      ) : documents.length === 0 ? (
        <Text variant="bodyMedium" tone="textMuted">
          Bu kayda bağlı belge yok.
        </Text>
      ) : (
        <View>
          {preview.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              linkTitle={null}
              hideLink
              missing={opener.isMissing(document)}
              onOpen={opener.open}
            />
          ))}
          {documents.length > PREVIEW_LIMIT ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Tümünü gör, ${documents.length} belge`}
              onPress={() => {
                onNavigate();
                router.push({
                  pathname: '/trips/[tripId]/documents',
                  params: { tripId, link: documentTargetKey(target) },
                });
              }}
              style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
            >
              <Text variant="labelLarge" tone="accent">
                Tümünü gör ({documents.length})
              </Text>
            </PressableScale>
          ) : null}
        </View>
      )}

      {showForm && add.pending !== null ? (
        <DocumentFormModal
          mode={{ kind: 'create', tripId, pending: add.pending }}
          contextLabel={`${contextLabel} için`}
          onClose={add.clearPending}
        />
      ) : null}
      {opener.overlays}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
