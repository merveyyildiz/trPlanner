import { Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Info } from 'lucide-react-native';

import { CopyRefButton } from '@/features/itinerary/components/CopyRefButton';
import { formatMoney } from '@/features/itinerary/item-format';
import type { ItineraryItem } from '@/features/itinerary/types';
import { NotesSection } from '@/features/notes/components/NotesSection';
import { DocumentsSection } from '@/features/documents/components/DocumentsSection';
import { ExpensesSection } from '@/features/expenses/components/ExpensesSection';
import { RemindersSection } from '@/features/reminders/components/RemindersSection';
import { Button, Sheet, Text, useTheme, withOpacity } from '@/ui';

import {
  MODE_LABEL,
  buildTransportRowModel,
  dateWithWeekday,
  deviceTimeNote,
  offsetBadge,
  spellOut,
  zoneCityName,
} from '../transport-model';
import type { TransportDetail } from '../types';
import { modeIcon } from './mode-icons';

export type TransportDetailSheetProps = {
  /** null closes the sheet. */
  item: ItineraryItem | null;
  transport: TransportDetail | null;
  /** Set when opened from a derived arrival row: `14 May Per, Gün 3`. */
  departureDayLabel?: string | null;
  onClose: () => void;
  onEdit: (item: ItineraryItem) => void;
  onDelete: (item: ItineraryItem) => void;
  /** `Saat ekle` in the reminder section: the transport form on its departure time. */
  onAddTime: (item: ItineraryItem) => void;
  /** Shown with `departureDayLabel`: jumps to the day the transport departs on. */
  onGoToDeparture?: (item: ItineraryItem) => void;
};

/** Terminal / gate / platform / coach belong to the departure side. */
function departureExtras(transport: TransportDetail | null): string | null {
  if (transport === null) return null;
  const parts = [
    transport.terminal ? `Terminal ${transport.terminal}` : null,
    transport.gate ? `Kapı ${transport.gate}` : null,
    transport.platform ? `Peron ${transport.platform}` : null,
    transport.coach ? `Vagon ${transport.coach}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

type EndpointProps = {
  heading: string;
  local: string | null;
  tz: string | null;
  badge?: string | null;
  name: string | null;
  code: string | null;
  extras: string | null;
};

function Endpoint({ heading, local, tz, badge, name, code, extras }: EndpointProps) {
  const theme = useTheme();
  const place = [name, code ? `(${code})` : null].filter((part) => part !== null && part !== '');
  const device = local !== null && tz !== null ? deviceTimeNote(local, tz) : null;
  return (
    <View style={[styles.endpoint, { gap: theme.space.xs }]}>
      <Text variant="labelMedium" tone="textMuted">
        {heading}
      </Text>
      {local !== null ? (
        <>
          <Text variant="labelLarge">{dateWithWeekday(local.slice(0, 10))}</Text>
          <View style={[styles.inline, { gap: theme.space.xs }]}>
            <Text variant="displaySmall" style={styles.tabular}>
              {local.slice(11, 16)}
            </Text>
            {badge !== null && badge !== undefined ? (
              <View
                style={{
                  backgroundColor: withOpacity(theme.color.kindTransport, 0.15),
                  borderRadius: theme.radius.sm,
                  paddingHorizontal: theme.space.sm,
                  paddingVertical: 2,
                }}
              >
                <Text variant="labelMedium">{badge}</Text>
              </View>
            ) : null}
          </View>
          {tz !== null ? (
            <Text variant="bodySmall" tone="textMuted">
              {zoneCityName(tz)} saati
            </Text>
          ) : null}
          {device !== null ? (
            <Text variant="bodySmall" tone="textMuted">
              {device}
            </Text>
          ) : null}
        </>
      ) : (
        <Text variant="bodyMedium" tone="textMuted">
          Saat belli değil
        </Text>
      )}
      {place.length > 0 ? <Text variant="bodyMedium">{place.join(' ')}</Text> : null}
      {extras !== null ? (
        <Text variant="bodySmall" tone="textMuted">
          {extras}
        </Text>
      ) : null}
    </View>
  );
}

function Definition({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.definition}>
      <Text variant="labelMedium" tone="textMuted" style={styles.definitionLabel}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={styles.flex}>
        {value}
      </Text>
    </View>
  );
}

export function TransportDetailSheet({
  item,
  transport,
  departureDayLabel = null,
  onClose,
  onEdit,
  onDelete,
  onAddTime,
  onGoToDeparture,
}: TransportDetailSheetProps) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.3;
  const model = item === null ? null : buildTransportRowModel(item, transport, '');
  const Icon = modeIcon(model?.mode ?? 'other');
  const tint = theme.color.kindTransport;

  return (
    <Sheet visible={item !== null} onDismiss={onClose} title={model?.route}>
      {item !== null && model !== null ? (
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
            <Icon size={14} color={tint} />
            <Text variant="labelMedium">{MODE_LABEL[model.mode]}</Text>
          </View>
          {model.secondary !== null ? (
            <Text variant="bodyMedium" tone="textMuted">
              {model.secondary}
            </Text>
          ) : null}

          {departureDayLabel !== null ? (
            <View style={{ gap: theme.space.sm }}>
              <Text variant="bodyMedium">Kalkış: {departureDayLabel}</Text>
              {onGoToDeparture !== undefined ? (
                <Button
                  label="Kalkış gününe git"
                  variant="secondary"
                  onPress={() => onGoToDeparture(item)}
                />
              ) : null}
            </View>
          ) : null}

          <View style={[stack ? styles.column : styles.inline, { gap: theme.space.lg }]}>
            <Endpoint
              heading="Kalkış"
              local={item.start_local}
              tz={item.start_tz}
              name={transport?.from_name ?? null}
              code={transport?.from_code ?? null}
              extras={departureExtras(transport)}
            />
            <Endpoint
              heading="Varış"
              local={item.end_local}
              tz={item.end_tz}
              badge={offsetBadge(model.dayOffset)}
              name={transport?.to_name ?? null}
              code={transport?.to_code ?? null}
              extras={null}
            />
          </View>

          {model.durationLabel !== null ? (
            <Text variant="titleMedium" style={styles.center} accessibilityLiveRegion="polite">
              Süre {model.durationLabel}
            </Text>
          ) : null}
          {model.westboundNote !== null ? (
            <View style={[styles.inline, { gap: theme.space.xs }]}>
              <Info size={14} color={theme.color.textMuted} />
              <Text variant="bodySmall" tone="textMuted" style={styles.flex}>
                {model.westboundNote}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: theme.space.xs }}>
            {model.carrierLine !== null ? (
              <Definition label="Firma / sefer" value={model.carrierLine} />
            ) : null}
            {transport?.seat ? <Definition label="Koltuk" value={transport.seat} /> : null}
            {transport?.travel_class ? (
              <Definition label="Sınıf" value={transport.travel_class} />
            ) : null}
          </View>

          {item.description !== null && item.description !== '' ? (
            <Text variant="bodyMedium">{item.description}</Text>
          ) : null}

          {item.cost_minor !== null && item.cost_currency !== null ? (
            <Text variant="titleMedium">{formatMoney(item.cost_minor, item.cost_currency)}</Text>
          ) : null}

          {model.bookingRef !== null ? (
            <View style={[styles.inline, styles.between]}>
              <View style={styles.flex}>
                <Text variant="labelMedium" tone="textMuted">
                  Rezervasyon kodu
                </Text>
                <Text
                  variant="titleMedium"
                  selectable
                  accessibilityLabel={`Rezervasyon kodu ${spellOut(model.bookingRef)}`}
                >
                  {model.bookingRef}
                </Text>
              </View>
              <CopyRefButton value={model.bookingRef} />
            </View>
          ) : null}
          {item.booking_url !== null && item.booking_url !== '' ? (
            <Button
              label="Rezervasyonu aç"
              variant="secondary"
              onPress={() => void Linking.openURL(item.booking_url ?? '')}
            />
          ) : null}

          <RemindersSection
            subject={{ type: 'item', item, transportMode: model.mode }}
            contextLabel={`${MODE_LABEL[model.mode]} ${model.route}`}
            onAddTime={() => onAddTime(item)}
          />

          <ExpensesSection
            tripId={item.trip_id}
            target={{ kind: 'item', itemId: item.id }}
            contextLabel={model.route}
            onNavigate={onClose}
          />

          <DocumentsSection
            tripId={item.trip_id}
            target={{ kind: 'item', itemId: item.id }}
            contextLabel={model.route}
            onNavigate={onClose}
          />

          <NotesSection target={{ kind: 'item', itemId: item.id }} contextLabel={model.route} />

          <View style={{ gap: theme.space.sm, marginTop: theme.space.sm }}>
            <Button label="Düzenle" onPress={() => onEdit(item)} />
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
  column: { flexDirection: 'column' },
  between: { justifyContent: 'space-between' },
  flex: { flex: 1 },
  endpoint: { flex: 1 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  definition: { flexDirection: 'row', gap: 12 },
  definitionLabel: { width: 96 },
  delete: { alignItems: 'center', justifyContent: 'center' },
});
