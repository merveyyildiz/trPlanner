import { useLocalSearchParams } from 'expo-router';

import { PlaceholderScreen } from '@/features/shell/PlaceholderScreen';

export default function OverviewScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  return (
    <PlaceholderScreen
      name="Overview"
      edges={['top', 'left', 'right']}
      links={[
        { label: 'Trip settings', href: `/trips/${tripId}/settings` },
        { label: 'Sample item', href: `/trips/${tripId}/sample-item` },
      ]}
    />
  );
}
