import { lernoTheme } from '../branding';
import { Vector2 } from '../dot';
import { Path } from '../kite/path';

/** Scene-space rectangle, in screen coordinates (x right, y down). */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AxesOptions {
  xRange?: [number, number];
  yRange?: [number, number];
  frame?: Frame;
  xStep?: number;
  yStep?: number;
  /** Inset from the frame so tick labels and arrows stay visible. */
  padding?: number;
}

export interface PlotOptions {
  domain?: [number, number];
  samples?: number;
  /** Largest vertical jump, in math units, before the curve is cut. Defaults to twice the y span. */
  breakThreshold?: number;
  /** How far outside the plot area a sample may go before it is dropped, as a fraction of its size. Defaults to 0. */
  clampFactor?: number;
}

export interface ParametricPlotOptions {
  tRange?: [number, number];
  samples?: number;
  breakThreshold?: number;
  clampFactor?: number;
}

/** A scene-space segment produced by the axis, grid, and tick helpers. */
export interface AxisSegment {
  from: Vector2;
  to: Vector2;
  kind: 'x' | 'y' | 'grid-x' | 'grid-y' | 'tick-x' | 'tick-y';
}

/**
 * Linear math-to-scene mapping with ticks and plotting.
 *
 * Unlike `CoordinatePlane`, which maps into a padded pixel canvas, `Axes` works
 * directly in scene units and returns `Path` geometry, so the same axes feed an
 * SVG display, a canvas video renderer, or a headless test.
 */
export class Axes {
  readonly xRange: [number, number];
  readonly yRange: [number, number];
  readonly frame: Frame;
  readonly xStep: number;
  readonly yStep: number;
  readonly padding: number;

  /**
   * Creates axes.
   * @param options - Ranges, target frame, tick steps, and padding.
   */
  constructor(options: AxesOptions = {}) {
    this.xRange = options.xRange ?? [-5, 5];
    this.yRange = options.yRange ?? [-3, 3];
    this.frame = options.frame ?? { x: 0, y: 0, width: lernoTheme.dimensions.width, height: lernoTheme.dimensions.height };
    this.xStep = options.xStep ?? 1;
    this.yStep = options.yStep ?? 1;
    this.padding = options.padding ?? 64;
  }

  /** The plot area after padding. */
  get plotArea(): Frame {
    const horizontal = Math.min(this.padding, this.frame.width / 2);
    const vertical = Math.min(this.padding, this.frame.height / 2);
    return {
      x: this.frame.x + horizontal,
      y: this.frame.y + vertical,
      width: Math.max(1, this.frame.width - horizontal * 2),
      height: Math.max(1, this.frame.height - vertical * 2),
    };
  }

  /**
   * Maps math coordinates to scene coordinates.
   * @param x - Math x.
   * @param y - Math y.
   * @returns The scene point, with y flipped because scenes grow downward.
   */
  toScene(x: number, y: number): Vector2 {
    const area = this.plotArea;
    const [xMin, xMax] = this.xRange;
    const [yMin, yMax] = this.yRange;
    const ratioX = xMax === xMin ? 0 : (x - xMin) / (xMax - xMin);
    const ratioY = yMax === yMin ? 0 : (y - yMin) / (yMax - yMin);
    return new Vector2(area.x + ratioX * area.width, area.y + area.height - ratioY * area.height);
  }

  /**
   * Maps a scene point back to math coordinates.
   * @param point - Scene point.
   * @returns Math coordinates; the inverse of `toScene`.
   */
  toCoords(point: Vector2): { x: number; y: number } {
    const area = this.plotArea;
    const [xMin, xMax] = this.xRange;
    const [yMin, yMax] = this.yRange;
    const ratioX = area.width === 0 ? 0 : (point.x - area.x) / area.width;
    const ratioY = area.height === 0 ? 0 : 1 - (point.y - area.y) / area.height;
    return { x: xMin + ratioX * (xMax - xMin), y: yMin + ratioY * (yMax - yMin) };
  }

  /** Scene position of the math origin, even when it lies outside the frame. */
  get origin(): Vector2 {
    return this.toScene(0, 0);
  }

  /**
   * Tick values along an axis, aligned to its step.
   * @param axis - Which axis to enumerate.
   * @returns Values from the first multiple of the step inside the range to the last.
   */
  ticks(axis: 'x' | 'y'): number[] {
    const [min, max] = axis === 'x' ? this.xRange : this.yRange;
    const step = axis === 'x' ? this.xStep : this.yStep;
    if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max)) return [];
    const values: number[] = [];
    const start = Math.ceil(min / step - 1e-9);
    const end = Math.floor(max / step + 1e-9);
    const limit = Math.min(end - start + 1, 2000);
    for (let index = 0; index < limit; index++) {
      const value = (start + index) * step;
      values.push(Math.abs(value) < step * 1e-9 ? 0 : Number(value.toFixed(10)));
    }
    return values;
  }

  /**
   * The two axis lines. An axis sits at zero when it is in range, otherwise on
   * the nearest edge of the plot area, so the axes stay visible for any range.
   * @returns Scene-space segments for the x and y axes.
   */
  axisLines(): AxisSegment[] {
    const area = this.plotArea;
    const origin = this.origin;
    const x = Math.min(Math.max(origin.x, area.x), area.x + area.width);
    const y = Math.min(Math.max(origin.y, area.y), area.y + area.height);
    return [
      { from: new Vector2(area.x, y), to: new Vector2(area.x + area.width, y), kind: 'x' },
      { from: new Vector2(x, area.y), to: new Vector2(x, area.y + area.height), kind: 'y' },
    ];
  }

  /**
   * Grid lines at every tick on both axes, spanning the plot area.
   * @returns Scene-space segments, x-grid first.
   */
  gridLines(): AxisSegment[] {
    const area = this.plotArea;
    const lines: AxisSegment[] = [];
    for (const value of this.ticks('x')) {
      const { x } = this.toScene(value, 0);
      if (x < area.x - 1e-6 || x > area.x + area.width + 1e-6) continue;
      lines.push({ from: new Vector2(x, area.y), to: new Vector2(x, area.y + area.height), kind: 'grid-x' });
    }
    for (const value of this.ticks('y')) {
      const { y } = this.toScene(0, value);
      if (y < area.y - 1e-6 || y > area.y + area.height + 1e-6) continue;
      lines.push({ from: new Vector2(area.x, y), to: new Vector2(area.x + area.width, y), kind: 'grid-y' });
    }
    return lines;
  }

  /**
   * Short tick marks on both axes, skipping the shared origin.
   * @param length - Mark length in scene units.
   * @returns Scene-space segments centered on each axis line.
   */
  tickMarks(length = 6): AxisSegment[] {
    const [xAxis, yAxis] = this.axisLines();
    const marks: AxisSegment[] = [];
    for (const value of this.ticks('x')) {
      if (value === 0) continue;
      const { x } = this.toScene(value, 0);
      marks.push({ from: new Vector2(x, xAxis.from.y - length / 2), to: new Vector2(x, xAxis.from.y + length / 2), kind: 'tick-x' });
    }
    for (const value of this.ticks('y')) {
      if (value === 0) continue;
      const { y } = this.toScene(0, value);
      marks.push({ from: new Vector2(yAxis.from.x - length / 2, y), to: new Vector2(yAxis.from.x + length / 2, y), kind: 'tick-y' });
    }
    return marks;
  }

  /**
   * Builds a predicate for points inside the plot area plus a margin.
   * @param factor - Margin as a fraction of the area size; 0 keeps points exactly inside.
   * @returns A test for scene points.
   */
  private visibleTest(factor: number): (point: Vector2) => boolean {
    const area = this.plotArea;
    const marginX = area.width * factor;
    const marginY = area.height * factor;
    const minX = area.x - marginX;
    const maxX = area.x + area.width + marginX;
    const minY = area.y - marginY;
    const maxY = area.y + area.height + marginY;
    return (point) => point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY;
  }

  /**
   * Samples a function into a path in scene coordinates.
   * The path breaks where the function is undefined or leaves the frame, so
   * asymptotes (1/x at zero) do not draw a false vertical line.
   * @param fn - Math function y = f(x).
   * @param options - Domain, sample count, and cut thresholds.
   * @returns The sampled path.
   */
  plotFunction(fn: (x: number) => number, options: PlotOptions = {}): Path {
    const domain = options.domain ?? this.xRange;
    const samples = Math.max(2, options.samples ?? 300);
    const span = this.yRange[1] - this.yRange[0];
    const breakThreshold = options.breakThreshold ?? span * 2;
    const inside = this.visibleTest(options.clampFactor ?? 0);

    const builder = Path.builder();
    let previous: number | null = null;
    const [xStart, xEnd] = domain;
    for (let index = 0; index < samples; index++) {
      const x = xStart + ((xEnd - xStart) * index) / (samples - 1);
      let y: number;
      try {
        y = fn(x);
      } catch {
        previous = null;
        continue;
      }
      if (!Number.isFinite(y)) {
        previous = null;
        continue;
      }
      const point = this.toScene(x, y);
      if (!inside(point)) {
        previous = null;
        continue;
      }
      const broke = previous !== null && Math.abs(y - previous) > breakThreshold;
      if (previous === null || broke) builder.moveTo(point.x, point.y);
      else builder.lineTo(point.x, point.y);
      previous = y;
    }
    return builder.build();
  }

  /**
   * Samples a parametric curve into a path in scene coordinates.
   * @param fn - Maps t to math coordinates.
   * @param options - Parameter range, sample count, and cut thresholds.
   * @returns The sampled path.
   */
  plotParametric(fn: (t: number) => readonly [number, number], options: ParametricPlotOptions = {}): Path {
    const [tStart, tEnd] = options.tRange ?? [0, Math.PI * 2];
    const samples = Math.max(2, options.samples ?? 300);
    const span = this.yRange[1] - this.yRange[0];
    const breakThreshold = options.breakThreshold ?? span * 2;
    const inside = this.visibleTest(options.clampFactor ?? 0);

    const builder = Path.builder();
    let previous: Vector2 | null = null;
    for (let index = 0; index < samples; index++) {
      const t = tStart + ((tEnd - tStart) * index) / (samples - 1);
      let point: readonly [number, number];
      try {
        point = fn(t);
      } catch {
        previous = null;
        continue;
      }
      const [x, y] = point;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        previous = null;
        continue;
      }
      const scene = this.toScene(x, y);
      if (!inside(scene)) {
        previous = null;
        continue;
      }
      const broke = previous !== null && scene.distance(previous) > Math.abs(breakThreshold) * 10;
      if (previous === null || broke) builder.moveTo(scene.x, scene.y);
      else builder.lineTo(scene.x, scene.y);
      previous = scene;
    }
    return builder.build();
  }
}
