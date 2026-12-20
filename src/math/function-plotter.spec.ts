import { CoordinatePlane } from './coordinates';
import { FunctionPlotter } from './function-plotter';

describe('FunctionPlotter', () => {
  let plane: CoordinatePlane;

  beforeEach(() => {
    plane = new CoordinatePlane({ xRange: [-5, 5], yRange: [-5, 5] });
  });

  it('should generate valid SVG path for quadratic function f(x) = x^2', () => {
    const plotter = new FunctionPlotter({
      fn: (x) => x * x,
      domain: [-2, 2],
      samples: 20,
    });

    const result = plotter.generatePath(plane);
    expect(result.pathData).toMatch(/^M \d+(\.\d+)? \d+(\.\d+)? L/);
    expect(result.points.length).toBe(20);
  });

  it('should interpolate path length according to drawProgress', () => {
    const halfPlotter = new FunctionPlotter({
      fn: (x) => Math.sin(x),
      domain: [0, Math.PI * 2],
      samples: 50,
      drawProgress: 0.5,
    });

    const result = halfPlotter.generatePath(plane);
    expect(result.points.length).toBe(25);
  });
});

describe('FunctionPlotter.toPath', () => {
  let plane: CoordinatePlane;

  beforeEach(() => {
    plane = new CoordinatePlane({ xRange: [-5, 5], yRange: [-5, 5] });
  });

  it('returns one continuous subpath for a continuous function', () => {
    const plotter = new FunctionPlotter({ fn: (x) => Math.sin(x), domain: [-2, 2], samples: 40 });
    const path = plotter.toPath(plane);
    expect(path.isEmpty).toBe(false);
    expect(path.subpathCount).toBe(1);
    expect(path.segmentCount).toBe(39);
  });

  it('breaks at an asymptote instead of drawing a false vertical line', () => {
    const plotter = new FunctionPlotter({ fn: (x) => 1 / x, domain: [-5, 5], samples: 101 });
    expect(plotter.toPath(plane).subpathCount).toBeGreaterThan(1);
  });

  it('shortens with drawProgress', () => {
    const full = new FunctionPlotter({ fn: (x) => x, domain: [-2, 2], samples: 40 });
    const half = new FunctionPlotter({ fn: (x) => x, domain: [-2, 2], samples: 40, drawProgress: 0.5 });
    expect(half.toPath(plane).segmentCount).toBeLessThan(full.toPath(plane).segmentCount);
  });

  it('keeps out-of-range points when clamping is disabled', () => {
    const plotter = new FunctionPlotter({ fn: (x) => x * 4, domain: [-5, 5], samples: 20 });
    const clamped = plotter.toPath(plane);
    const unclamped = plotter.toPath(plane, { clampToPlane: false });
    expect(unclamped.pointCount).toBeGreaterThan(clamped.pointCount);
  });
});
