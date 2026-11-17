import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useGlobalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  Compass,
  MapPin,
  MoreHorizontal,
  Plus,
  Utensils,
  Bus,
  Home,
  FileText,
  X,
} from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { formatDate, formatWeekday } from '@/features/trips/format';
import { createItem } from '@/features/trips/item-operations';
import type { Item, ItemKind } from '@/features/trips/trip-types';
import { useDayItems, useTripDetail } from '@/features/trips/use-trips';
import { EmptyState, ErrorState, PressableScale, Screen, Skeleton, Text, TextField } from '@/ui';

// ── Stitch design tokens ──
const S = {
  coral: '#ff6b5b',
  primary: '#ae3026',
  teal: '#006b5f',
  tealContainer: '#00ae9c',
  secondary: '#006a61',
  onSurface: '#251817',
  onSurfaceVariant: '#59413e',
  outline: '#8c716d',
  outlineVariant: '#e0bfba',
  surfaceLowest: '#ffffff',
  surfaceContainer: '#ffe9e6',
  surfaceContainerLow: '#fff0ee',
  surfaceContainerHigh: '#fce3df',
  surfaceContainerHighest: '#f6ddda',
  surface: '#fff8f7',
  error: '#ba1a1a',
  radiusXl: 12,
  radiusCard: 20,
  radiusFull: 9999,
  shadow: {
    shadowColor: '#1E2A4A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 24,
    elevation: 3,
  },
} as const;

const KIND_CONFIG: Record<
  ItemKind,
  { label: string; icon: React.ComponentType<{ size: number; color: string }>; color: string }
> = {
  meal: { label: 'Yeme & İçme', icon: Utensils, color: '#E8843A' },
  place: { label: 'Gezilecek Yer', icon: MapPin, color: S.coral },
  activity: { label: 'Aktivite', icon: Compass, color: S.teal },
  transport: { label: 'Ulaşım', icon: Bus, color: '#4A7CC4' },
  stay: { label: 'Konaklama', icon: Home, color: '#8B6CC4' },
  note: { label: 'Not', icon: FileText, color: '#78716C' },
};

function formatTime12(time: string): { hour: string; period: string } {
  const [h, m] = time.split(':').map(Number);
  if (h === undefined || m === undefined) return { hour: time, period: '' };
  const period = h >= 12 ? 'PM' : 'AM';
  const display = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return { hour: `${String(display).padStart(2, '0')}:${String(m).padStart(2, '0')}`, period };
}

function parseTags(tagsJson: string | null): string[] {
  if (tagsJson === null) return [];
  try {
    const parsed: unknown = JSON.parse(tagsJson);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

function formatCost(amount: number | null, currency: string | null): string | null {
  if (amount === null) return null;
  const value = (amount / 100).toFixed(2);
  return currency ? `${value} ${currency}` : `₺${value}`;
}

// ── Timeline Node ──
function TimelineNode({ time }: { time: string | null }) {
  const formatted = time ? formatTime12(time) : null;
  return (
    <View style={styles.timeColumn}>
      {formatted ? (
        <>
          <Text variant="labelSmall" style={styles.timeText}>
            {formatted.hour}
          </Text>
          <Text variant="labelSmall" style={styles.timePeriod}>
            {formatted.period}
          </Text>
        </>
      ) : (
        <View style={{ height: 28 }} />
      )}
      <View style={styles.timeNode}>
        <View style={styles.timeNodeInner} />
      </View>
    </View>
  );
}

// ── Item Card ──
function ItemCard({ item, onDelete }: { item: Item; onDelete: (id: string) => void }) {
  const config = KIND_CONFIG[item.kind];
  const Icon = config.icon;
  const tags = parseTags(item.tags);
  const cost = formatCost(item.cost_amount, item.cost_currency);

  return (
    <View style={[styles.cardOuter, S.shadow]}>
      {/* Category badge + cost */}
      <View style={styles.cardHeader}>
        <View style={[styles.kindBadge, { backgroundColor: S.surfaceContainer }]}>
          <Icon size={14} color={config.color} />
          <Text variant="labelSmall" style={{ color: S.onSurfaceVariant, fontWeight: '600' }}>
            {config.label}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {cost !== null ? (
            <View style={styles.costBadge}>
              <Text variant="labelSmall" style={{ color: S.teal, fontWeight: '700' }}>
                {cost}
              </Text>
            </View>
          ) : null}
          <Pressable onPress={() => onDelete(item.id)} hitSlop={8}>
            <X size={14} color={S.outline} />
          </Pressable>
        </View>
      </View>

      {/* Title */}
      <Text variant="titleMedium" style={{ color: S.onSurface, fontWeight: '700' }}>
        {item.title}
      </Text>

      {/* Description */}
      {item.description ? (
        <Text variant="bodySmall" style={{ color: S.onSurfaceVariant, marginTop: 4 }}>
          {item.description}
        </Text>
      ) : null}

      {/* Location */}
      {item.location_name ? (
        <View style={styles.locationRow}>
          <MapPin size={13} color={S.teal} />
          <Text variant="bodySmall" style={{ color: S.onSurfaceVariant }}>
            {item.location_name}
          </Text>
        </View>
      ) : null}

      {/* Footer: duration + tags */}
      {item.duration_minutes !== null || tags.length > 0 ? (
        <View style={styles.cardFooter}>
          {item.duration_minutes !== null ? (
            <View style={styles.durationRow}>
              <Clock size={14} color={S.teal} />
              <Text variant="bodySmall" style={{ color: S.onSurfaceVariant }}>
                {item.duration_minutes >= 60
                  ? `${(item.duration_minutes / 60).toFixed(1)} saat`
                  : `${item.duration_minutes} dk`}
              </Text>
            </View>
          ) : null}
          {tags.length > 0 ? (
            <View style={styles.tagsRow}>
              {tags.map((tag) => (
                <View key={tag} style={styles.tag}>
                  <Text variant="labelSmall" style={{ color: S.onSurfaceVariant }}>
                    {tag}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// ── Transport connector ──
function TransportConnector({ item }: { item: Item }) {
  return (
    <View style={styles.transitRow}>
      <View style={styles.timeColumn}>
        <View style={styles.transitNode}>
          <Bus size={14} color={S.secondary} />
        </View>
      </View>
      <View style={styles.transitCard}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text variant="labelSmall" style={{ color: S.secondary, fontWeight: '600' }}>
            {item.title}
          </Text>
          {item.duration_minutes ? (
            <View style={styles.transitDuration}>
              <Clock size={10} color={S.secondary} />
              <Text variant="labelSmall" style={{ color: S.secondary, fontSize: 10 }}>
                {item.duration_minutes} dk
              </Text>
            </View>
          ) : null}
        </View>
        {item.location_name ? (
          <Text
            variant="bodySmall"
            style={{ color: S.onSurfaceVariant, fontSize: 11, marginTop: 2 }}
          >
            {item.location_name}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// ── Day Chip ──
function DayChip({
  date,
  dayNumber,
  active,
  onPress,
  expand,
}: {
  date: string;
  dayNumber: number;
  active: boolean;
  onPress: () => void;
  expand: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={[
        active ? styles.dayChipActive : styles.dayChip,
        active
          ? { backgroundColor: S.coral, borderColor: S.coral }
          : { backgroundColor: S.surfaceLowest, borderColor: S.outlineVariant },
        expand ? { flex: 1 } : {},
      ]}
    >
      <Text
        variant="labelSmall"
        style={{ color: active ? '#ffffff' : S.onSurfaceVariant, opacity: active ? 0.9 : 0.8 }}
      >
        {formatDate(date, false)}
      </Text>
      <Text
        variant={active ? 'labelLarge' : 'labelMedium'}
        style={{
          color: active ? '#ffffff' : S.onSurfaceVariant,
          fontWeight: active ? '800' : '700',
          marginTop: 2,
        }}
      >
        Gün {dayNumber}
      </Text>
      {active ? <View style={styles.chipDot} /> : null}
    </PressableScale>
  );
}

// ── Add Item Bottom Sheet ──
function AddItemSheet({
  visible,
  onDismiss,
  onAdd,
}: {
  visible: boolean;
  onDismiss: () => void;
  onAdd: (input: {
    kind: ItemKind;
    title: string;
    description?: string;
    startTime?: string;
    durationMinutes?: number;
  }) => void;
}) {
  const [kind, setKind] = useState<ItemKind>('place');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startTime, setStartTime] = useState('');
  const [duration, setDuration] = useState('');

  if (!visible) return null;

  const handleAdd = () => {
    if (title.trim().length === 0) return;
    onAdd({
      kind,
      title: title.trim(),
      description: description.trim() || undefined,
      startTime: startTime.trim() || undefined,
      durationMinutes: duration ? Number(duration) : undefined,
    });
    setTitle('');
    setDescription('');
    setStartTime('');
    setDuration('');
    onDismiss();
  };

  const kinds: ItemKind[] = ['meal', 'place', 'activity', 'transport', 'stay', 'note'];

  return (
    <View style={styles.sheetOverlay}>
      <Pressable style={styles.sheetBackdrop} onPress={onDismiss} />
      <View style={styles.sheetContent}>
        <View style={styles.sheetHandle} />
        <Text
          variant="titleMedium"
          style={{ color: S.onSurface, fontWeight: '700', marginBottom: 16 }}
        >
          Etkinlik Ekle
        </Text>

        {/* Kind selector */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {kinds.map((k) => {
              const cfg = KIND_CONFIG[k];
              const KIcon = cfg.icon;
              const selected = kind === k;
              return (
                <PressableScale
                  key={k}
                  onPress={() => setKind(k)}
                  style={[
                    styles.kindChip,
                    selected
                      ? { backgroundColor: S.coral, borderColor: S.coral }
                      : { backgroundColor: S.surfaceLowest, borderColor: S.outlineVariant },
                  ]}
                >
                  <KIcon size={14} color={selected ? '#ffffff' : cfg.color} />
                  <Text
                    variant="labelSmall"
                    style={{ color: selected ? '#ffffff' : S.onSurfaceVariant }}
                  >
                    {cfg.label}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </ScrollView>

        <TextField
          label="Başlık"
          value={title}
          onChangeText={setTitle}
          placeholder="Örn. Pantheon"
        />
        <View style={{ height: 12 }} />
        <TextField
          label="Açıklama"
          value={description}
          onChangeText={setDescription}
          placeholder="Opsiyonel"
        />
        <View style={{ height: 12 }} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="Saat (HH:mm)"
              value={startTime}
              onChangeText={setStartTime}
              placeholder="09:00"
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              label="Süre (dk)"
              value={duration}
              onChangeText={setDuration}
              placeholder="60"
            />
          </View>
        </View>

        <View style={{ marginTop: 20 }}>
          <PressableScale
            onPress={handleAdd}
            style={[
              styles.addButton,
              { backgroundColor: S.coral, opacity: title.trim().length > 0 ? 1 : 0.5 },
            ]}
          >
            <Plus size={18} color="#ffffff" />
            <Text variant="labelLarge" style={{ color: '#ffffff', fontWeight: '700' }}>
              Ekle
            </Text>
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

// ── Main Screen ──
export default function DayTimelineScreen() {
  const { tripId, dayId } = useGlobalSearchParams<{ tripId: string; dayId: string }>();
  const router = useRouter();
  const db = useDb();
  const {
    trip,
    days,
    loading: tripLoading,
    error: tripError,
    refresh: tripRefresh,
  } = useTripDetail(tripId);
  const {
    items,
    loading: itemsLoading,
    error: itemsError,
    refresh: itemsRefresh,
  } = useDayItems(dayId);
  const [showAdd, setShowAdd] = useState(false);

  const currentDay = useMemo(() => days.find((d) => d.id === dayId) ?? null, [days, dayId]);
  const dayIndex = useMemo(() => days.findIndex((d) => d.id === dayId), [days, dayId]);

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      if (a.start_time && b.start_time) return a.start_time.localeCompare(b.start_time);
      if (a.start_time) return -1;
      if (b.start_time) return 1;
      return a.sort_key.localeCompare(b.sort_key);
    });
  }, [items]);

  const activityCount = useMemo(() => items.filter((i) => i.kind !== 'transport').length, [items]);

  const totalBudget = useMemo(() => {
    let total = 0;
    let currency: string | null = null;
    for (const item of items) {
      if (item.cost_amount !== null) {
        total += item.cost_amount;
        if (currency === null && item.cost_currency !== null) currency = item.cost_currency;
      }
    }
    if (total === 0) return null;
    const value = (total / 100).toFixed(2);
    return currency ? `${value} ${currency}` : `₺${value}`;
  }, [items]);

  const handleAdd = async (input: {
    kind: ItemKind;
    title: string;
    description?: string;
    startTime?: string;
    durationMinutes?: number;
  }) => {
    await createItem(db, {
      tripId,
      dayId,
      kind: input.kind,
      title: input.title,
      description: input.description,
      startTime: input.startTime,
      durationMinutes: input.durationMinutes,
    });
    itemsRefresh();
  };

  const handleDelete = async (itemId: string) => {
    const { deleteItem } = await import('@/features/trips/item-operations');
    await deleteItem(db, itemId);
    itemsRefresh();
  };

  if (tripLoading || itemsLoading) {
    return (
      <Screen edges={['left', 'right']}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={{ gap: 16, padding: 20 }}>
          <Skeleton shape="rect" height={80} />
          <Skeleton shape="rect" height={120} />
          <Skeleton shape="rect" height={120} />
        </View>
      </Screen>
    );
  }

  if (tripError || itemsError) {
    return (
      <Screen edges={['left', 'right']}>
        <Stack.Screen options={{ headerShown: false }} />
        <ErrorState
          message="Veriler yüklenemedi."
          onRetry={() => {
            tripRefresh();
            itemsRefresh();
          }}
        />
      </Screen>
    );
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerBtn} hitSlop={8}>
          <ArrowLeft size={24} color={S.primary} />
        </Pressable>
        <View style={{ alignItems: 'center' }}>
          <Text variant="titleMedium" style={{ color: S.primary, fontWeight: '700' }}>
            {trip?.name ?? 'Seyahat'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View
              style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: S.tealContainer }}
            />
            <Text variant="labelSmall" style={{ color: S.onSurfaceVariant }}>
              Zaman Çizelgesi
            </Text>
          </View>
        </View>
        <Pressable style={styles.headerBtn} hitSlop={8}>
          <MoreHorizontal size={24} color={S.onSurfaceVariant} />
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }}>
        {/* ── Date & Day Title ── */}
        {currentDay !== null ? (
          <View style={styles.dateSection}>
            <View>
              <View style={styles.dateBadge}>
                <CalendarDays size={14} color={S.primary} />
                <Text variant="labelSmall" style={{ color: S.onSurfaceVariant }}>
                  {formatDate(currentDay.date)}, {formatWeekday(currentDay.date)}
                </Text>
              </View>
              <Text variant="displaySmall" style={{ color: S.onSurface, fontWeight: '800' }}>
                Gün {dayIndex + 1}
                {currentDay.title ? ` — ${currentDay.title}` : ''}
              </Text>
            </View>
          </View>
        ) : null}

        {/* ── Day Strip ── */}
        {days.length > 1 ? (
          <View style={styles.dayStripSection}>
            {days.length <= 5 ? (
              <View style={styles.dayStripCentered}>
                {days.map((d, i) => (
                  <DayChip
                    key={d.id}
                    date={d.date}
                    dayNumber={i + 1}
                    active={d.id === dayId}
                    onPress={() => router.replace(`/trips/${tripId}/days/${d.id}`)}
                    expand
                  />
                ))}
              </View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 4 }}>
                  {days.map((d, i) => (
                    <DayChip
                      key={d.id}
                      date={d.date}
                      dayNumber={i + 1}
                      active={d.id === dayId}
                      onPress={() => router.replace(`/trips/${tripId}/days/${d.id}`)}
                      expand={false}
                    />
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
        ) : null}

        {/* ── Summary Bar ── */}
        <View style={styles.summarySection}>
          <View style={[styles.summaryCard, S.shadow]}>
            <View style={styles.summaryLeft}>
              <View style={styles.summaryIcon}>
                <Compass size={20} color={S.primary} />
              </View>
              <View>
                <Text variant="labelMedium" style={{ color: S.onSurface, fontWeight: '700' }}>
                  {activityCount} Etkinlik
                </Text>
                <Text variant="bodySmall" style={{ color: S.onSurfaceVariant }}>
                  {currentDay ? formatDate(currentDay.date, false) : ''}
                </Text>
              </View>
            </View>
            {totalBudget !== null ? (
              <View style={styles.budgetBadge}>
                <Text variant="labelSmall" style={{ color: S.teal, fontWeight: '700' }}>
                  {totalBudget}
                </Text>
              </View>
            ) : null}
            <PressableScale onPress={() => setShowAdd(true)} style={styles.addBadge}>
              <Plus size={16} color="#ffffff" />
              <Text variant="labelMedium" style={{ color: '#ffffff', fontWeight: '600' }}>
                Ekle
              </Text>
            </PressableScale>
          </View>
        </View>

        {/* ── Timeline ── */}
        <View style={styles.timeline}>
          {/* Vertical track */}
          <View style={styles.timelineTrack} />

          {sortedItems.length === 0 ? (
            <View style={{ paddingLeft: 70, paddingRight: 20, paddingTop: 24 }}>
              <EmptyState
                icon={CalendarDays}
                title="Henüz etkinlik yok"
                description="İlk etkinliğini ekleyerek güne plan yapmaya başla."
                action={{ label: 'Etkinlik ekle', onPress: () => setShowAdd(true) }}
              />
            </View>
          ) : (
            sortedItems.map((item) => {
              if (item.kind === 'transport') {
                return <TransportConnector key={item.id} item={item} />;
              }
              return (
                <View key={item.id} style={styles.timelineStop}>
                  <TimelineNode time={item.start_time} />
                  <View style={{ flex: 1 }}>
                    <ItemCard item={item} onDelete={handleDelete} />
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* ── Add Item Sheet ── */}
      <AddItemSheet
        visible={showAdd}
        onDismiss={() => setShowAdd(false)}
        onAdd={(input) => void handleAdd(input)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: S.surfaceLowest,
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    height: 64,
    backgroundColor: S.surface,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Date section
  dateSection: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  dateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: S.surfaceContainerLow,
    borderWidth: 1,
    borderColor: S.outlineVariant,
    alignSelf: 'flex-start',
    marginBottom: 8,
  },

  // Day strip
  dayStripSection: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  dayStripCentered: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  dayChip: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 62,
    height: 68,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 8,
  },
  dayChipActive: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 70,
    height: 72,
    borderRadius: 18,
    borderWidth: 2,
    paddingHorizontal: 8,
  },
  chipDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#ffffff',
    marginTop: 4,
  },

  // Summary
  summarySection: {
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 20,
    backgroundColor: S.surfaceLowest,
    borderWidth: 1,
    borderColor: S.outlineVariant + '99',
  },
  summaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: S.surfaceContainerHigh,
    justifyContent: 'center',
    alignItems: 'center',
  },
  budgetBadge: {
    backgroundColor: S.teal + '1A',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  addBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9999,
    backgroundColor: S.coral,
  },

  // Timeline
  timeline: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    position: 'relative',
  },
  timelineTrack: {
    position: 'absolute',
    left: 59,
    top: 24,
    bottom: 40,
    width: 2,
    backgroundColor: S.outlineVariant + 'B3',
  },
  timelineStop: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 24,
    zIndex: 10,
  },

  // Time column
  timeColumn: {
    alignItems: 'center',
    width: 54,
    paddingTop: 4,
  },
  timeText: {
    color: S.onSurface,
    fontWeight: '700',
    textAlign: 'center',
  },
  timePeriod: {
    color: S.onSurfaceVariant,
    fontSize: 10,
    textTransform: 'uppercase',
  },
  timeNode: {
    marginTop: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: S.surfaceLowest,
    borderWidth: 2,
    borderColor: S.coral,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timeNodeInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: S.coral,
  },

  // Item card
  cardOuter: {
    borderRadius: 20,
    backgroundColor: S.surfaceLowest,
    padding: 16,
    borderWidth: 1,
    borderColor: S.outlineVariant,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  kindBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: S.outlineVariant + '80',
  },
  costBadge: {
    backgroundColor: S.secondary + '14',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  cardFooter: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: S.surfaceContainerHigh,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  durationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    backgroundColor: S.surfaceContainerLow,
    borderWidth: 1,
    borderColor: S.outlineVariant + '99',
  },

  // Transit
  transitRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 24,
    zIndex: 10,
  },
  transitNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: S.tealContainer + '40',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: S.secondary + '4D',
  },
  transitCard: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: S.surfaceContainerLow,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: S.secondary + '66',
    justifyContent: 'center',
  },
  transitDuration: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: S.secondary + '1A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 9999,
  },

  // Add sheet
  sheetOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(37, 24, 23, 0.4)',
  },
  sheetContent: {
    backgroundColor: S.surfaceLowest,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: '80%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: S.outlineVariant,
    alignSelf: 'center',
    marginBottom: 16,
  },
  kindChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9999,
    borderWidth: 1,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 9999,
    gap: 8,
  },
});
