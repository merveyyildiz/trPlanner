import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BedDouble, Inbox, MapPin, Plus, Settings } from 'lucide-react-native';

import {
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  Sheet,
  Skeleton,
  Text,
  TextField,
  ThemeProvider,
  itemKinds,
  useTheme,
  type ColorScheme,
  type TypeVariant,
} from '@/ui';

const typeVariants: readonly TypeVariant[] = [
  'displayLarge',
  'displayMedium',
  'displaySmall',
  'titleLarge',
  'titleMedium',
  'bodyLarge',
  'bodyMedium',
  'bodySmall',
  'labelLarge',
  'labelMedium',
  'labelSmall',
];

const noop = () => undefined;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.md }}>
      <Text variant="titleLarge" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Row({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space.sm }}
    >
      {children}
    </View>
  );
}

function GalleryBody({
  scheme,
  onSchemeChange,
}: {
  scheme: ColorScheme;
  onSchemeChange: (next: ColorScheme) => void;
}) {
  const theme = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedKind, setSelectedKind] = useState<string | null>('meal');
  const [bannerVisible, setBannerVisible] = useState(true);
  const [text, setText] = useState('');

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <ScrollView
        contentContainerStyle={{
          padding: theme.space.lg,
          paddingBottom: theme.space.xxxl,
          gap: theme.space.xl,
        }}
      >
        <Section title="Theme">
          <Row>
            <Chip
              label="Light"
              selected={scheme === 'light'}
              onPress={() => onSchemeChange('light')}
            />
            <Chip
              label="Dark"
              selected={scheme === 'dark'}
              onPress={() => onSchemeChange('dark')}
            />
          </Row>
        </Section>

        <Section title="Text">
          {typeVariants.map((variant) => (
            <Text key={variant} variant={variant}>
              {variant} - Budapest, 08:30
            </Text>
          ))}
          <Text variant="bodyMedium" tone="textMuted">
            Muted tone
          </Text>
          <Text variant="bodyMedium" tone="danger">
            Danger tone
          </Text>
        </Section>

        <Section title="Button">
          <Button label="Primary" onPress={noop} />
          <Button label="Secondary" variant="secondary" onPress={noop} />
          <Button label="Ghost" variant="ghost" onPress={noop} />
          <Button label="Disabled" onPress={noop} disabled />
          <Button label="Saving" onPress={noop} loading />
        </Section>

        <Section title="IconButton">
          <Row>
            <IconButton icon={Plus} label="Add" onPress={noop} />
            <IconButton icon={Settings} label="Settings, disabled" onPress={noop} disabled />
          </Row>
        </Section>

        <Section title="TextField">
          <TextField label="Default" placeholder="Trip name" value={text} onChangeText={setText} />
          <TextField label="Focus me" placeholder="Tap to see the focus state" />
          <TextField
            label="With error"
            value="x"
            error="Give the trip a name of at least 2 letters."
          />
          <TextField label="Disabled" value="Locked" disabled />
        </Section>

        <Section title="Card">
          <Card>
            <Text variant="bodyMedium">Default card</Text>
          </Card>
          <Card onPress={noop} accessibilityLabel="Pressable card">
            <Text variant="bodyMedium">Press me to see feedback</Text>
          </Card>
          <Card elevated>
            <Text variant="bodyMedium">Elevated card</Text>
          </Card>
        </Section>

        <Section title="ListRow">
          <Card>
            <ListRow title="Title only" />
            <Divider />
            <ListRow title="With icon" icon={MapPin} onPress={noop} />
            <Divider />
            <ListRow
              title="Hotel Central"
              subtitle="Check in 14:00, 3 nights"
              icon={BedDouble}
              onPress={noop}
            />
          </Card>
        </Section>

        <Section title="EmptyState">
          <EmptyState
            icon={Inbox}
            title="No plans yet"
            description="Add a place or a meal to start this day."
            action={{ label: 'Add something', onPress: noop }}
          />
        </Section>

        <Section title="ErrorState">
          <ErrorState
            message="We could not load this trip. Your saved data is safe."
            onRetry={noop}
          />
        </Section>

        <Section title="Skeleton">
          <Skeleton shape="rect" height={80} />
          <Row>
            <Skeleton shape="circle" size={48} />
            <View style={{ flex: 1 }}>
              <Skeleton shape="text" lines={2} />
            </View>
          </Row>
          <Skeleton shape="text" lines={3} />
        </Section>

        <Section title="Banner">
          {bannerVisible ? (
            <Banner
              variant="info"
              message="Dismissible info message"
              onDismiss={() => setBannerVisible(false)}
            />
          ) : (
            <Button
              label="Show dismissed banner"
              variant="secondary"
              onPress={() => setBannerVisible(true)}
            />
          )}
          <Banner variant="warning" message="This flight lands the next day." />
          <Banner variant="error" message="Sync failed for 2 changes." />
          <Banner variant="offline" message="You are offline. 3 changes are waiting." />
        </Section>

        <Section title="Chip">
          <Row>
            {itemKinds.map((kind) => (
              <Chip
                key={kind}
                kind={kind}
                label={kind}
                selected={selectedKind === kind}
                onPress={() => setSelectedKind(selectedKind === kind ? null : kind)}
              />
            ))}
          </Row>
          <Row>
            <Chip kind="meal" label="Static meal" />
            <Chip label="Plain" />
          </Row>
        </Section>

        <Section title="Divider">
          <Divider />
        </Section>

        <Section title="Sheet">
          <Button label="Open sheet" variant="secondary" onPress={() => setSheetOpen(true)} />
        </Section>
      </ScrollView>
      <Sheet visible={sheetOpen} onDismiss={() => setSheetOpen(false)} title="Sheet title">
        <Text variant="bodyMedium">Sheet content follows the active theme.</Text>
        <Button label="Close" onPress={() => setSheetOpen(false)} />
      </Sheet>
    </View>
  );
}

export default function GalleryScreen() {
  const outer = useTheme();
  const [scheme, setScheme] = useState<ColorScheme>(outer.scheme);

  return (
    <ThemeProvider scheme={scheme}>
      <GalleryBody scheme={scheme} onSchemeChange={setScheme} />
    </ThemeProvider>
  );
}
