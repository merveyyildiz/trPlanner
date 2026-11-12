import { useRouter, type Href } from 'expo-router';
import { Inbox } from 'lucide-react-native';

import { Button, EmptyState, Screen, Text, useTheme } from '@/ui';

type PlaceholderLink = { label: string; href: Href };

type PlaceholderScreenProps = {
  name: string;
  // Navigation shortcuts so the shell can be walked end to end before real screens exist.
  links?: readonly PlaceholderLink[];
  edges?: React.ComponentProps<typeof Screen>['edges'];
};

export function PlaceholderScreen({ name, links = [], edges }: PlaceholderScreenProps) {
  const router = useRouter();
  const theme = useTheme();

  return (
    <Screen edges={edges} scroll>
      <Text variant="displayMedium" accessibilityRole="header">
        {name}
      </Text>
      <EmptyState
        icon={Inbox}
        title="Nothing here yet"
        description="This screen is part of the app shell and gets its content in a later phase."
      />
      {links.map((link) => (
        <Button
          key={link.label}
          label={link.label}
          variant="secondary"
          onPress={() => router.push(link.href)}
        />
      ))}
      <Text variant="bodySmall" tone="textMuted" style={{ marginTop: theme.space.sm }}>
        Placeholder
      </Text>
    </Screen>
  );
}
