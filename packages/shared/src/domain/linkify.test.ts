import { describe, expect, it } from 'vitest';
import { linkify, phoneToTel } from './linkify.js';

const types = (text: string) => linkify(text).map((s) => `${s.type}:${s.value}`);

describe('linkify', () => {
  it('returns one text segment for plain text and nothing for an empty string', () => {
    expect(linkify('Bring the charger')).toEqual([{ type: 'text', value: 'Bring the charger' }]);
    expect(linkify('')).toEqual([]);
  });

  it('detects http and https URLs and keeps surrounding text', () => {
    expect(types('Book at https://example.com/a?b=1 today')).toEqual([
      'text:Book at ',
      'url:https://example.com/a?b=1',
      'text: today',
    ]);
    expect(types('http://old.example.org')).toEqual(['url:http://old.example.org']);
  });

  it('drops sentence punctuation and unbalanced brackets from a URL', () => {
    expect(types('see https://example.com/x.')).toEqual([
      'text:see ',
      'url:https://example.com/x',
      'text:.',
    ]);
    expect(types('(https://example.com/x)')).toEqual([
      'text:(',
      'url:https://example.com/x',
      'text:)',
    ]);
    expect(types('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual([
      'url:https://en.wikipedia.org/wiki/Foo_(bar)',
    ]);
  });

  it('ignores a bare scheme and other schemes', () => {
    expect(linkify('https://')).toEqual([{ type: 'text', value: 'https://' }]);
    expect(types('ftp://example.com')).toEqual(['text:ftp://example.com']);
  });

  it('detects Turkish and international phone numbers', () => {
    expect(types('Call +90 212 123 45 67.')).toEqual([
      'text:Call ',
      'phone:+90 212 123 45 67',
      'text:.',
    ]);
    expect(types('0532 123 45 67')).toEqual(['phone:0532 123 45 67']);
    expect(types('05321234567')).toEqual(['phone:05321234567']);
    expect(types('Tel: (0212) 123 45 67')).toEqual(['text:Tel: ', 'phone:(0212) 123 45 67']);
    expect(types('+36 1 234 5678')).toEqual(['phone:+36 1 234 5678']);
    expect(types('+905321234567')).toEqual(['phone:+905321234567']);
  });

  it.each([
    '2026-05-12',
    '2026-05-12 14:30',
    '12.05.2026',
    '12/05/2026 10:00',
    '14:30',
    '09:30 - 11:30',
    '112',
    '1234567',
    'TK1035',
    '123456789012',
    'Room 204, floor 3',
    'Total 1.250,00 TRY',
  ])('does not treat %j as a phone number', (text) => {
    expect(linkify(text).every((s) => s.type === 'text')).toBe(true);
  });

  it('does not take a phone number out of a URL', () => {
    expect(types('https://example.com/call/+90 212 123 45 67')).toEqual([
      'url:https://example.com/call/+90',
      'text: ',
      'phone:212 123 45 67',
    ]);
  });

  it('never changes the text', () => {
    const text = 'a https://x.io/y, b +90 532 123 45 67; c 2026-05-12 14:30 (0212) 555 11 22.\nend';
    expect(
      linkify(text)
        .map((s) => s.value)
        .join(''),
    ).toBe(text);
  });
});

describe('phoneToTel', () => {
  it('keeps a leading plus and strips formatting', () => {
    expect(phoneToTel('+90 (212) 123 45 67')).toBe('+902121234567');
    expect(phoneToTel('0532 123 45 67')).toBe('05321234567');
  });
});
