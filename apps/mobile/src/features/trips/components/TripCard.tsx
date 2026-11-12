import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CalendarClock,
  CalendarOff,
  CircleCheck,
  Plane,
  type LucideIcon,
} from 'lucide-react-native';
import { tripStatus, type IanaZone, type IsoDate, type TripStatus } from '@trplanner/shared';

import { Card, Chip, Text, useTheme } from '@/ui';

import { destinationCountLabel, formatDateRange, statusLabel } from '../format';
import type { TripListItem } from '../use-trips';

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

export function statusOf(trip: {
  start_date: string | null;
  end_date: string | null;
  primary_timezone: string;
}): TripStatus {
  // "Upcoming/ongoing/past" is judged in the trip's own timezone, never the device's.
  return tripStatus(
    trip.start_date as IsoDate | null,
    trip.end_date as IsoDate | null,
    trip.primary_timezone as IanaZone,
  );
}

type TripCardProps = {
  trip: TripListItem;
  onPress: (tripId: string) => void;
};

function TripCardView({ trip, onPress }: TripCardProps) {
  const theme = useTheme();
  const status = statusOf(trip);
  const range = formatDateRange(trip.start_date, trip.end_date);
  const destinations = destinationCountLabel(trip.destinationCount);

  return (
    <Card
      onPress={() => onPress(trip.id)}
      accessibilityLabel={`${trip.name}, ${range}, ${statusLabel(status)}, ${destinations}`}
    >
      <View style={{ gap: theme.space.sm }}>
        <Text variant="titleLarge">{trip.name}</Text>
        <Text variant="bodyMedium" tone="textMuted">
          {range}
        </Text>
        <View style={[styles.footer, { gap: theme.space.md }]}>
          <Chip label={statusLabel(status)} icon={statusIcon(status)} />
          <Text variant="labelMedium" tone="textMuted">
            {destinations}
          </Text>
        </View>
      </View>
    </Card>
  );
}

export const TripCard = memo(TripCardView);

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
