import { stripChipWidth } from '../strip-layout';

describe('stripChipWidth', () => {
  const gap = 8;

  it('shares the row between the chips of a short trip', () => {
    // Ideas + 3 days on a 328 pt row: four chips fill it exactly.
    expect(stripChipWidth(328, 4, gap)).toBe(76);
    expect(stripChipWidth(328, 3, gap)).toBe(104);
  });

  it('keeps the four-column size once there are more chips (the row scrolls)', () => {
    expect(stripChipWidth(328, 5, gap)).toBe(76);
    expect(stripChipWidth(328, 40, gap)).toBe(76);
  });

  it('never goes below the minimum on a narrow screen', () => {
    expect(stripChipWidth(240, 8, gap)).toBe(72);
  });

  it('never stretches past the maximum on a wide screen or with few chips', () => {
    expect(stripChipWidth(328, 2, gap)).toBe(128);
    expect(stripChipWidth(900, 4, gap)).toBe(128);
  });

  it('falls back to the minimum before the row is measured', () => {
    expect(stripChipWidth(0, 4, gap)).toBe(72);
  });
});
