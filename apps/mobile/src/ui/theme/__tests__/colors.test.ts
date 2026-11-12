import { darkColors, itemKinds, kindColorKey, lightColors, withOpacity } from '../colors';

describe('withOpacity', () => {
  it('appends an alpha byte to a hex token', () => {
    expect(withOpacity('#E8843A', 0.15)).toBe('#E8843A26');
  });

  it('clamps out-of-range opacity', () => {
    expect(withOpacity('#000000', 2)).toBe('#000000ff');
    expect(withOpacity('#000000', -1)).toBe('#00000000');
  });
});

describe('kind colours', () => {
  it('maps every item kind to a token present in both themes', () => {
    for (const kind of itemKinds) {
      const key = kindColorKey(kind);
      expect(lightColors[key]).toBeDefined();
      expect(lightColors[key]).toBe(darkColors[key]);
    }
  });
});
