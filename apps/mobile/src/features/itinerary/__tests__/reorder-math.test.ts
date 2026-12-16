import {
  autoScrollStep,
  identityOrder,
  layoutTops,
  moveInOrder,
  moveItem,
  targetPosition,
} from '../reorder-math';

describe('moveItem', () => {
  it('moves down, up and to the same place', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
  });

  it('does not mutate its input and ignores an unknown source index', () => {
    const data = ['a', 'b'];
    moveItem(data, 0, 1);
    expect(data).toEqual(['a', 'b']);
    expect(moveItem(data, 5, 0)).toEqual(['a', 'b']);
  });
});

describe('layoutTops', () => {
  it('stacks variable heights in display order, indexed by original index', () => {
    const heights = [50, 100, 70];
    expect(layoutTops(identityOrder(3), heights)).toEqual([0, 50, 150]);
    // Original row 2 shown first: it sits at 0, row 0 at 70, row 1 at 120.
    expect(layoutTops([2, 0, 1], heights)).toEqual([70, 120, 0]);
  });

  it('handles an empty list', () => {
    expect(layoutTops([], [])).toEqual([]);
  });
});

describe('targetPosition', () => {
  const heights = [50, 100, 70, 60];
  const order = identityOrder(4);

  it('stays put while the centre is still inside its own slot', () => {
    expect(targetPosition(order, heights, 1, 50)).toBe(1);
  });

  it('goes to the top when dragged above every centre', () => {
    expect(targetPosition(order, heights, 3, -100)).toBe(0);
  });

  it('goes to the end when dragged below every centre', () => {
    expect(targetPosition(order, heights, 0, 1000)).toBe(3);
  });

  it('swaps only once the centre passes a neighbour centre (variable heights)', () => {
    // Row 0 (50 tall) dragged: centre must pass row 1's centre at 50 + 50 = 100 to move below it.
    expect(targetPosition(order, heights, 0, 74)).toBe(0); // centre 99
    expect(targetPosition(order, heights, 0, 76)).toBe(1); // centre 101
  });
});

describe('moveInOrder', () => {
  it('moves an original index to a display position', () => {
    expect(moveInOrder([0, 1, 2, 3], 0, 2)).toEqual([1, 2, 0, 3]);
    expect(moveInOrder([1, 2, 0, 3], 3, 0)).toEqual([3, 1, 2, 0]);
  });
});

describe('autoScrollStep', () => {
  it('is zero away from the edges and signed near them', () => {
    expect(autoScrollStep(300, 600, 64, 14)).toBe(0);
    expect(autoScrollStep(0, 600, 64, 14)).toBe(-14);
    expect(autoScrollStep(32, 600, 64, 14)).toBe(-7);
    expect(autoScrollStep(600, 600, 64, 14)).toBe(14);
  });
});
