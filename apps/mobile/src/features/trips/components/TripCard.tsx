import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import {
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CircleCheck,
  MapPin,
  Plane,
  type LucideIcon,
} from 'lucide-react-native';
import type { TripStatus } from '@trplanner/shared';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import { destinationCountLabel, formatDateRange, statusLabel } from '../format';
import { tripLengthDays, tripProgressLabel } from '../trip-card-model';
import { statusOf } from '../trip-status';
import type { TripListItem } from '../use-trips';

// A trip shows its own cover (picked on this phone, else `cover_url`); every other trip gets this one.
const DEFAULT_COVER = require('../../../../assets/images/trip-cover-default.png') as number;

export { statusOf };

export function statusIcon(status: TripStatus): LucideIcon {
  switch (status) {
    case 'upcoming':
      return CalendarClock;
    case 'ongoing':
      return Plane;
    case 'past':
      return CircleCheck;
    case 'undated':
      return CalendarOff;
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

type TripCardProps = {
  trip: TripListItem;
  onPress: (tripId: string) => void;
};

const BADGE_TEXT = '#1a1c1c';

function TripCardView({ trip, onPress }: TripCardProps) {
  const theme = useTheme();
  const status = statusOf(trip);
  const range = formatDateRange(trip.start_date, trip.end_date);
  const destinations =
    trip.destinationNames.length > 0
      ? trip.destinationNames.join(' · ')
      : destinationCountLabel(trip.destinationCount);
  const length = tripLengthDays(trip);
  const progress = tripProgressLabel(trip, new Date(), status);
  const StatusIcon = statusIcon(status);
  const remote = trip.cover_url !== null && trip.cover_url !== '' ? trip.cover_url : null;
  const uri = trip.localCoverUri ?? remote;
  const source = uri === null ? DEFAULT_COVER : { uri };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}, ${range}, ${statusLabel(status)}, ${destinations}`}
      onPress={() => onPress(trip.id)}
      style={{
        borderRadius: theme.radius.xl,
        borderWidth: 1,
        borderColor: withOpacity(BRAND_ORANGE, 0.25),
        backgroundColor: theme.color.surfaceRaised,
        overflow: 'hidden',
        ...theme.elevation.sm,
      }}
    >
      <View importantForAccessibility="no-hide-descendants">
        <View style={styles.cover}>
          <Image source={source} style={styles.coverImage} resizeMode="cover" />
          <View
            style={[
              styles.badge,
              { backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: theme.radius.full },
            ]}
          >
            <StatusIcon size={12} color={BRAND_ORANGE} />
            <Text variant="labelSmall" style={{ color: BADGE_TEXT }}>
              {statusLabel(status)}
            </Text>
          </View>
          {length !== null ? (
            <View
              style={[
                styles.lengthPill,
                { backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: theme.radius.full },
              ]}
            >
              <Text variant="labelSmall" style={{ color: BADGE_TEXT, fontWeight: '700' }}>
                {length} Gün
              </Text>
            </View>
          ) : null}
        </View>

        <View style={{ padding: theme.space.lg, gap: theme.space.sm }}>
          <Text variant="titleLarge" style={{ fontWeight: '800' }} numberOfLines={2}>
            {trip.name}
          </Text>
          <View style={[styles.inline, { gap: theme.space.xs }]}>
            <MapPin size={14} color={BRAND_ORANGE} />
            <Text variant="bodyMedium" tone="textMuted" numberOfLines={1} style={styles.flex}>
              {destinations}
            </Text>
          </View>
          <View
            style={[
              styles.footer,
              { borderTopColor: withOpacity(BRAND_ORANGE, 0.2), paddingTop: theme.space.md },
            ]}
          >
            <View style={[styles.inline, styles.flex, { gap: theme.space.xs }]}>
              <CalendarDays size={14} color={theme.color.textMuted} />
              <Text variant="labelMedium" tone="textMuted" numberOfLines={1} style={styles.flex}>
                {range}
              </Text>
            </View>
            {progress !== null ? (
              <View
                style={[
                  styles.progress,
                  {
                    backgroundColor: withOpacity(BRAND_ORANGE, 0.14),
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <Text variant="labelMedium" style={{ color: theme.color.accent }}>
                  {progress}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </PressableScale>
  );
}

export const TripCard = memo(TripCardView);

const styles = StyleSheet.create({
  cover: { height: 150, width: '100%', overflow: 'hidden' },
  coverImage: { width: '100%', height: 150 },
  badge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  lengthPill: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  inline: { flexDirection: 'row', alignItems: 'center' },
  flex: { flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: 1,
  },
  progress: { paddingHorizontal: 10, paddingVertical: 4 },
});
