import { alignTo, arrange, boundsOf, grid, nextTo, type PlacedBox } from './layout';

const box = (width: number, height: number): { width: number; height: number } => ({ width, height });

describe('arrange', () => {
  it('lays items out to the right and centers them on the cross axis', () => {
    const result = arrange([box(100, 50), box(100, 30)], { gap: 10 });
    expect(result.placements).toEqual([
      { x: 50, y: 25 },
      { x: 160, y: 25 },
    ]);
    expect(result.width).toBe(210);
    expect(result.height).toBe(50);
  });

  it('mirrors the order for left and up', () => {
    const left = arrange([box(100, 40), box(60, 40)], { direction: 'left', gap: 0 });
    expect(left.placements[0].x).toBe(110);
    expect(left.placements[1].x).toBe(30);

    const up = arrange([box(40, 100), box(40, 60)], { direction: 'up', gap: 0 });
    expect(up.placements[0].y).toBe(110);
    expect(up.placements[1].y).toBe(30);
  });

  it('stacks downward with start alignment', () => {
    const result = arrange([box(120, 20), box(80, 20)], { direction: 'down', gap: 4, align: 'start' });
    expect(result.placements).toEqual([
      { x: 60, y: 10 },
      { x: 40, y: 34 },
    ]);
    expect(result.width).toBe(120);
    expect(result.height).toBe(44);
  });

  it('returns an empty layout for no items', () => {
    expect(arrange([])).toEqual({ placements: [], width: 0, height: 0 });
  });
});

describe('grid', () => {
  it('uses the widest item per column and tallest per row', () => {
    const result = grid([box(100, 20), box(60, 20), box(40, 50), box(20, 10)], {
      columns: 2,
      gapX: 10,
      gapY: 5,
      align: 'start',
    });
    // Column widths: 100 and 60. Row heights: 20 and 50.
    expect(result.width).toBe(170);
    expect(result.height).toBe(75);
    expect(result.placements[0]).toEqual({ x: 50, y: 10 });
    expect(result.placements[1]).toEqual({ x: 140, y: 10 });
    expect(result.placements[2]).toEqual({ x: 20, y: 50 });
    expect(result.placements[3]).toEqual({ x: 120, y: 30 });
  });

  it('defaults to a square-ish column count', () => {
    const result = grid([box(10, 10), box(10, 10), box(10, 10), box(10, 10)]);
    expect(result.width).toBe(20);
    expect(result.height).toBe(20);
  });

  it('handles an empty list', () => {
    expect(grid([])).toEqual({ placements: [], width: 0, height: 0 });
  });
});

describe('nextTo', () => {
  const reference: PlacedBox = { x: 100, y: 100, width: 40, height: 20 };

  it('places a box to the right, vertically centered', () => {
    expect(nextTo(box(10, 10), reference, { gap: 5 })).toEqual({ x: 130, y: 100 });
  });

  it('places a box below, left aligned', () => {
    expect(nextTo(box(10, 10), reference, { direction: 'down', gap: 5, align: 'start' })).toEqual({
      x: 85,
      y: 120,
    });
  });

  it('places a box above and to the left', () => {
    expect(nextTo(box(10, 10), reference, { direction: 'up', gap: 2 }).y).toBe(83);
    expect(nextTo(box(10, 10), reference, { direction: 'left', gap: 2 }).x).toBe(73);
  });
});

describe('alignTo', () => {
  const reference: PlacedBox = { x: 100, y: 100, width: 40, height: 20 };

  it('matches each edge', () => {
    expect(alignTo(box(10, 10), reference, 'left')).toEqual({ x: 85, y: 100 });
    expect(alignTo(box(10, 10), reference, 'right')).toEqual({ x: 115, y: 100 });
    expect(alignTo(box(10, 10), reference, 'top')).toEqual({ x: 100, y: 95 });
    expect(alignTo(box(10, 10), reference, 'bottom')).toEqual({ x: 100, y: 105 });
    expect(alignTo(box(10, 10), reference, 'center')).toEqual({ x: 100, y: 100 });
  });
});

describe('boundsOf', () => {
  it('measures the union of placed boxes', () => {
    const items = [box(100, 50), box(20, 20)];
    const placements = [
      { x: 50, y: 25 },
      { x: 160, y: 25 },
    ];
    expect(boundsOf(items, placements)).toEqual({ minX: 0, minY: 0, maxX: 170, maxY: 50, width: 170, height: 50 });
  });

  it('returns zero bounds when sizes and placements disagree', () => {
    expect(boundsOf([box(10, 10)], []).width).toBe(0);
  });
});
