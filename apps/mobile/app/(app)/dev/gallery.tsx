import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { BedDouble, Inbox, MapPin, Plus, Settings } from 'lucide-react-native';

import { arrivalRowFor, stayRowsForDay, type IsoDate } from '@trplanner/shared';

import { DerivedTimelineRow, StayBandStrip } from '@/features/itinerary/components/DerivedRow';
import { TimelineRow } from '@/features/itinerary/components/TimelineRow';
import { buildTransportRowModel } from '@/features/transport/transport-model';
import type { TransportDetail } from '@/features/transport/types';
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

// Transport rows (same-day, +1, westbound, -1) and the derived rows of Phase 7a.
const IST = 'Europe/Istanbul';
const BUD = 'Europe/Budapest';
function transportSample(
  id: string,
  item: Partial<ItineraryItem>,
  detail: Partial<TransportDetail>,
): { item: ItineraryItem; detail: TransportDetail } {
  return {
    item: sample(id, { kind: 'transport', ...item }),
    detail: {
      id,
      trip_id: 'gallery',
      mode: 'flight',
      carrier: null,
      number: null,
      from_name: null,
      to_name: null,
      from_code: null,
      to_code: null,
      terminal: null,
      gate: null,
      platform: null,
      coach: null,
      seat: null,
      travel_class: null,
      version: 1,
      server_seq: 1,
      created_at: STAMP,
      updated_at: STAMP,
      deleted_at: null,
      ...detail,
    },
  };
}
const GALLERY_TRANSPORT = [
  transportSample(
    't1',
    {
      title: 'Uçak · IST → BUD',
      start_local: '2026-05-01T22:30',
      start_tz: IST,
      end_local: '2026-05-02T00:40',
      end_tz: BUD,
      booking_ref: 'ABC123',
    },
    {
      carrier: 'Turkish Airlines',
      number: 'TK1035',
      from_code: 'IST',
      to_code: 'BUD',
      from_name: 'İstanbul Havalimanı',
      to_name: 'Budapeşte Ferenc Liszt',
      seat: '14C',
    },
  ),
  transportSample(
    't2',
    {
      title: 'Uçak · AKL → HNL',
      start_local: '2026-05-01T21:00',
      start_tz: 'Pacific/Auckland',
      end_local: '2026-05-01T08:00',
      end_tz: 'Pacific/Honolulu',
    },
    { from_code: 'AKL', to_code: 'HNL' },
  ),
  transportSample(
    't3',
    {
      title: 'Tren',
      start_local: '2026-05-01T07:15',
      start_tz: ROME,
      end_local: '2026-05-01T10:05',
      end_tz: ROME,
    },
    { mode: 'train', carrier: 'Trenitalia', number: 'FR 9611', seat: '12A' },
  ),
  transportSample('t4', { title: 'Feribot (saat belli değil)' }, { mode: 'ferry' }),
];

function GalleryDerived() {
  const theme = useTheme();
  const flight = GALLERY_TRANSPORT[0];
  const arrival = flight === undefined ? null : arrivalRowFor(flight.item, flight.detail);
  const stay = {
    id: 'stay-1',
    name: 'Hotel Astoria',
    timezone: BUD,
    check_in_date: '2026-05-02',
    check_in_time: '15:00',
    check_out_date: '2026-05-04',
    check_out_time: null,
  };
  const checkIn = stayRowsForDay([stay], '2026-05-02' as IsoDate);
  const between = stayRowsForDay([stay], '2026-05-03' as IsoDate);
  return (
    <View style={{ gap: theme.space.sm }}>
      {arrival === null ? null : (
        <DerivedTimelineRow
          row={arrival}
          extras={{ bookingRef: 'ABC123', address: null }}
          onPress={noop}
        />
      )}
      {checkIn.rows.map((row) => (
        <DerivedTimelineRow
          key={row.rowId}
          row={row}
          extras={{ bookingRef: 'HX42', address: 'Váci utca 12, Budapest' }}
          onPress={noop}
        />
      ))}
      {between.bands.map((band) => (
        <StayBandStrip key={band.stayId} band={band} onPress={noop} />
      ))}
    </View>
  );
}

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
      {GALLERY_TRANSPORT.map(({ item, detail }, index) => (
        <TimelineRow
          key={item.id}
          item={item}
          view={buildRowViews([item], ROME, 'day')[0] as RowView}
          transport={buildTransportRowModel(item, detail, ROME)}
          mode="day"
          isFirst={index === 0}
          isLast={index === GALLERY_TRANSPORT.length - 1}
          onPress={noop}
        />
      ))}
      <GalleryDerived />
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
