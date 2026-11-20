import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BedDouble, Inbox, MapPin, Plus, Settings } from 'lucide-react-native';

import { TimelineRow } from '@/features/itinerary/components/TimelineRow';
import type { ItineraryItem } from '@/features/itinerary/types';
import {
  buildRowViews,
  type RowView,
  type TimelineMode,
} from '@/features/itinerary/timeline-model';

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
  useToast,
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

// Sample rows covering every timeline variant: untimed, start only, start+end, start+duration,
// duration only, next-day end, other zone, overlap, gap, out-of-order, note, and an idea.
const ROME = 'Europe/Rome';
const STAMP = '2026-05-01T00:00:00.000Z';
function sample(id: string, extra: Partial<ItineraryItem>): ItineraryItem {
  return {
    id,
    trip_id: 'gallery',
    day_id: 'gallery-day',
    kind: 'activity',
    title: id,
    description: null,
    start_local: null,
    start_tz: null,
    end_local: null,
    end_tz: null,
    duration_minutes: null,
    location_text: null,
    cost_minor: null,
    cost_currency: null,
    booking_ref: null,
    booking_url: null,
    sort_key: id,
    version: 1,
    server_seq: 1,
    created_at: STAMP,
    updated_at: STAMP,
    deleted_at: null,
    ...extra,
  };
}
const at = (time: string) => ({ start_local: `2026-05-01T${time}`, start_tz: ROME });
const GALLERY_DAY: ItineraryItem[] = [
  sample('a1', {
    title: 'Kahvaltı (başlangıç + bitiş)',
    ...at('08:30'),
    end_local: '2026-05-01T09:30',
    end_tz: ROME,
  }),
  sample('a2', {
    title: 'Müze (başlangıç + süre)',
    ...at('10:00'),
    duration_minutes: 120,
    location_text: 'Musei Vaticani',
  }),
  sample('a3', {
    title: 'Öğle yemeği (çakışıyor)',
    kind: 'meal',
    ...at('11:00'),
    duration_minutes: 60,
    cost_minor: 4500,
    cost_currency: 'EUR',
  }),
  sample('a4', { title: 'Saatsiz not', kind: 'note', description: 'Biletleri yanına al.' }),
  sample('a5', { title: 'Sadece süre', duration_minutes: 90 }),
  sample('a6', { title: 'Yürüyüş (yalnızca başlangıç, boşluk öncesi)', ...at('16:00') }),
  sample('a7', { title: 'Paris saati ile', ...at('17:30'), start_tz: 'Europe/Paris' }),
  sample('a8', {
    title: 'Gece turu (ertesi gün biter)',
    ...at('23:00'),
    end_local: '2026-05-02T01:30',
    end_tz: ROME,
  }),
  sample('a9', { title: 'Sıra dışı saat', ...at('07:00') }),
];
const GALLERY_IDEAS: ItineraryItem[] = [
  sample('i1', {
    title: 'Fikir: Trastevere akşamı',
    day_id: null,
    ...at('20:00'),
    duration_minutes: 120,
  }),
];

function TimelineGallery() {
  const theme = useTheme();
  const render = (items: ItineraryItem[], mode: TimelineMode) => {
    const views = buildRowViews(items, ROME, mode);
    return items.map((item, index) => (
      <TimelineRow
        key={item.id}
        item={item}
        view={views[index] as RowView}
        mode={mode}
        isFirst={index === 0}
        isLast={index === items.length - 1}
        onPress={noop}
      />
    ));
  };
  return (
    <View style={{ gap: theme.space.sm }}>
      {render(GALLERY_DAY, 'day')}
      {render(GALLERY_IDEAS, 'ideas')}
    </View>
  );
}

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
  const toast = useToast();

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

        <Section title="Timeline rows">
          <TimelineGallery />
          <Button
            label="Show toast with undo"
            variant="secondary"
            onPress={() =>
              toast.show({
                message: 'Kolezyum turu taşındı · 2 May',
                action: { label: 'Geri al', onPress: noop },
              })
            }
          />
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
