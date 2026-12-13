import { useGlobalSearchParams } from 'expo-router';

import { OverviewScreen } from '@/features/overview/components/OverviewScreen';

export default function OverviewRoute() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  return <OverviewScreen tripId={tripId} />;
}
