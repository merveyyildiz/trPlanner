import { useGlobalSearchParams } from 'expo-router';

import { DayScreen } from '@/features/itinerary/components/DayScreen';

export default function DayTimelineRoute() {
  const { tripId, dayId } = useGlobalSearchParams<{ tripId: string; dayId: string }>();
  return <DayScreen tripId={tripId} dayId={dayId} />;
}
