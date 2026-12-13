import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { BedDouble, ChevronRight, LogIn, LogOut, PlaneLanding } from 'lucide-react-native';
import type { StayBand } from '@trplanner/shared';

import {
  ReminderBellIcon,
  withBellLabel,
  type ReminderBell,
} from '@/features/reminders/components/ReminderBellIcon';
import {
  arrivalAccessibilityLabel,
  arrivalCarrierLine,
  arrivalRouteTitle,
  dateWithWeekday,
  offsetBadge,
} from '@/features/transport/transport-model';
import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import type { DerivedRow as DerivedRowData } from '../day-timeline';
import { CopyRefButton } from './CopyRefButton';

// Derived rows are computed while the day renders (ADR 0018): never stored, never synced, never
// draggable, and they expose no move actions. A tap opens the record they come from.

export type DerivedExtras = { bookingRef: string | null; address: string | null };

export type DerivedRowProps = {
  row: DerivedRowData;
  extras?: DerivedExtras;
  onPress: (row: DerivedRowData) => void;
  /** Check-in / check-out rows only: an active reminder on that anchor. */
  reminderBell?: ReminderBell;
};

const TIME_COLUMN = 54;
const NODE = 22;

function DerivedRowBase({ row, extras, onPress, reminderBell = null }: DerivedRowProps) {
  const theme = useTheme();
  const isArrival = row.kind === 'arrival';
  const tint = isArrival ? theme.color.kindTransport : theme.color.kindStayEvent;
  const bookingRef = extras?.bookingRef ?? null;

  const time = isArrival ? row.arrivalLocal.slice(11, 16) : row.time;
  const badgeLabel = isArrival ? 'Varış' : row.kind === 'check_in' ? 'Giriş' : 'Çıkış';
  const Icon = isArrival ? PlaneLanding : row.kind === 'check_in' ? LogIn : LogOut;
  const title = isArrival ? arrivalRouteTitle(row) : row.name;
  const carrier = isArrival ? arrivalCarrierLine(row) : null;
  const offset = isArrival ? offsetBadge(row.dayOffset) : null;

  const label = withBellLabel(
    isArrival
      ? arrivalAccessibilityLabel(row)
      : [badgeLabel, row.name, row.time === null ? null : `saat ${row.time}`]
          .filter((part): part is string => part !== null)
          .join(', '),
    isArrival ? null : reminderBell,
  );

  return (
    <View style={[styles.row, { gap: theme.space.md }]}>
      <View style={[styles.timeColumn, { width: TIME_COLUMN }]}>
        <View
          pointerEvents="none"
          style={[styles.track, { backgroundColor: withOpacity(theme.color.outline, 0.35) }]}
        />
        <View style={styles.timeTexts}>
          {time !== null ? (
            <Text variant="labelLarge" style={styles.tabular}>
              {time}
            </Text>
          ) : null}
        </View>
        {/* Hollow node with a kind-coloured ring: "this is context, not a stored plan row". */}
        <View
          style={[styles.node, { backgroundColor: theme.color.surfaceRaised, borderColor: tint }]}
        />
      </View>

      <View style={styles.cardColumn}>
        <PressableScale
          accessible
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={
            isArrival ? 'Ulaşım ayrıntılarını açar' : 'Konaklama ayrıntılarını açar'
          }
          onPress={() => onPress(row)}
          style={[
            styles.card,
            {
              borderRadius: theme.radius.xl,
              padding: theme.space.lg,
              backgroundColor: withOpacity(tint, 0.06),
              borderColor: tint,
            },
          ]}
        >
          <View style={[styles.header, { gap: theme.space.sm }]}>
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
              <Text variant="labelMedium">{badgeLabel}</Text>
            </View>
            {offset !== null ? (
              <Text variant="labelMedium" tone="textMuted">
                {offset} gün
              </Text>
            ) : null}
            {!isArrival && reminderBell !== null ? <ReminderBellIcon bell={reminderBell} /> : null}
          </View>
          <Text variant="titleMedium" style={{ marginTop: theme.space.sm }}>
            {title}
          </Text>
          {isArrival ? (
            <Text variant="bodySmall" tone="textMuted">
              {dateWithWeekday(row.departureDate)} {row.dayOffset > 0 ? 'kalktı' : 'kalkacak'}
              {carrier !== null ? ` · ${carrier}` : ''}
            </Text>
          ) : extras?.address ? (
            <Text variant="bodySmall" tone="textMuted" numberOfLines={1}>
              {extras.address}
            </Text>
          ) : null}
        </PressableScale>

        {bookingRef !== null ? (
          <View style={styles.bookingRow}>
            <Text variant="labelMedium" tone="textMuted" style={styles.flex}>
              Rezervasyon {bookingRef}
            </Text>
            <CopyRefButton value={bookingRef} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export const DerivedTimelineRow = memo(DerivedRowBase);

export type StayBandStripProps = {
  band: StayBand;
  onPress: (band: StayBand) => void;
};

/** "Staying at" context for a day between check-in and check-out: not a row, not draggable. */
export function StayBandStrip({ band, onPress }: StayBandStripProps) {
  const theme = useTheme();
  const tint = theme.color.kindStayEvent;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Burada kalıyorsun: ${band.name}, ${band.nights} geceden ${band.night}. gece`}
      accessibilityHint="Konaklama ayrıntılarını açar"
      onPress={() => onPress(band)}
      style={[
        styles.band,
        {
          minHeight: 48,
          borderRadius: theme.radius.lg,
          paddingHorizontal: theme.space.md,
          gap: theme.space.sm,
          backgroundColor: withOpacity(tint, 0.1),
          marginVertical: theme.space.xs,
        },
      ]}
    >
      <BedDouble size={18} color={tint} />
      <View style={styles.flex}>
        <Text variant="labelLarge" numberOfLines={2}>
          Burada kalıyorsun: {band.name}
        </Text>
      </View>
      <Text variant="labelMedium" tone="textMuted">
        Gece {band.night}/{band.nights}
      </Text>
      <ChevronRight size={16} color={theme.color.textMuted} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingBottom: 16 },
  timeColumn: { alignItems: 'center' },
  track: { position: 'absolute', top: 0, bottom: -16, left: TIME_COLUMN / 2 - 1, width: 2 },
  timeTexts: { alignItems: 'center', minHeight: 20 },
  tabular: { fontVariant: ['tabular-nums'] },
  node: { marginTop: 8, width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 2 },
  cardColumn: { flex: 1 },
  card: { borderWidth: 1, borderStyle: 'dashed', minHeight: 44, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  bookingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  flex: { flex: 1 },
  band: { flexDirection: 'row', alignItems: 'center' },
});
