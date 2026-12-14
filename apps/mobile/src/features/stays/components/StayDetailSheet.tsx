import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { BedDouble } from 'lucide-react-native';

import { CopyRefButton } from '@/features/itinerary/components/CopyRefButton';
import { formatMoney } from '@/features/itinerary/item-format';
import { dateWithWeekday, spellOut } from '@/features/transport/transport-model';
import { NotesSection } from '@/features/notes/components/NotesSection';
import { DocumentsSection } from '@/features/documents/components/DocumentsSection';
import { ExpensesSection } from '@/features/expenses/components/ExpensesSection';
import { RemindersSection } from '@/features/reminders/components/RemindersSection';
import { Button, Sheet, Text, useTheme, withOpacity } from '@/ui';

import { nightsLabel } from '../stay-form';
import type { Stay } from '../types';

export type StayDetailSheetProps = {
  /** null closes the sheet. */
  stay: Stay | null;
  onClose: () => void;
  onEdit: (stay: Stay) => void;
  onDelete: (stay: Stay) => void;
  /** `Saat ekle` in the reminder section: the stay form on the chosen time field. */
  onAddTime: (stay: Stay, anchor: 'check_in' | 'check_out') => void;
};

export function StayDetailSheet({
  stay,
  onClose,
  onEdit,
  onDelete,
  onAddTime,
}: StayDetailSheetProps) {
  const theme = useTheme();
  const tint = theme.color.kindStayEvent;
  const nights = stay === null ? null : nightsLabel(stay.check_in_date, stay.check_out_date);

  return (
    <Sheet visible={stay !== null} onDismiss={onClose} title={stay?.name}>
      {stay !== null ? (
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
            <BedDouble size={14} color={tint} />
            <Text variant="labelMedium">Konaklama</Text>
          </View>

          {stay.address !== null && stay.address !== '' ? (
            <View style={[styles.inline, styles.between]}>
              <Text variant="bodyMedium" selectable style={styles.flex}>
                {stay.address}
              </Text>
              <CopyRefButton
                value={stay.address}
                accessibilityLabel="Adresi kopyala"
                message="Adres kopyalandı"
              />
            </View>
          ) : null}

          <Text variant="titleMedium" style={styles.tabular}>
            {dateWithWeekday(stay.check_in_date)}
            {stay.check_in_time !== null ? ` ${stay.check_in_time}` : ''} →{' '}
            {dateWithWeekday(stay.check_out_date)}
            {stay.check_out_time !== null ? ` ${stay.check_out_time}` : ''}
            {nights !== null ? ` · ${nights}` : ''}
          </Text>

          {stay.cost_minor !== null && stay.cost_currency !== null ? (
            <Text variant="titleMedium">
              Toplam {formatMoney(stay.cost_minor, stay.cost_currency)}
            </Text>
          ) : null}

          {stay.booking_ref !== null && stay.booking_ref !== '' ? (
            <View style={[styles.inline, styles.between]}>
              <View style={styles.flex}>
                <Text variant="labelMedium" tone="textMuted">
                  Rezervasyon kodu
                </Text>
                <Text
                  variant="titleMedium"
                  selectable
                  accessibilityLabel={`Rezervasyon kodu ${spellOut(stay.booking_ref)}`}
                >
                  {stay.booking_ref}
                </Text>
              </View>
              <CopyRefButton value={stay.booking_ref} />
            </View>
          ) : null}
          {stay.booking_url !== null && stay.booking_url !== '' ? (
            <Button
              label="Rezervasyonu aç"
              variant="secondary"
              onPress={() => void Linking.openURL(stay.booking_url ?? '')}
            />
          ) : null}

          <RemindersSection
            subject={{ type: 'stay', stay }}
            contextLabel={stay.name}
            onAddTime={(anchor) =>
              onAddTime(stay, anchor === 'check_out' ? 'check_out' : 'check_in')
            }
          />

          <ExpensesSection
            tripId={stay.trip_id}
            target={{ kind: 'stay', stayId: stay.id }}
            contextLabel={stay.name}
            onNavigate={onClose}
          />

          <DocumentsSection
            tripId={stay.trip_id}
            target={{ kind: 'stay', stayId: stay.id }}
            contextLabel={stay.name}
            onNavigate={onClose}
          />

          <NotesSection target={{ kind: 'stay', stayId: stay.id }} contextLabel={stay.name} />

          <View style={{ gap: theme.space.sm, marginTop: theme.space.sm }}>
            <Button label="Düzenle" onPress={() => onEdit(stay)} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sil"
              onPress={() => onDelete(stay)}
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
  delete: { alignItems: 'center', justifyContent: 'center' },
});
