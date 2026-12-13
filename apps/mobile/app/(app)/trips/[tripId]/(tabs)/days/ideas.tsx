import { useGlobalSearchParams } from 'expo-router';

import { DayScreen } from '@/features/itinerary/components/DayScreen';

// Static route so it wins over `[dayId]`: Fikirler is the trip's unscheduled items. `open` is the
// same one-shot `item:<id>` request as on a day (a notification tap for an item moved to Fikirler).
export default function IdeasRoute() {
  const { tripId, open } = useGlobalSearchParams<{ tripId: string; open?: string }>();
  return <DayScreen tripId={tripId} dayId={null} open={open} />;
}
