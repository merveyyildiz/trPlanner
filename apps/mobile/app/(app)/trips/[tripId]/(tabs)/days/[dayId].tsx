import { useGlobalSearchParams } from 'expo-router';

import { DayScreen } from '@/features/itinerary/components/DayScreen';

export default function DayTimelineRoute() {
  const { tripId, dayId, open } = useGlobalSearchParams<{
    tripId: string;
    dayId: string;
    open?: string;
  }>();
  return <DayScreen tripId={tripId} dayId={dayId} open={open} />;
}
