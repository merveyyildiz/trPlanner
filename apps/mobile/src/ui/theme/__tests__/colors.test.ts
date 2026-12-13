import {
  darkColors,
  itemKinds,
  kindColorKey,
  kindIconColorKey,
  lightColors,
  withOpacity,
} from '../colors';

function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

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

describe('meal icon colour', () => {
  it('keeps the tint token but draws icons and text with the stronger one', () => {
    expect(kindColorKey('meal')).toBe('kindMeal');
    expect(kindIconColorKey('meal')).toBe('kindMealStrong');
    expect(lightColors.kindMealStrong).toBe('#B85F1C');
    expect(darkColors.kindMealStrong).toBe('#F0A060');
  });

  it('uses the plain kind colour for every other kind', () => {
    for (const kind of itemKinds.filter((value) => value !== 'meal')) {
      expect(kindIconColorKey(kind)).toBe(kindColorKey(kind));
    }
  });

  it('reaches 3:1 for icons on white, which the tint colour does not', () => {
    expect(contrast(lightColors.kindMeal, '#FFFFFF')).toBeLessThan(3);
    expect(contrast(lightColors.kindMealStrong, '#FFFFFF')).toBeGreaterThanOrEqual(3);
  });

  it('reaches 3:1 for icons on every dark surface with the dark-theme value', () => {
    for (const surface of [darkColors.bg, darkColors.surface, darkColors.surfaceRaised]) {
      expect(contrast(darkColors.kindMealStrong, surface)).toBeGreaterThanOrEqual(3);
    }
  });
});
