import { useGlobalSearchParams, useLocalSearchParams } from 'expo-router';

import { DocumentsScreen } from '@/features/documents/components/DocumentsScreen';

export default function DocumentsRoute() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  // Local params: the global ones change whenever another tab gains focus, which would remount
  // this screen and reset its filter on every tab switch (same reason as the expenses route).
  const { link } = useLocalSearchParams<{ link?: string }>();
  return <DocumentsScreen key={link ?? ''} tripId={tripId} initialLinkKey={link} />;
}
