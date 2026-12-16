import { useMemo, useState } from 'react';
import { FlatList, Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText, Plus, X } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { useLinkOptions } from '@/features/expenses/link-options';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Banner,
  Dialog,
  EmptyState,
  ErrorState,
  PageHeader,
  PressableScale,
  Skeleton,
  Text,
  useTheme,
  useToast,
} from '@/ui';

import { useDocumentStore } from '../DocumentStoreProvider';
import { storageCaption } from '../document-model';
import { WARN_TRIP_BYTES } from '../document-rules';
import { deleteDocument } from '../operations';
import { documentTargetKey, documentTargetOf, type DocumentRow as DocumentData } from '../types';
import { useAddDocument } from '../use-add-document';
import { useDocuments, useTripDocumentUsage } from '../use-documents';
import { DocumentActionsSheet } from './DocumentActionsSheet';
import { DocumentFormModal } from './DocumentFormModal';
import { DocumentRow } from './DocumentRow';
import { useOpenDocument } from './useOpenDocument';

export type DocumentsScreenProps = {
  tripId: string;
  /** From a sheet's `Tümünü gör`: `item:<id>` / `stay:<id>`. */
  initialLinkKey?: string;
};

const STORAGE_NOTE = 'Belgeler yalnızca bu telefonda saklanır.';

/** The trip's Belgeler tab (UX spec S1). Web has no app-private file system, so it only explains that. */
export function DocumentsScreen(props: DocumentsScreenProps) {
  if (Platform.OS === 'web') return <WebNotice tripId={props.tripId} />;
  return <DocumentsList {...props} />;
}

function WebNotice({ tripId }: { tripId: string }) {
  const theme = useTheme();
  const router = useRouter();
  const { trip } = useTripDetail(tripId);
  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <PageHeader
        title={trip?.name ?? 'Seyahat'}
        subtitle="Belgeler"
        onBack={() => router.push('/trips')}
      />
      <EmptyState
        icon={FileText}
        title="Belgeler yalnızca telefon uygulamasında kullanılabilir"
        description="Belgeler telefonun kendi dosya alanında saklanır. Tarayıcıda eklenemez ve açılamaz."
      />
    </View>
  );
}

function DocumentsList({ tripId, initialLinkKey }: DocumentsScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const db = useDb();
  const store = useDocumentStore();
  const toast = useToast();
  const { trip, days } = useTripDetail(tripId);
  const { documents, loading, error, refresh } = useDocuments(tripId);
  const { usage } = useTripDocumentUsage(tripId);
  const { options } = useLinkOptions(tripId, days);
  const add = useAddDocument(tripId);
  const opener = useOpenDocument();

  const [filterKey, setFilterKey] = useState<string | null>(initialLinkKey ?? null);
  const [actionsFor, setActionsFor] = useState<DocumentData | null>(null);
  const [editing, setEditing] = useState<DocumentData | null>(null);
  const [deleting, setDeleting] = useState<DocumentData | null>(null);

  const linkTitles = useMemo(() => new Map(options.map((o) => [o.key, o.title])), [options]);
  const filtered = useMemo(
    () =>
      filterKey === null
        ? documents
        : documents.filter((d) => documentTargetKey(documentTargetOf(d)) === filterKey),
    [documents, filterKey],
  );

  const goBack = (): void => router.push('/trips');
  const header = <PageHeader title={trip?.name ?? 'Seyahat'} subtitle="Belgeler" onBack={goBack} />;

  if (loading && documents.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        {header}
        <View testID="documents-loading" style={{ padding: theme.space.lg, gap: theme.space.md }}>
          <Skeleton shape="rect" height={64} />
          <Skeleton shape="rect" height={64} />
          <Skeleton shape="rect" height={64} />
        </View>
      </View>
    );
  }
  if (error !== null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        {header}
        <ErrorState
          title="Okunamadı"
          message="Belgeler okunamadı."
          retryLabel="Tekrar dene"
          onRetry={refresh}
        />
      </View>
    );
  }

  const firstUse = documents.length === 0;
  const nearlyFull = usage.bytes >= WARN_TRIP_BYTES;
  const filterLabel = filterKey === null ? null : (linkTitles.get(filterKey) ?? 'Kayıt');

  const confirmDelete = async (): Promise<void> => {
    const target = deleting;
    setDeleting(null);
    if (target === null) return;
    try {
      await deleteDocument(db, store, target.id);
      toast.show({ message: 'Belge silindi' });
    } catch {
      toast.show({ message: 'Silinemedi. Tekrar dene.' });
    }
  };

  const listHeader = (
    <View
      style={{
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.lg,
        gap: theme.space.sm,
      }}
    >
      <Text
        variant="labelLarge"
        tone={nearlyFull ? 'warning' : 'textMuted'}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {storageCaption(usage)}
        {nearlyFull ? ' · Alan neredeyse dolu' : ''}
      </Text>
      <Text variant="bodySmall" tone="textMuted">
        {STORAGE_NOTE}
      </Text>
      {add.rejection !== null ? (
        <Banner variant="error" message={add.rejection} onDismiss={add.clearRejection} />
      ) : null}
      {filterKey !== null && filterLabel !== null ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Filtre: ${filterLabel}. Kaldırmak için dokun`}
          onPress={() => setFilterKey(null)}
          style={[
            styles.filterChip,
            {
              minHeight: theme.minTouchTarget,
              gap: theme.space.xs,
              borderColor: theme.color.accent,
              borderRadius: theme.radius.full,
              paddingHorizontal: theme.space.md,
            },
          ]}
        >
          <Text variant="labelLarge" tone="accent">
            {filterLabel}
          </Text>
          <X size={16} color={theme.color.accent} />
        </PressableScale>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      {header}

      {firstUse ? (
        <>
          {add.rejection !== null ? (
            <View style={{ padding: theme.space.lg }}>
              <Banner variant="error" message={add.rejection} onDismiss={add.clearRejection} />
            </View>
          ) : null}
          <EmptyState
            icon={FileText}
            title="Henüz belge yok"
            description="Biletlerini, rezervasyon onaylarını ve vizeni ekle. Belgeler yalnızca bu telefonda saklanır, internet olmadan da açılır. Telefonu kaybedersen belgeler de kaybolur."
            action={{ label: 'Belge ekle', onPress: () => void add.start(null) }}
          />
        </>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(document) => document.id}
          ListHeaderComponent={listHeader}
          renderItem={({ item }) => {
            const target = documentTargetOf(item);
            return (
              <DocumentRow
                document={item}
                linkTitle={
                  target === null ? null : (linkTitles.get(documentTargetKey(target)) ?? null)
                }
                missing={opener.isMissing(item)}
                onOpen={opener.open}
                onActions={setActionsFor}
              />
            );
          }}
          ListEmptyComponent={
            <View style={{ padding: theme.space.lg, gap: theme.space.sm }}>
              <Text variant="bodyMedium" tone="textMuted">
                Bu kayda bağlı belge yok
              </Text>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Filtreyi temizle"
                onPress={() => setFilterKey(null)}
                style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
              >
                <Text variant="labelLarge" tone="accent">
                  Filtreyi temizle
                </Text>
              </PressableScale>
            </View>
          }
          contentContainerStyle={{ paddingBottom: 96 }}
        />
      )}

      {firstUse ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Belge ekle"
          disabled={add.busy}
          onPress={() => void add.start(filterKey === null ? null : linkOf(options, filterKey))}
          style={[
            styles.fab,
            {
              backgroundColor: BRAND_ORANGE,
              borderRadius: theme.radius.full,
              gap: theme.space.sm,
              right: theme.space.lg,
              bottom: theme.space.lg,
            },
          ]}
        >
          <Plus size={20} color={theme.color.accentText} />
          <Text variant="labelLarge" tone="accentText">
            Belge ekle
          </Text>
        </PressableScale>
      )}

      {add.pending !== null ? (
        <DocumentFormModal
          mode={{ kind: 'create', tripId, pending: add.pending }}
          onClose={add.clearPending}
        />
      ) : null}
      {editing !== null ? (
        <DocumentFormModal
          mode={{ kind: 'edit', document: editing }}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <DocumentActionsSheet
        document={actionsFor}
        onRename={(document) => {
          setActionsFor(null);
          setEditing(document);
        }}
        onRelink={(document) => {
          setActionsFor(null);
          setEditing(document);
        }}
        onDelete={(document) => {
          setActionsFor(null);
          setDeleting(document);
        }}
        onDismiss={() => setActionsFor(null)}
      />
      {opener.overlays}

      <Dialog
        visible={deleting !== null}
        title="Belge silinsin mi?"
        message={
          deleting === null
            ? undefined
            : `«${deleting.display_name}» bu telefondan kalıcı olarak silinir. Geri alınamaz.`
        }
        onRequestClose={() => setDeleting(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete() },
          { label: 'Vazgeç', onPress: () => setDeleting(null) },
        ]}
      />
    </View>
  );
}

function linkOf(
  options: readonly { key: string; target: NonNullable<ReturnType<typeof documentTargetOf>> }[],
  key: string,
): ReturnType<typeof documentTargetOf> {
  return options.find((o) => o.key === key)?.target ?? null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  fab: {
    position: 'absolute',
    minHeight: 56,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
});
