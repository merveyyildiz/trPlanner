import { CITIES, type City, type IanaZone } from '@trplanner/shared';

import { makeItem } from '@/test-utils/itinerary-fixtures';

import {
  arrivalZone,
  choiceFromCity,
  emptyTransportValues,
  isFieldVisible,
  previewTransport,
  validateTransportForm,
  valuesFromTransport,
  zoneChoiceFor,
  TRANSPORT_FORM_MESSAGES,
  type TransportFormValues,
} from '../transport-form';
import { TRANSPORT_MESSAGES } from '../operations';
import type { TransportDetail } from '../types';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const IST = zoneChoiceFor('Europe/Istanbul' as IanaZone, []);
const BUD = zoneChoiceFor('Europe/Budapest' as IanaZone, []);

function base(extra: Partial<TransportFormValues> = {}): TransportFormValues {
  return {
    ...emptyTransportValues({ depDate: '2026-05-01', depPlace: IST, defaultCurrency: 'TRY' }),
    ...extra,
  };
}

describe('previewTransport', () => {
  it('defaults the arrival to the next day for a late flight and gives the real duration', () => {
    const preview = previewTransport(base({ depTime: '22:30', arrTime: '00:40', arrPlace: BUD }));
    expect(preview.offset).toBe(1);
    expect(preview.arrivalDate).toBe('2026-05-02');
    // 22:30 Istanbul (UTC+3) -> 00:40 Budapest (UTC+2) next day.
    expect(preview.minutes).toBe(190);
    expect(preview.invalidOrder).toBe(false);
    expect(preview.westbound).toBe(false);
  });

  it('keeps a user-chosen offset over the default', () => {
    const preview = previewTransport(
      base({ depTime: '22:30', arrTime: '00:40', arrPlace: BUD, arrOffset: 2 }),
    );
    expect(preview.offset).toBe(2);
    expect(preview.offsetChosen).toBe(true);
  });

  it('treats a westbound "arrives before it departs" time as valid when the instant is later', () => {
    const preview = previewTransport(
      base({
        depPlace: zoneChoiceFor('Pacific/Auckland', []),
        arrPlace: zoneChoiceFor('Pacific/Honolulu', []),
        depTime: '21:00',
        arrTime: '08:00',
      }),
    );
    expect(preview.offset).toBe(0);
    expect(preview.westbound).toBe(true);
    expect(preview.invalidOrder).toBe(false);
    expect(preview.minutes).toBe(9 * 60);
  });

  it('flags an arrival instant before the departure instant', () => {
    const preview = previewTransport(base({ depTime: '10:00', arrTime: '09:00', arrOffset: 0 }));
    expect(preview.invalidOrder).toBe(true);
  });

  it('supports -1 (eastbound across the date line)', () => {
    const preview = previewTransport(
      base({
        depPlace: zoneChoiceFor('Pacific/Honolulu', []),
        arrPlace: zoneChoiceFor('Pacific/Auckland', []),
        depTime: '08:00',
        arrTime: '21:00',
        arrOffset: -1,
      }),
    );
    // Honolulu 08:00 = 18:00Z; Auckland 21:00 the day before = 09:00Z the day before: invalid.
    expect(preview.arrivalDate).toBe('2026-04-30');
    expect(preview.invalidOrder).toBe(true);
  });

  it('has no duration until both times are valid', () => {
    expect(previewTransport(base({ depTime: '10:00' })).minutes).toBeNull();
    expect(previewTransport(base({ depTime: '1', arrTime: '12:00' })).minutes).toBeNull();
  });
});

describe('validateTransportForm', () => {
  it('accepts a form with only a mode (nothing else is required)', () => {
    const result = validateTransportForm(base());
    expect(result.errors).toEqual({});
    expect(result.input).toMatchObject({
      mode: 'flight',
      title: 'Uçak',
      departureTime: null,
      arrivalTime: null,
    });
  });

  it('rejects an arrival time without a departure time', () => {
    const { errors } = validateTransportForm(base({ arrTime: '10:00' }));
    expect(errors.arrTime).toBe(TRANSPORT_MESSAGES.arrivalNeedsDeparture);
  });

  it('rejects malformed times with the shared message', () => {
    const { errors } = validateTransportForm(base({ depTime: '25:61' }));
    expect(errors.depTime).toBe(TRANSPORT_MESSAGES.badTime);
  });

  it('rejects an arrival before the departure with the shared message', () => {
    const { errors, input } = validateTransportForm(
      base({ depTime: '10:00', arrTime: '09:00', arrOffset: 0 }),
    );
    expect(errors.arrTime).toBe(TRANSPORT_MESSAGES.arrivalBeforeDeparture);
    expect(input).toBeNull();
  });

  it('validates the flight code as 3 letters and other codes as 2-8 letters or digits', () => {
    expect(validateTransportForm(base({ depCode: 'IS' })).errors.depCode).toBe(
      TRANSPORT_FORM_MESSAGES.iata,
    );
    expect(validateTransportForm(base({ depCode: 'IST' })).errors).toEqual({});
    expect(validateTransportForm(base({ mode: 'train', depCode: 'A' })).errors.depCode).toBe(
      TRANSPORT_FORM_MESSAGES.code,
    );
    expect(validateTransportForm(base({ mode: 'train', depCode: 'MI-C' })).errors.depCode).toBe(
      TRANSPORT_FORM_MESSAGES.code,
    );
    expect(validateTransportForm(base({ mode: 'train', depCode: 'MILC1' })).errors).toEqual({});
  });

  it('does not validate codes of a mode that has none', () => {
    expect(validateTransportForm(base({ mode: 'bus', depCode: 'x!' })).errors).toEqual({});
  });

  it('writes only the fields visible for the mode and leaves hidden ones unchanged', () => {
    const flight = validateTransportForm(
      base({ seat: '14C', coach: 'W3', terminal: '1', depCode: 'IST', arrCode: 'BUD' }),
    ).input;
    expect(flight).toMatchObject({ seat: '14C', terminal: '1', fromCode: 'IST', toCode: 'BUD' });
    expect(flight?.coach).toBeUndefined();

    const car = validateTransportForm(base({ mode: 'car', seat: '14C', depCode: 'IST' })).input;
    expect(car?.seat).toBeUndefined();
    expect(car?.fromCode).toBeUndefined();
  });

  it('composes the title from the route when the title is blank, and keeps a typed one', () => {
    expect(validateTransportForm(base({ depCode: 'IST', arrCode: 'BUD' })).input?.title).toBe(
      'Uçak · IST → BUD',
    );
    expect(validateTransportForm(base({ title: 'Eve dönüş' })).input?.title).toBe('Eve dönüş');
  });

  it('sends minor units for the cost and rejects an amount without a valid currency', () => {
    expect(
      validateTransportForm(base({ costAmount: '1250,50', costCurrency: 'EUR' })).input,
    ).toMatchObject({ costMinor: 125050, costCurrency: 'EUR' });
    expect(
      validateTransportForm(base({ costAmount: '10', costCurrency: '' })).errors.currency,
    ).toBeDefined();
  });

  it('takes the zone from the chosen cities and the arrival zone from the departure by default', () => {
    expect(validateTransportForm(base()).input).toMatchObject({
      departureTz: 'Europe/Istanbul',
      arrivalTz: 'Europe/Istanbul',
    });
    expect(validateTransportForm(base({ arrPlace: BUD })).input?.arrivalTz).toBe('Europe/Budapest');
  });
});

describe('isFieldVisible', () => {
  it('follows TRANSPORT_FIELDS_BY_MODE', () => {
    expect(isFieldVisible('flight', 'terminal')).toBe(true);
    expect(isFieldVisible('train', 'terminal')).toBe(false);
    expect(isFieldVisible('train', 'coach')).toBe(true);
    expect(isFieldVisible('bus', 'from_code')).toBe(false);
  });
});

describe('valuesFromTransport', () => {
  const detail = (extra: Partial<TransportDetail>): TransportDetail => ({
    id: 't',
    trip_id: 'trip-1',
    mode: 'flight',
    carrier: null,
    number: null,
    from_name: null,
    to_name: null,
    from_code: 'IST',
    to_code: 'BUD',
    terminal: null,
    gate: null,
    platform: null,
    coach: null,
    seat: null,
    travel_class: null,
    version: 1,
    server_seq: 1,
    created_at: '',
    updated_at: '',
    deleted_at: null,
    ...extra,
  });

  it('prefills the offset, zones and an automatic (blank) title', () => {
    const item = makeItem({
      id: 't',
      kind: 'transport',
      title: 'Uçak · IST → BUD',
      start_local: '2026-05-01T22:30',
      start_tz: 'Europe/Istanbul',
      end_local: '2026-05-02T00:40',
      end_tz: 'Europe/Budapest',
    });
    const values = valuesFromTransport({
      item,
      detail: detail({}),
      dayDate: '2026-05-01',
      dayZone: 'Europe/Istanbul',
      defaultCurrency: 'TRY',
      preferred: [],
    });
    expect(values).toMatchObject({
      mode: 'flight',
      depTime: '22:30',
      arrTime: '00:40',
      arrOffset: 1,
      title: '',
      depCode: 'IST',
    });
    expect(values.depPlace.zone).toBe('Europe/Istanbul');
    expect(values.arrPlace?.zone).toBe('Europe/Budapest');
  });

  it('keeps a custom title', () => {
    const item = makeItem({ id: 't', kind: 'transport', title: 'Eve dönüş' });
    const values = valuesFromTransport({
      item,
      detail: detail({}),
      dayDate: '2026-05-01',
      dayZone: 'Europe/Istanbul',
      defaultCurrency: 'TRY',
      preferred: [],
    });
    expect(values.title).toBe('Eve dönüş');
    expect(values.arrOffset).toBeNull();
  });

  const reopen = (
    names: Partial<TransportDetail>,
    zones: { start: string; end: string },
  ): TransportFormValues =>
    valuesFromTransport({
      item: makeItem({
        id: 't',
        kind: 'transport',
        title: 'Ulaşım',
        start_local: '2026-05-01T09:00',
        start_tz: zones.start,
        end_local: '2026-05-01T10:00',
        end_tz: zones.end,
      }),
      detail: detail({ from_code: null, to_code: null, ...names }),
      dayDate: '2026-05-01',
      dayZone: zones.start,
      defaultCurrency: 'TRY',
      preferred: [],
    });

  it('reopens a same-zone arrival city by its stored name (Istanbul to Ankara)', () => {
    const values = reopen(
      { from_name: 'İstanbul', to_name: 'Ankara' },
      { start: 'Europe/Istanbul', end: 'Europe/Istanbul' },
    );
    expect(values.depPlace.label).toBe('İstanbul');
    expect(values.arrPlace).toMatchObject({ label: 'Ankara', zone: 'Europe/Istanbul' });
  });

  it('reopens Frankfurt as Frankfurt, not as the first city of its zone', () => {
    const values = reopen(
      { from_name: 'İstanbul', to_name: 'Frankfurt' },
      { start: 'Europe/Istanbul', end: 'Europe/Berlin' },
    );
    expect(values.arrPlace).toMatchObject({ label: 'Frankfurt', zone: 'Europe/Berlin' });
  });

  it('falls back to the zone match when the stored name is not a city of that zone', () => {
    const values = reopen(
      { from_name: 'Havalimanı', to_name: 'Ankara' },
      { start: 'Europe/Istanbul', end: 'Europe/Berlin' },
    );
    expect(values.arrPlace?.zone).toBe('Europe/Berlin');
    expect(values.arrPlace?.label).not.toBe('Ankara');
  });

  it('keeps the arrival city when only the departure city changes', () => {
    const start = emptyTransportValues({
      depDate: '2026-01-10',
      depPlace: BUD,
      arrPlace: BUD,
      defaultCurrency: 'TRY',
    });
    const edited = { ...start, depPlace: IST, depTime: '22:30', arrTime: '23:10' };
    expect(arrivalZone(edited).zone).toBe('Europe/Budapest');
    expect(previewTransport(edited).minutes).toBe(160);
    expect(validateTransportForm(edited).input).toMatchObject({
      departureTz: 'Europe/Istanbul',
      arrivalTz: 'Europe/Budapest',
    });
  });

  it('stores the picked city name when the place name is left empty', () => {
    const ANK = choiceFromCity(CITIES.find((c) => c.name === 'Ankara') as City);
    const input = validateTransportForm(base({ depPlace: IST, arrPlace: ANK })).input;
    // A default (not picked) departure stores nothing; a picked arrival stores its city.
    expect(input?.fromName).toBeNull();
    expect(input?.toName).toBe('Ankara');
    const typed = validateTransportForm(base({ arrPlace: ANK, arrName: 'ESB' })).input;
    expect(typed?.toName).toBe('ESB');
  });
});
