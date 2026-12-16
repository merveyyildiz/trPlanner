import { coverExtension, coverFileName, isImageMime, parseCoverFileName } from '../cover-names';

describe('cover names', () => {
  const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

  it('round-trips a trip id that contains dashes', () => {
    const name = coverFileName(id, 1765900000000, 'png');
    expect(parseCoverFileName(name)).toEqual({ tripId: id, stamp: 1765900000000 });
  });

  it('ignores files that are not covers', () => {
    expect(parseCoverFileName('notes.txt')).toBeNull();
    expect(parseCoverFileName(`${id}.jpg`)).toBeNull();
  });

  it('takes the extension from the name, then the mime type, then jpg', () => {
    expect(coverExtension('Beach.PNG', 'image/jpeg')).toBe('png');
    expect(coverExtension('photo', 'image/webp')).toBe('webp');
    expect(coverExtension('photo.bin', null)).toBe('jpg');
  });

  it('accepts only image mime types', () => {
    expect(isImageMime('image/heic')).toBe(true);
    expect(isImageMime('application/pdf')).toBe(false);
    expect(isImageMime(null)).toBe(false);
  });
});
