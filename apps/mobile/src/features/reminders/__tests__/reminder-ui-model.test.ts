import { resolveReminderEvent, type ReminderEvent } from '@trplanner/shared';

import { classifyScheduled, skipReasonLabel } from '@/features/dev/notifications-debug/model';
import { makeItem } from '@/test-utils/itinerary-fixtures';
import { makeReminder, makeStay } from '@/test-utils/reminder-ui-fixtures';

import { pickReminderBanner, type BannerInputs } from '../banner-priority';
import { amountAndUnit, initialEditorState, offsetOf, parseCustomOffset } from '../editor-model';
import {
  buildReminderRow,
  countdownLabel,
  fireTimeInfo,
  ruleLabel,
  sortReminderRows,
} from '../format';
import {
  presetOrder,
  resolveSubject,
  suggestedOffsetFor,
  toastSuggestionFor,
  type ReminderSubject,
} from '../subject';

const IST = 'Europe/Istanbul';
const LA = 'America/Los_Angeles';

// Branded wall-clock types: tests state plain strings.
const ev = (local: string, tz: string): ReminderEvent => ({ local, tz }) as ReminderEvent;

const flight = (start_local: string): ReminderSubject => ({
  type: 'item',
  item: makeItem({ id: 'item-1', kind: 'transport', start_local, start_tz: IST }),
  transportMode: 'flight',
});

describe('fireTimeInfo (event zone first, device clock second)', () => {
  const event = ev('2099-05-14T10:15', IST);

  it('shows the fire time in the event zone and the device clock when it differs', () => {
    const info = fireTimeInfo(event, 180, LA);
    expect(info.local).toBe('2099-05-14T07:15');
    expect(info.line).toMatch(/^14 May Per 07:15 · .* saati$/);
    // 07:15 Istanbul (UTC+3) is 21:15 the day before in Los Angeles (UTC-7).
    expect(info.deviceLine).toBe('Senin saatinle 13 May 21:15');
    expect(info.zoneDiffers).toBe(true);
  });

  it('omits the zone label and the device line when both clocks agree', () => {
    const info = fireTimeInfo(event, 180, IST);
    expect(info.line).toBe('14 May Per 07:15');
    expect(info.deviceLine).toBeNull();
  });

  it('uses the same day format when only the clock differs', () => {
    const info = fireTimeInfo(ev('2099-05-14T20:00', IST), 0, 'Europe/London');
    expect(info.deviceLine).toBe('Senin saatinle 18:00');
  });

  it('counts 24 real hours for 1 gün across a DST change (the line shows the real time)', () => {
    // Europe/Berlin springs forward on 2099-03-29: 24 h before 12:00 is 13:00 the day before.
    const info = fireTimeInfo(ev('2099-03-29T12:00', 'Europe/Berlin'), 1440, 'UTC');
    expect(info.local).toBe('2099-03-28T11:00');
  });
});

describe('ruleLabel', () => {
  it.each([
    ['start', 180, false, '3 saat önce'],
    ['start', 0, false, 'Tam saatinde'],
    ['start', 135, false, '2 sa 15 dk önce'],
    ['start', 180, true, 'Kalkıştan 3 saat önce'],
    ['start', 0, true, 'Kalkış saatinde'],
    ['check_in', 1440, false, 'Giriş · 1 gün önce'],
    ['check_out', 30, false, 'Çıkış · 30 dk önce'],
    ['check_in', 0, false, 'Giriş saatinde'],
  ] as const)('%s %i transport=%s -> %s', (anchor, offset, transport, expected) => {
    expect(ruleLabel(anchor, offset, transport)).toBe(expected);
  });
});

describe('countdownLabel', () => {
  const now = Date.parse('2099-05-14T00:00:00Z');
  it('shows time left only within 24 hours', () => {
    expect(countdownLabel(now + 135 * 60_000, now)).toBe('2 sa 15 dk sonra');
    expect(countdownLabel(now + 25 * 3_600_000, now)).toBeNull();
    expect(countdownLabel(now - 1, now)).toBeNull();
  });
});

describe('reminder rows', () => {
  const nowMs = Date.parse('2099-05-10T00:00:00Z');
  const row = (subject: ReminderSubject, offset: number, id = 'r') =>
    buildReminderRow({
      reminder: makeReminder({ id, offset_minutes: offset }),
      resolved: resolveSubject(subject, 'start'),
      isTransport: true,
      nowMs,
      deviceZone: LA,
    });

  it('marks a reminder whose fire time passed as past, and names it in the spoken label', () => {
    const model = row(flight('2099-05-09T10:15'), 180);
    expect(model.status).toBe('past');
    expect(model.spoken).toContain('Geçmiş, bildirim gönderilmeyecek.');
  });

  it('keeps a reminder of an untimed event, flagged as no time', () => {
    const model = row({ type: 'item', item: makeItem({ id: 'item-1' }), transportMode: null }, 180);
    expect(model.status).toBe('no_time');
    expect(model.fireLine).toBeNull();
  });

  it('flags an item in Fikirler', () => {
    const model = row(
      {
        type: 'item',
        item: makeItem({
          id: 'item-1',
          day_id: null,
          start_local: '2099-05-14T10:00',
          start_tz: IST,
        }),
        transportMode: null,
      },
      60,
    );
    expect(model.status).toBe('idea');
  });

  it('composes the spoken row label with the zone sentence', () => {
    const model = row(flight('2099-05-14T10:15'), 180);
    expect(model.spoken).toMatch(
      /^Hatırlatma, kalkıştan 3 saat önce\. 14 Mayıs Perşembe 07:15, .* saati\. Senin saatinle 13 May 21:15\.$/,
    );
  });

  it('orders upcoming by fire time, then the rows that cannot ring, then the past', () => {
    const later = row(flight('2099-05-14T10:15'), 30, 'later');
    const sooner = row(flight('2099-05-14T10:15'), 180, 'sooner');
    const past = row(flight('2099-05-09T10:15'), 180, 'past');
    const none = row(
      { type: 'item', item: makeItem({ id: 'x' }), transportMode: null },
      60,
      'none',
    );
    expect(sortReminderRows([past, none, later, sooner]).map((r) => r.id)).toEqual([
      'sooner',
      'later',
      'none',
      'past',
    ]);
  });
});

describe('suggestions (a fixed table, ADR 0022)', () => {
  const now = new Date('2099-05-10T00:00:00Z');

  it('puts the suggested preset first', () => {
    expect(presetOrder(180)).toEqual([180, 1440, 60, 30]);
    expect(presetOrder(30)).toEqual([30, 1440, 180, 60]);
  });

  it('picks the offset by target and anchor', () => {
    expect(suggestedOffsetFor(flight('2099-05-14T10:15'), 'start')).toBe(180);
    const train: ReminderSubject = {
      type: 'item',
      item: makeItem({
        id: 't',
        kind: 'transport',
        start_local: '2099-05-14T10:15',
        start_tz: IST,
      }),
      transportMode: 'train',
    };
    expect(suggestedOffsetFor(train, 'start')).toBe(60);
    const meal: ReminderSubject = {
      type: 'item',
      item: makeItem({ id: 'm', kind: 'meal', start_local: '2099-05-14T19:30', start_tz: IST }),
      transportMode: null,
    };
    expect(suggestedOffsetFor(meal, 'start')).toBe(30);
    const stay: ReminderSubject = { type: 'stay', stay: makeStay() };
    expect(suggestedOffsetFor(stay, 'check_in')).toBe(180);
    expect(suggestedOffsetFor(stay, 'check_out')).toBe(60);
  });

  it('offers the toast action for a new timed flight and train, with the spec copy', () => {
    expect(toastSuggestionFor(flight('2099-05-14T10:15'), now)?.label).toBe(
      'Kalkıştan 3 saat önce hatırlat',
    );
    const train: ReminderSubject = {
      type: 'item',
      item: makeItem({
        id: 't',
        kind: 'transport',
        start_local: '2099-05-14T10:15',
        start_tz: IST,
      }),
      transportMode: 'train',
    };
    expect(toastSuggestionFor(train, now)?.label).toBe('Kalkıştan 1 saat önce hatırlat');
  });

  it('does not offer it when the suggested fire time has passed (a flight in 2 hours)', () => {
    const soon = new Date('2099-05-14T05:15:00Z'); // 08:15 Istanbul, flight at 10:15
    expect(toastSuggestionFor(flight('2099-05-14T10:15'), soon)).toBeNull();
  });

  it('never offers it for plain items or untimed transport', () => {
    const meal: ReminderSubject = {
      type: 'item',
      item: makeItem({ id: 'm', kind: 'meal', start_local: '2099-05-14T19:30', start_tz: IST }),
      transportMode: null,
    };
    expect(toastSuggestionFor(meal, now)).toBeNull();
    const untimed: ReminderSubject = {
      type: 'item',
      item: makeItem({ id: 'u', kind: 'transport' }),
      transportMode: 'flight',
    };
    expect(toastSuggestionFor(untimed, now)).toBeNull();
  });

  it('offers a stay its check-in, or only the check-out when that is the only time', () => {
    expect(toastSuggestionFor({ type: 'stay', stay: makeStay() }, now)?.label).toBe(
      'Girişten 3 saat önce hatırlat',
    );
    const onlyOut = makeStay({ check_in_time: null });
    expect(toastSuggestionFor({ type: 'stay', stay: onlyOut }, now)).toMatchObject({
      anchor: 'check_out',
      label: 'Çıkıştan 1 saat önce hatırlat',
    });
    const none = makeStay({ check_in_time: null, check_out_time: null });
    expect(toastSuggestionFor({ type: 'stay', stay: none }, now)).toBeNull();
  });
});

describe('editor model (offset only, 0 min - 7 days)', () => {
  it('parses whole numbers per unit and rejects out-of-range, decimals and empty', () => {
    expect(parseCustomOffset('90', 'dk')).toEqual({ ok: true, minutes: 90 });
    expect(parseCustomOffset('7', 'gün')).toEqual({ ok: true, minutes: 10080 });
    expect(parseCustomOffset('168', 'saat')).toEqual({ ok: true, minutes: 10080 });
    expect(parseCustomOffset('8', 'gün').ok).toBe(false);
    expect(parseCustomOffset('10081', 'dk').ok).toBe(false);
    expect(parseCustomOffset('1,5', 'saat').ok).toBe(false);
    expect(parseCustomOffset('', 'dk').ok).toBe(false);
  });

  it('opens an existing offset as a chip, or as custom in the largest whole unit', () => {
    expect(initialEditorState(180).choice).toEqual({ kind: 'chip', minutes: 180 });
    expect(initialEditorState(0).choice).toEqual({ kind: 'chip', minutes: 0 });
    expect(amountAndUnit(135)).toEqual({ amount: '135', unit: 'dk' });
    expect(amountAndUnit(2880)).toEqual({ amount: '2', unit: 'gün' });
    expect(amountAndUnit(120)).toEqual({ amount: '2', unit: 'saat' });
    expect(offsetOf(initialEditorState(135))).toEqual({ ok: true, minutes: 135 });
  });

  it('starts a new reminder on custom with nothing chosen for the user', () => {
    const state = initialEditorState(null);
    expect(state.choice).toEqual({ kind: 'custom' });
    expect(offsetOf(state).ok).toBe(false);
  });
});

describe('banner priority', () => {
  const base: BannerInputs = {
    permission: 'granted',
    exactAlarm: 'not_applicable',
    prePromptSeen: true,
    exactHintDismissed: false,
    engaged: true,
    anyRings: true,
    composing: false,
  };

  it('shows nothing before the user engages with reminders', () => {
    expect(pickReminderBanner({ ...base, permission: 'denied', engaged: false })).toBeNull();
  });

  it('orders web, denied, undetermined, exact', () => {
    expect(pickReminderBanner({ ...base, permission: 'unsupported' })).toBe('web');
    expect(pickReminderBanner({ ...base, permission: 'denied', exactAlarm: 'denied' })).toBe(
      'denied',
    );
    expect(pickReminderBanner({ ...base, permission: 'undetermined' })).toBe('undetermined');
    expect(pickReminderBanner({ ...base, exactAlarm: 'denied' })).toBe('exact');
  });

  it('never asks about permission before the pre-prompt was answered', () => {
    expect(
      pickReminderBanner({ ...base, permission: 'undetermined', prePromptSeen: false }),
    ).toBeNull();
  });

  it('hides the exact-alarm hint once dismissed, or when nothing rings and no panel is open', () => {
    expect(
      pickReminderBanner({ ...base, exactAlarm: 'denied', exactHintDismissed: true }),
    ).toBeNull();
    expect(pickReminderBanner({ ...base, exactAlarm: 'denied', anyRings: false })).toBeNull();
    expect(
      pickReminderBanner({ ...base, exactAlarm: 'denied', anyRings: false, composing: true }),
    ).toBe('exact');
  });
});

describe('notification debug model', () => {
  const row = (key: string) => ({
    key,
    reminder_id: 'r-1',
    trip_id: 't',
    fire_at: '2099-05-14T04:15:00.000Z',
    title: 'Uçuş',
    body: null,
    scheduled_at: '',
  });

  it('flags table rows missing in the OS and OS entries missing in the table', () => {
    const result = classifyScheduled([row('rem:a'), row('rem:b')], ['rem:a', 'rem:c']);
    expect(result.scheduled.map((r) => r.flag)).toEqual([null, "OS'ta yok"]);
    expect(result.unknownToTable).toEqual(['rem:c']);
  });

  it('labels the skip reasons, including the limit that only this screen shows', () => {
    expect(skipReasonLabel('over_limit')).toBe('limit dışı');
    expect(skipReasonLabel('past')).toBe('geçmiş');
    expect(skipReasonLabel('no_time')).toBe('saat yok');
    expect(skipReasonLabel('idea')).toBe('fikirlerde');
  });
});

describe('resolveReminderEvent through the subject', () => {
  it('reads a stay anchor from its own date, time and zone', () => {
    const resolved = resolveSubject({ type: 'stay', stay: makeStay() }, 'check_out');
    expect(resolved).toEqual({
      ok: true,
      event: { local: '2099-05-14T11:00', tz: 'Europe/Budapest' },
    });
    expect(resolveReminderEvent({ type: 'item', item: makeItem({ id: 'x' }) }, 'start').ok).toBe(
      false,
    );
  });
});
