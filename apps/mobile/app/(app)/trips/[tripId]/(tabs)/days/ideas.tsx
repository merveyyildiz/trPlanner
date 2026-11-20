import { useGlobalSearchParams } from 'expo-router';

import { DayScreen } from '@/features/itinerary/components/DayScreen';

// Static route so it wins over `[dayId]`: Fikirler is the trip's unscheduled items.
export default function IdeasRoute() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  return <DayScreen tripId={tripId} dayId={null} />;
}
