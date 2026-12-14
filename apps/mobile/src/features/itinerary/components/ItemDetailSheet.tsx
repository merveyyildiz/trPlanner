import { useMemo } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Copy, MapPin } from 'lucide-react-native';

import {
  MEAL_BADGE_LABEL,
  mealTypeIcon,
  partySizeLabel,
  websiteHost,
} from '@/features/meals/meal-format';
import { useMealDetail } from '@/features/meals/use-meal';
import { NotesSection } from '@/features/notes/components/NotesSection';
import { DocumentsSection } from '@/features/documents/components/DocumentsSection';
import { ExpensesSection } from '@/features/expenses/components/ExpensesSection';
import { RemindersSection } from '@/features/reminders/components/RemindersSection';
import {
  Button,
  Sheet,
  Text,
  kindColorKey,
  kindIcon,
  kindIconColorKey,
  useTheme,
  useToast,
  withOpacity,
} from '@/ui';

import { cityOf, formatMoney, KIND_LABEL } from '../item-format';
import { buildRowViews, type TimelineMode } from '../timeline-model';
import type { ItineraryItem } from '../types';

export type ItemDetailSheetProps = {
  itemId: string | null;
  /** The list the item belongs to, in stored order; the detail is derived from it (one source). */
  siblings: readonly ItineraryItem[];
  mode: TimelineMode;
  dayTz: string;
  /** Show the zone label when the day's clock differs from the device's. */
  showZone: boolean;
  onClose: () => void;
  onEdit: (item: ItineraryItem) => void;
  onMoveToDay: (item: ItineraryItem) => void;
  onMoveToIdeas: (item: ItineraryItem) => void;
  onPlaceByTime: (item: ItineraryItem) => void;
  /** `Saat ekle` in the reminder section: the form on its time field (or the day picker for an idea). */
  onAddTime: (item: ItineraryItem) => void;
  onDelete: (item: ItineraryItem) => void;
};

export function ItemDetailSheet({
  itemId,
  siblings,
  mode,
  dayTz,
  showZone,
  onClose,
  onEdit,
  onMoveToDay,
  onMoveToIdeas,
  onPlaceByTime,
  onAddTime,
  onDelete,
}: ItemDetailSheetProps) {
  const theme = useTheme();
  const toast = useToast();
  const item = itemId === null ? null : (siblings.find((row) => row.id === itemId) ?? null);
  const view = useMemo(() => {
    if (item === null) {
      return null;
    }
    const index = siblings.findIndex((row) => row.id === item.id);
    return buildRowViews(siblings, dayTz, mode)[index] ?? null;
  }, [item, siblings, dayTz, mode]);

  const copyRef = (ref: string): void => {
    void Clipboard.setStringAsync(ref);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({ message: 'Rezervasyon kodu kopyalandı' });
  };

  const { meal } = useMealDetail(item?.kind === 'meal' ? item.id : null);
  const mealIcon = meal === null ? null : mealTypeIcon(meal.meal_type);
  const KindIcon = item === null ? null : (mealIcon ?? kindIcon(item.kind));
  const tint = item === null ? theme.color.textMuted : theme.color[kindColorKey(item.kind)];
  const iconColor =
    item === null ? theme.color.textMuted : theme.color[kindIconColorKey(item.kind)];
  const badgeLabel =
    item === null
      ? ''
      : meal?.meal_type != null
        ? MEAL_BADGE_LABEL[meal.meal_type]
        : KIND_LABEL[item.kind];

  const timeLine =
    view === null || view.timeLabel === null || mode === 'ideas'
      ? null
      : [
          view.endLabel === null ? view.timeLabel : `${view.timeLabel}–${view.endLabel}`,
          view.durationLabel,
          showZone ? `${cityOf(dayTz)} saati` : null,
        ]
          .filter((part): part is string => part !== null)
          .join(' · ');

  return (
    <Sheet visible={item !== null} onDismiss={onClose} title={item?.title}>
      {item !== null && view !== null && KindIcon !== null ? (
        <View style={{ gap: theme.space.md }}>
          <View
            style={[
              styles.badge,
              {
                backgroundColor: withOpacity(tint, 0.15),
                borderRadius: theme.radius.full,
                gap: theme.space.xs,
              },
            ]}
          >
            <KindIcon size={14} color={iconColor} />
            <Text variant="labelMedium">{badgeLabel}</Text>
          </View>

          {timeLine !== null ? (
            <Text variant="titleMedium" style={styles.tabular}>
              {timeLine}
            </Text>
          ) : null}
          {mode === 'ideas' && view.keptTimeLabel !== null ? (
            <Text variant="bodySmall" tone="textMuted">
              önceki saat {view.keptTimeLabel}
            </Text>
          ) : null}

          {view.outOfOrder ? (
            <View style={{ gap: theme.space.sm }}>
              <Text variant="bodySmall" tone="textMuted">
                Saat sırası dışında. Sıra senin tercihin; istersen saate göre yerleştir.
              </Text>
              <Button
                label="Saate göre yerleştir"
                variant="secondary"
                onPress={() => onPlaceByTime(item)}
              />
            </View>
          ) : null}
          {view.overlapWith !== null ? (
            <Text variant="bodySmall" tone="textMuted">
              Saat çakışıyor: {view.overlapWith}
            </Text>
          ) : null}

          {meal?.party_size != null ? (
            <Text variant="bodyMedium">{partySizeLabel(meal.party_size)}</Text>
          ) : null}

          {item.description !== null && item.description !== '' ? (
            <Text variant="bodyMedium">{item.description}</Text>
          ) : null}

          {item.location_text !== null && item.location_text !== '' ? (
            <View style={[styles.inline, { gap: theme.space.xs }]}>
              <MapPin size={16} color={theme.color.teal} />
              <Text variant="bodyMedium" style={styles.flex}>
                {item.location_text}
              </Text>
            </View>
          ) : null}

          {item.cost_minor !== null && item.cost_currency !== null ? (
            <Text variant="titleMedium">{formatMoney(item.cost_minor, item.cost_currency)}</Text>
          ) : null}

          {item.booking_ref !== null && item.booking_ref !== '' ? (
            <View style={[styles.inline, styles.between]}>
              <View style={styles.flex}>
                <Text variant="labelMedium" tone="textMuted">
                  Rezervasyon kodu
                </Text>
                <Text variant="titleMedium" selectable>
                  {item.booking_ref}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Rezervasyon kodunu kopyala"
                onPress={() => copyRef(item.booking_ref ?? '')}
                style={[
                  styles.copy,
                  { minWidth: theme.minTouchTarget, minHeight: theme.minTouchTarget },
                ]}
              >
                <Copy size={20} color={theme.color.accent} />
              </Pressable>
            </View>
          ) : null}
          {item.booking_url !== null && item.booking_url !== '' ? (
            <Button
              label="Rezervasyonu aç"
              variant="secondary"
              onPress={() => void Linking.openURL(item.booking_url ?? '')}
            />
          ) : null}
          {meal?.website != null && meal.website !== '' ? (
            <Button
              label={`Web sitesini aç (${websiteHost(meal.website)})`}
              variant="secondary"
              onPress={() => void Linking.openURL(meal.website ?? '')}
            />
          ) : null}

          <RemindersSection
            subject={{ type: 'item', item, transportMode: null }}
            contextLabel={item.title}
            onAddTime={() => onAddTime(item)}
          />

          {item.kind === 'note' ? null : (
            <ExpensesSection
              tripId={item.trip_id}
              target={{ kind: 'item', itemId: item.id }}
              contextLabel={item.title}
              onNavigate={onClose}
            />
          )}

          {item.kind === 'note' ? null : (
            <DocumentsSection
              tripId={item.trip_id}
              target={{ kind: 'item', itemId: item.id }}
              contextLabel={item.title}
              onNavigate={onClose}
            />
          )}

          <NotesSection target={{ kind: 'item', itemId: item.id }} contextLabel={item.title} />

          <View style={{ gap: theme.space.sm, marginTop: theme.space.sm }}>
            <Button label="Düzenle" onPress={() => onEdit(item)} />
            <Button
              label={mode === 'ideas' ? 'Güne ekle' : 'Başka güne taşı'}
              variant="secondary"
              onPress={() => onMoveToDay(item)}
            />
            {mode === 'day' ? (
              <Button
                label="Fikirlere taşı"
                variant="secondary"
                onPress={() => onMoveToIdeas(item)}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sil"
              onPress={() => onDelete(item)}
              style={[styles.delete, { minHeight: theme.minTouchTarget }]}
            >
              <Text variant="labelLarge" tone="danger">
                Sil
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  inline: { flexDirection: 'row', alignItems: 'center' },
  between: { justifyContent: 'space-between' },
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  copy: { alignItems: 'center', justifyContent: 'center' },
  delete: { alignItems: 'center', justifyContent: 'center' },
});
