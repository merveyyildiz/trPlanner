import { describe, expect, it } from 'vitest';
import { isIanaZone } from '../branded-types.js';
import { CITIES, findCityById, foldSearchText, searchCities } from './cities.js';

describe('city list', () => {
  it('has a few hundred cities', () => {
    expect(CITIES.length).toBeGreaterThanOrEqual(300);
    expect(CITIES.length).toBeLessThanOrEqual(600);
  });

  it('uses a valid IANA zone for every city', () => {
    const invalid = CITIES.filter((city) => !isIanaZone(city.timezone)).map((c) => c.id);
    expect(invalid).toEqual([]);
  });

  it('uses canonical Region/City zones (no abbreviations or offsets)', () => {
    const nonCanonical = CITIES.filter(
      (city) => !/^[A-Z][A-Za-z_-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(city.timezone),
    );
    expect(nonCanonical.map((c) => c.id)).toEqual([]);
  });

  it('has unique ids, non-empty names and ISO-style country codes', () => {
    const ids = CITIES.map((city) => city.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const city of CITIES) {
      expect(city.name.length).toBeGreaterThan(0);
      expect(city.nameEn.length).toBeGreaterThan(0);
      expect(city.countryCode).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('covers all 81 Turkish provinces in Europe/Istanbul', () => {
    const turkish = CITIES.filter((city) => city.countryCode === 'TR');
    expect(turkish.length).toBeGreaterThanOrEqual(81);
    expect(new Set(turkish.map((city) => city.timezone))).toEqual(new Set(['Europe/Istanbul']));
    for (const name of ['Ankara', 'Trabzon', 'Van', 'Hatay', 'Şanlıurfa', 'Zonguldak', 'Kars']) {
      expect(searchCities(name, 1)[0]?.countryCode).toBe('TR');
    }
  });

  it('has the traveller staples with their zones', () => {
    expect(searchCities('Tokyo', 1)[0]).toMatchObject({
      timezone: 'Asia/Tokyo',
      countryCode: 'JP',
    });
    expect(searchCities('Roma', 1)[0]).toMatchObject({
      timezone: 'Europe/Rome',
      countryCode: 'IT',
    });
    expect(searchCities('Paris', 1)[0]).toMatchObject({ timezone: 'Europe/Paris' });
    expect(searchCities('Katmandu', 1)[0]).toMatchObject({ timezone: 'Asia/Kathmandu' });
    expect(searchCities('New York', 1)[0]).toMatchObject({ timezone: 'America/New_York' });
  });

  it('looks a city up by id', () => {
    const rome = searchCities('Roma', 1)[0];
    expect(rome && findCityById(rome.id)).toEqual(rome);
    expect(findCityById('xx-nowhere')).toBeUndefined();
  });
});

describe('foldSearchText', () => {
  it('folds Turkish dotted/dotless I and diacritics', () => {
    expect(foldSearchText('İSTANBUL')).toBe('istanbul');
    expect(foldSearchText('Istanbul')).toBe('istanbul');
    expect(foldSearchText('ıstanbul')).toBe('istanbul');
    expect(foldSearchText('Şanlıurfa')).toBe('sanliurfa');
    expect(foldSearchText('Çanakkale')).toBe('canakkale');
    expect(foldSearchText('Zürich')).toBe('zurich');
    expect(foldSearchText('Tromsø')).toBe('tromso');
  });
});

describe('searchCities', () => {
  it('finds İstanbul with any casing, dotted or not', () => {
    for (const query of ['istanbul', 'İSTANBUL', 'Istanbul', 'ISTANBUL', 'ıstanbul']) {
      expect(searchCities(query, 1)[0]).toMatchObject({
        name: 'İstanbul',
        timezone: 'Europe/Istanbul',
      });
    }
  });

  it('finds Rome by its English or Turkish name', () => {
    expect(searchCities('rome', 1)[0]).toMatchObject({ name: 'Roma', nameEn: 'Rome' });
    expect(searchCities('roma', 1)[0]).toMatchObject({ name: 'Roma' });
  });

  it('is diacritic-insensitive in both directions', () => {
    expect(searchCities('sanliurfa', 1)[0]?.name).toBe('Şanlıurfa');
    expect(searchCities('Şanlıurfa', 1)[0]?.name).toBe('Şanlıurfa');
    expect(searchCities('munih', 1)[0]?.nameEn).toBe('Munich');
    expect(searchCities('zurich', 1)[0]?.name).toBe('Zürih');
  });

  it('ranks exact before prefix before substring and respects the limit', () => {
    const results = searchCities('ist', 3);
    expect(results.length).toBeLessThanOrEqual(3);
    expect(results[0]?.name).toBe('İstanbul');
    expect(searchCities('a', 5)).toHaveLength(5);
  });

  it('matches later words of a multi-word name', () => {
    expect(searchCities('aires', 1)[0]?.name).toBe('Buenos Aires');
  });

  it('returns nothing for an empty or unmatched query', () => {
    expect(searchCities('', 5)).toEqual([]);
    expect(searchCities('   ', 5)).toEqual([]);
    expect(searchCities('zzzzqqq', 5)).toEqual([]);
    expect(searchCities('roma', 0)).toEqual([]);
  });
});
