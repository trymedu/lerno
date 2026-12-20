import { Vector2 } from '../dot';
import { Axes } from './axes';

const make = (): Axes =>
  new Axes({
    xRange: [-5, 5],
    yRange: [-3, 3],
    frame: { x: 0, y: 0, width: 1000, height: 600 },
    padding: 50,
    xStep: 1,
    yStep: 1,
  });

describe('Axes', () => {
  it('maps the origin to the center of the plot area', () => {
    const axes = make();
    expect(axes.plotArea).toEqual({ x: 50, y: 50, width: 900, height: 500 });
    expect(axes.toScene(0, 0).toArray()).toEqual([500, 300]);
  });

  it('flips y because scenes grow downward', () => {
    const axes = make();
    const top = axes.toScene(0, 3);
    const bottom = axes.toScene(0, -3);
    expect(top.y).toBe(50);
    expect(bottom.y).toBe(550);
  });

  it('round-trips scene and math coordinates', () => {
    const axes = make();
    const scene = axes.toScene(2.5, -1.25);
    const back = axes.toCoords(scene);
    expect(back.x).toBeCloseTo(2.5, 6);
    expect(back.y).toBeCloseTo(-1.25, 6);
  });

  it('enumerates ticks aligned to the step', () => {
    const axes = make();
    expect(axes.ticks('x')).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
    expect(axes.ticks('y')).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    const even = new Axes({ xRange: [-5, 5], xStep: 2 });
    expect(even.ticks('x')).toEqual([-4, -2, 0, 2, 4]);
  });

  it('ignores a non-positive step', () => {
    expect(new Axes({ xStep: 0 }).ticks('x')).toEqual([]);
  });

  it('keeps the origin axis inside the frame', () => {
    const axes = make();
    const [xAxis, yAxis] = axes.axisLines();
    expect(xAxis.from.y).toBe(300);
    expect(xAxis.to.x).toBe(950);
    expect(yAxis.from.x).toBe(500);

    const shifted = new Axes({
      xRange: [1, 5],
      yRange: [1, 3],
      frame: { x: 0, y: 0, width: 1000, height: 600 },
      padding: 50,
    });
    const [shiftedX, shiftedY] = shifted.axisLines();
    expect(shiftedX.from.y).toBe(550);
    expect(shiftedY.from.x).toBe(50);
  });

  it('draws one grid line per visible tick', () => {
    const axes = make();
    const lines = axes.gridLines();
    expect(lines.filter((line) => line.kind === 'grid-x')).toHaveLength(11);
    expect(lines.filter((line) => line.kind === 'grid-y')).toHaveLength(7);
  });

  it('skips the origin when drawing tick marks', () => {
    const marks = make().tickMarks(4);
    expect(marks).toHaveLength(10 + 6);
    expect(marks.every((mark) => Math.abs(mark.from.y - mark.to.y) === 4 || Math.abs(mark.from.x - mark.to.x) === 4)).toBe(true);
  });

  it('plots a function inside the frame', () => {
    const axes = make();
    const path = axes.plotFunction((x) => x * x, { samples: 50 });
    expect(path.isEmpty).toBe(false);
    expect(path.subpathCount).toBe(1);
    const bounds = path.bounds;
    expect(bounds).not.toBeNull();
    expect(bounds!.minX).toBeGreaterThanOrEqual(50 - 1e-3);
    expect(bounds!.maxX).toBeLessThanOrEqual(950 + 1e-3);
    expect(bounds!.minY).toBeGreaterThanOrEqual(50 - 1e-3);
  });

  it('breaks the path at an asymptote instead of drawing a false vertical line', () => {
    const axes = make();
    const path = axes.plotFunction((x) => 1 / x, { samples: 101 });
    expect(path.subpathCount).toBe(2);
  });

  it('skips undefined samples without breaking the rest', () => {
    const axes = make();
    const path = axes.plotFunction((x) => (x < 0 ? NaN : x), { samples: 50 });
    expect(path.subpathCount).toBe(1);
  });

  it('honors a custom domain', () => {
    const axes = make();
    const path = axes.plotFunction((x) => x, { domain: [0, 2], samples: 10 });
    const bounds = path.bounds!;
    expect(bounds.minX).toBeCloseTo(axes.toScene(0, 0).x, 3);
    expect(bounds.maxX).toBeCloseTo(axes.toScene(2, 2).x, 3);
  });

  it('plots a parametric curve', () => {
    const axes = make();
    const circle = axes.plotParametric((t) => [2 * Math.cos(t), 2 * Math.sin(t)], { samples: 120 });
    expect(circle.subpathCount).toBe(1);
    const bounds = circle.bounds!;
    expect(bounds.maxX - bounds.minX).toBeCloseTo(360, 0);
    expect(bounds.maxY - bounds.minY).toBeCloseTo(333.33, 0);
  });

  it('drops parametric points outside the frame', () => {
    const axes = make();
    const path = axes.plotParametric((t) => [t * 10, t * 10], { tRange: [0, 1], samples: 20 });
    expect(path.isEmpty).toBe(false);
    expect(path.bounds!.maxX).toBeLessThanOrEqual(950 + 1e-3);
  });

  it('accepts vector points from toScene', () => {
    const axes = make();
    expect(axes.toScene(1, 1)).toBeInstanceOf(Vector2);
  });
});
