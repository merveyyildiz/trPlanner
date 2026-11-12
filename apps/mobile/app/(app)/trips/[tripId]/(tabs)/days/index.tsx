import { useLocalSearchParams } from 'expo-router';

import { PlaceholderScreen } from '@/features/shell/PlaceholderScreen';

export default function DayListScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  return (
    <PlaceholderScreen
      name="Days"
      edges={['left', 'right']}
      links={[{ label: 'Open a sample day', href: `/trips/${tripId}/days/sample-day` }]}
    />
  );
}
