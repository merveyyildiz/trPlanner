import { PlaceholderScreen } from '@/features/shell/PlaceholderScreen';

export default function TripListScreen() {
  return (
    <PlaceholderScreen
      name="Trips"
      edges={['left', 'right', 'bottom']}
      links={[
        { label: 'Open a sample trip', href: '/trips/sample' },
        { label: 'Profile', href: '/profile' },
        { label: 'Component gallery', href: '/dev/gallery' },
      ]}
    />
  );
}
