import { Matrix3, Vector2, v2 } from '../dot';
import type { Bounds2, Shape } from './shape';

/**
 * Cubic Bézier path stored as flat point arrays.
 *
 * Every subpath is a `Float32Array` of interleaved x/y pairs in the layout
 * `[anchor, handle1, handle2, anchor, handle1, handle2, ...]`: one anchor is
 * shared between consecutive curves, so `n` curves hold `3n + 1` points. This is
 * the same layout Manim's `VMobject` uses, which is what makes point-wise
 * interpolation, alignment, and partial drawing possible between any two paths
 * regardless of the shapes they started from.
 *
 * Instances are immutable; every operation returns a new path. The SVG string is
 * only produced at the display boundary by {@link Path.toSVG}.
 */
export class Path {
  private readonly subpaths: readonly Float32Array[];
  private readonly closedFlags: readonly boolean[];

  /**
   * Wraps already flattened subpath point arrays.
   * @param subpaths - Interleaved x/y points; each subpath holds `3n + 1` points.
   * @param closed - Whether each subpath is closed; missing entries default to false.
   * @throws RangeError When a subpath is not a whole number of cubic curves.
   */
  constructor(subpaths: readonly Float32Array[] = [], closed: readonly boolean[] = []) {
    for (const subpath of subpaths) {
      if (subpath.length % 2 !== 0) {
        throw new RangeError('Path subpaths hold interleaved x/y pairs');
      }
      const points = subpath.length / 2;
      if (points > 0 && (points - 1) % 3 !== 0) {
        throw new RangeError('Path subpaths hold 3n + 1 points, one anchor plus three points per curve');
      }
    }
    this.subpaths = subpaths;
    this.closedFlags = subpaths.map((_, index) => closed[index] ?? false);
  }

  /**
   * Starts a path builder.
   * @returns A fresh builder with no subpaths.
   */
  static builder(): PathBuilder {
    return new PathBuilder();
  }

  /**
   * Converts a shape's SVG command list into cubic Bézier subpaths.
   * Lines and quadratic curves are elevated to cubics, so every subpath uses one
   * representation.
   * @param shape - Shape whose commands are read.
   * @returns The equivalent path.
   */
  static fromShape(shape: Shape): Path {
    const builder = Path.builder();
    for (const raw of shape.commandList) {
      const parts = raw.trim().split(/\s+/);
      const command = parts[0];
      const values = parts.slice(1).map(Number);
      if (command === 'M') builder.moveTo(values[0], values[1]);
      else if (command === 'L') builder.lineTo(values[0], values[1]);
      else if (command === 'Q') builder.quadraticCurveTo(values[0], values[1], values[2], values[3]);
      else if (command === 'C') builder.bezierCurveTo(values[0], values[1], values[2], values[3], values[4], values[5]);
      else if (command === 'Z') builder.close();
    }
    return builder.build();
  }

  /**
   * Rebuilds a path from plain JSON data.
   * @param data - Subpath point arrays and closed flags produced by {@link Path.toData}.
   * @returns The restored path.
   */
  static fromData(data: { subpaths: number[][]; closed?: boolean[] }): Path {
    return new Path(
      data.subpaths.map((points) => Float32Array.from(points)),
      data.closed ?? [],
    );
  }

  /**
   * Number of independent subpaths.
   */
  get subpathCount(): number {
    return this.subpaths.length;
  }

  /**
   * Total number of cubic curves across every subpath.
   */
  get segmentCount(): number {
    let total = 0;
    for (const subpath of this.subpaths) total += this.segmentsOf(subpath);
    return total;
  }

  /**
   * Total number of stored points, anchors and handles included.
   */
  get pointCount(): number {
    let total = 0;
    for (const subpath of this.subpaths) total += subpath.length / 2;
    return total;
  }

  /**
   * True when no subpath carries a curve.
   */
  get isEmpty(): boolean {
    return this.segmentCount === 0;
  }

  /**
   * Axis-aligned bounding box of every stored point.
   * Handles are included, so the box is conservative rather than tight for
   * strongly curved paths.
   * @returns The box in path units, or null for an empty path.
   */
  get bounds(): Bounds2 | null {
    if (this.isEmpty) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const subpath of this.subpaths) {
      for (let index = 0; index < subpath.length; index += 2) {
        const x = subpath[index];
        const y = subpath[index + 1];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    return { minX, minY, maxX, maxY };
  }

  /**
   * Approximate arc length, sampled per curve.
   */
  get length(): number {
    let total = 0;
    for (const subpath of this.subpaths) {
      const segments = this.segmentsOf(subpath);
      for (let index = 0; index < segments; index += 1) total += cubicLength(this.readCubic(subpath, index));
    }
    return total;
  }

  /**
   * Point at a fraction of the total arc length.
   * @param ratio - Position along the path; values outside zero to one are clamped.
   * @returns The point on the path.
   */
  pointAt(ratio: number): Vector2 {
    const located = this.locate(ratio);
    if (!located) return Vector2.ZERO;
    return cubicAt(located.cubic, located.t);
  }

  /**
   * Unit tangent at a fraction of the total arc length.
   * @param ratio - Position along the path; values outside zero to one are clamped.
   * @returns The direction of the path at that point, or the x unit when degenerate.
   */
  tangentAt(ratio: number): Vector2 {
    const located = this.locate(ratio);
    if (!located) return Vector2.X_UNIT;
    const delta = cubicDerivative(located.cubic, located.t);
    return delta.magnitude === 0 ? Vector2.X_UNIT : delta.normalized();
  }

  /**
   * Sub-path between two progress values, measured in curve units.
   *
   * Progress is distributed evenly over stored curves rather than arc length,
   * matching how Manim's partial drawing advances one Bézier at a time. A cut
   * result is open, which is what a drawing animation needs; the full range
   * returns the original path unchanged, closed flags included.
   * @param start - Start progress between zero and one. Defaults to zero.
   * @param end - End progress between zero and one. Defaults to one.
   * @returns The cut path; empty when end is not after start.
   */
  partial(start = 0, end = 1): Path {
    const from = Math.max(0, Math.min(1, start));
    const to = Math.max(0, Math.min(1, end));
    if (to <= from) return new Path();
    if (from === 0 && to === 1) return this;

    const total = this.segmentCount;
    if (total === 0) return new Path();

    const fromSegment = from * total;
    const toSegment = to * total;
    const subpaths: number[][] = [];
    let segmentIndex = 0;

    for (const subpath of this.subpaths) {
      const segments = this.segmentsOf(subpath);
      let current: number[] | null = null;
      for (let index = 0; index < segments; index += 1) {
        const segmentStart = segmentIndex;
        segmentIndex += 1;
        if (segmentIndex <= fromSegment || segmentStart >= toSegment) continue;

        const localStart = Math.max(0, fromSegment - segmentStart);
        const localEnd = Math.min(1, toSegment - segmentStart);
        if (localEnd <= localStart) continue;

        const cubic = this.readCubic(subpath, index);
        const outer = splitCubic(cubic, localEnd);
        const piece = localStart > 0 ? splitCubic(outer.left, localStart / localEnd).right : outer.left;

        if (!current) current = [piece[0], piece[1]];
        current.push(piece[2], piece[3], piece[4], piece[5], piece[6], piece[7]);
      }
      if (current && current.length >= 8) subpaths.push(current);
    }

    return new Path(
      subpaths.map((points) => Float32Array.from(points)),
      subpaths.map(() => false),
    );
  }

  /**
   * Applies an affine transform to every point.
   * @param matrix - Transform applied to anchors and handles alike.
   * @returns The transformed path.
   */
  transformed(matrix: Matrix3): Path {
    return new Path(
      this.subpaths.map((subpath) => {
        const out = new Float32Array(subpath.length);
        for (let index = 0; index < subpath.length; index += 2) {
          const x = subpath[index];
          const y = subpath[index + 1];
          out[index] = matrix.m00 * x + matrix.m01 * y + matrix.m02;
          out[index + 1] = matrix.m10 * x + matrix.m11 * y + matrix.m12;
        }
        return out;
      }),
      this.closedFlags,
    );
  }

  /**
   * Returns two paths with matching structure, ready for interpolation.
   *
   * When subpath counts differ, both paths are flattened into one subpath first.
   * Points are then inserted at the midpoint of the longest curve until both
   * sides hold the same number of points, which preserves each path's geometry
   * exactly.
   * @param other - Path to align with.
   * @returns This path and the other, both with equal point counts per subpath.
   */
  alignedWith(other: Path): [Path, Path] {
    if (this.isEmpty || other.isEmpty) {
      if (this.isEmpty && other.isEmpty) return [new Path(), new Path()];
      const target = (this.isEmpty ? other : this).flattened();
      const subpath = target.subpaths[0];
      const collapsed = new Float32Array(subpath.length);
      for (let index = 0; index < subpath.length; index += 2) {
        collapsed[index] = subpath[0];
        collapsed[index + 1] = subpath[1];
      }
      const point = new Path([collapsed], target.closedFlags);
      return this.isEmpty ? [point, target] : [target, point];
    }

    const sameStructure = this.subpaths.length === other.subpaths.length;
    const first = sameStructure ? this : this.flattened();
    const second = sameStructure ? other : other.flattened();

    const firstSubpaths: Float32Array[] = [];
    const secondSubpaths: Float32Array[] = [];
    const firstClosed: boolean[] = [];
    const secondClosed: boolean[] = [];

    for (let index = 0; index < first.subpaths.length; index += 1) {
      let a = ensureCurves(first.subpaths[index]);
      let b = ensureCurves(second.subpaths[index]);
      while (a.length < b.length) a = insertLongestPoint(a);
      while (b.length < a.length) b = insertLongestPoint(b);
      firstSubpaths.push(a);
      secondSubpaths.push(b);
      firstClosed.push(first.closedFlags[index]);
      secondClosed.push(second.closedFlags[index]);
    }

    return [new Path(firstSubpaths, firstClosed), new Path(secondSubpaths, secondClosed)];
  }

  /**
   * Linearly interpolates toward another path.
   * Both paths are aligned first, so shapes with different point counts morph
   * correctly.
   * @param other - Target path.
   * @param ratio - Blend factor; zero returns this path's geometry, one returns
   * other's. When the point counts differ, both sides are aligned first, so the
   * ratio-zero result keeps the geometry but may carry more points.
   * @returns The interpolated path.
   */
  interpolate(other: Path, ratio: number): Path {
    const [first, second] = this.alignedWith(other);
    return first.interpolateAligned(second, ratio);
  }

  /**
   * Interpolates between two paths that already share structure.
   * @param other - Target path; must have the same subpath and point counts.
   * @param ratio - Blend factor.
   * @returns The interpolated path.
   * @throws RangeError When the paths are not aligned.
   */
  interpolateAligned(other: Path, ratio: number): Path {
    if (this.subpaths.length !== other.subpaths.length) {
      throw new RangeError('interpolateAligned needs paths with the same subpath count');
    }
    const subpaths = this.subpaths.map((subpath, index) => {
      const target = other.subpaths[index];
      if (subpath.length !== target.length) {
        throw new RangeError('interpolateAligned needs paths with the same point count');
      }
      const out = new Float32Array(subpath.length);
      for (let point = 0; point < subpath.length; point += 1) {
        out[point] = subpath[point] + (target[point] - subpath[point]) * ratio;
      }
      return out;
    });
    const closed = this.closedFlags.map((flag, index) => (ratio < 0.5 ? flag : other.closedFlags[index]));
    return new Path(subpaths, closed);
  }

  /**
   * Warps every anchor and handle through a point function.
   * The result keeps the subpath structure, so it can still be aligned and
   * interpolated with the original.
   * @param mapper - Maps a point to its destination.
   * @returns The mapped path.
   */
  mapped(mapper: (point: Vector2) => Vector2): Path {
    return new Path(
      this.subpaths.map((subpath) => {
        const out = new Float32Array(subpath.length);
        for (let index = 0; index < subpath.length; index += 2) {
          const point = mapper(v2(subpath[index], subpath[index + 1]));
          out[index] = point.x;
          out[index + 1] = point.y;
        }
        return out;
      }),
      this.closedFlags,
    );
  }

  /**
   * Merges every subpath into one, preserving the raw point sequence.
   * Used as the fallback when two paths cannot be aligned per subpath.
   * @returns This path when it already has at most one subpath, otherwise one merged subpath.
   */
  flattened(): Path {
    if (this.subpaths.length <= 1) return this;
    const parts: number[] = [];
    for (const subpath of this.subpaths) {
      if (subpath.length < 2) continue;
      if (parts.length === 0) {
        parts.push(...subpath);
        continue;
      }
      const fromX = parts[parts.length - 2];
      const fromY = parts[parts.length - 1];
      const toX = subpath[0];
      const toY = subpath[1];
      parts.push(
        fromX + (toX - fromX) / 3,
        fromY + (toY - fromY) / 3,
        fromX + (2 * (toX - fromX)) / 3,
        fromY + (2 * (toY - fromY)) / 3,
        toX,
        toY,
      );
      for (let index = 2; index < subpath.length; index += 1) parts.push(subpath[index]);
    }
    return new Path([Float32Array.from(parts)], [this.closedFlags.some(Boolean)]);
  }

  /**
   * Renders the path as SVG path data.
   * This is the display boundary: the core never parses the string back.
   * @returns An SVG `d` attribute value.
   */
  toSVG(): string {
    const commands: string[] = [];
    this.subpaths.forEach((subpath, subpathIndex) => {
      const segments = this.segmentsOf(subpath);
      if (segments === 0) return;
      commands.push(`M ${subpath[0]} ${subpath[1]}`);
      for (let index = 0; index < segments; index += 1) {
        const offset = index * 6 + 2;
        commands.push(
          `C ${subpath[offset]} ${subpath[offset + 1]} ${subpath[offset + 2]} ${subpath[offset + 3]} ${subpath[offset + 4]} ${subpath[offset + 5]}`,
        );
      }
      if (this.closedFlags[subpathIndex]) commands.push('Z');
    });
    return commands.join(' ');
  }

  /**
   * Converts the path to plain JSON data.
   * @returns Point arrays and closed flags, safe to store in a document.
   */
  toData(): { subpaths: number[][]; closed: boolean[] } {
    return {
      subpaths: this.subpaths.map((subpath) => Array.from(subpath)),
      closed: [...this.closedFlags],
    };
  }

  /**
   * Compares two paths within a tolerance.
   * @param other - Path to compare against.
   * @param epsilon - Maximum absolute difference per coordinate. Defaults to zero.
   * @returns True when structure and every coordinate match.
   */
  equals(other: Path, epsilon = 0): boolean {
    if (this.subpaths.length !== other.subpaths.length) return false;
    for (let index = 0; index < this.subpaths.length; index += 1) {
      const a = this.subpaths[index];
      const b = other.subpaths[index];
      if (a.length !== b.length) return false;
      for (let point = 0; point < a.length; point += 1) {
        if (Math.abs(a[point] - b[point]) > epsilon) return false;
      }
      if (this.closedFlags[index] !== other.closedFlags[index]) return false;
    }
    return true;
  }

  private segmentsOf(subpath: Float32Array): number {
    return subpath.length === 0 ? 0 : (subpath.length / 2 - 1) / 3;
  }

  private readCubic(subpath: Float32Array, index: number): Cubic {
    const offset = index * 6;
    return [
      subpath[offset],
      subpath[offset + 1],
      subpath[offset + 2],
      subpath[offset + 3],
      subpath[offset + 4],
      subpath[offset + 5],
      subpath[offset + 6],
      subpath[offset + 7],
    ];
  }

  private locate(ratio: number): { cubic: Cubic; t: number } | null {
    const entries: { cubic: Cubic; length: number }[] = [];
    for (const subpath of this.subpaths) {
      const segments = this.segmentsOf(subpath);
      for (let index = 0; index < segments; index += 1) {
        const cubic = this.readCubic(subpath, index);
        entries.push({ cubic, length: cubicLength(cubic) });
      }
    }
    if (entries.length === 0) return null;

    const clamped = Math.max(0, Math.min(1, ratio));
    const total = entries.reduce((sum, entry) => sum + entry.length, 0);
    if (total === 0) return { cubic: entries[0].cubic, t: 0 };

    let target = clamped * total;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (target <= entry.length || index === entries.length - 1) {
        let low = 0;
        let high = 1;
        for (let step = 0; step < 24; step += 1) {
          const middle = (low + high) / 2;
          if (partialLength(entry.cubic, middle) < target) low = middle;
          else high = middle;
        }
        return { cubic: entry.cubic, t: (low + high) / 2 };
      }
      target -= entry.length;
    }
    return { cubic: entries[entries.length - 1].cubic, t: 1 };
  }
}

/**
 * Mutable accumulator that produces an immutable {@link Path}.
 * Chained drawing calls mirror the SVG path grammar and the existing Shape API.
 */
export class PathBuilder {
  private readonly subpaths: number[][] = [];
  private readonly closedFlags: boolean[] = [];
  private current: number[] | null = null;
  private currentClosed = false;
  private startX = 0;
  private startY = 0;

  /**
   * Starts a new subpath at a point, finishing the previous one.
   * @param x - Start x-coordinate.
   * @param y - Start y-coordinate.
   * @returns This builder, so calls can be chained.
   */
  moveTo(x: number, y: number): this {
    this.flush();
    this.current = [x, y];
    this.startX = x;
    this.startY = y;
    return this;
  }

  /**
   * Appends a straight segment, elevated to a cubic.
   * @param x - Target x-coordinate.
   * @param y - Target y-coordinate.
   * @returns This builder.
   */
  lineTo(x: number, y: number): this {
    if (!this.current) return this.moveTo(x, y);
    const points = this.current;
    const fromX = points[points.length - 2];
    const fromY = points[points.length - 1];
    points.push(fromX + (x - fromX) / 3, fromY + (y - fromY) / 3);
    points.push(fromX + (2 * (x - fromX)) / 3, fromY + (2 * (y - fromY)) / 3);
    points.push(x, y);
    return this;
  }

  /**
   * Appends a quadratic curve, elevated to a cubic.
   * @param cx - Control point x-coordinate.
   * @param cy - Control point y-coordinate.
   * @param x - End point x-coordinate.
   * @param y - End point y-coordinate.
   * @returns This builder.
   */
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
    if (!this.current) return this.moveTo(x, y);
    const points = this.current;
    const fromX = points[points.length - 2];
    const fromY = points[points.length - 1];
    points.push(fromX + (2 / 3) * (cx - fromX), fromY + (2 / 3) * (cy - fromY));
    points.push(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y));
    points.push(x, y);
    return this;
  }

  /**
   * Appends a cubic curve with explicit control points.
   * @param c1x - First control point x-coordinate.
   * @param c1y - First control point y-coordinate.
   * @param c2x - Second control point x-coordinate.
   * @param c2y - Second control point y-coordinate.
   * @param x - End point x-coordinate.
   * @param y - End point y-coordinate.
   * @returns This builder.
   */
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): this {
    if (!this.current) return this.moveTo(x, y);
    this.current.push(c1x, c1y, c2x, c2y, x, y);
    return this;
  }

  /**
   * Closes the current subpath back to its start and finishes it.
   * @returns This builder.
   */
  close(): this {
    if (!this.current) return this;
    const points = this.current;
    const lastX = points[points.length - 2];
    const lastY = points[points.length - 1];
    if (Math.abs(lastX - this.startX) > 1e-9 || Math.abs(lastY - this.startY) > 1e-9) {
      this.lineTo(this.startX, this.startY);
    }
    this.currentClosed = true;
    this.flush();
    return this;
  }

  /**
   * Finishes the current subpath and creates the immutable path.
   * Subpaths without a curve are dropped.
   * @returns The built path.
   */
  build(): Path {
    this.flush();
    return new Path(
      this.subpaths.map((points) => Float32Array.from(points)),
      [...this.closedFlags],
    );
  }

  private flush(): void {
    if (this.current && this.current.length >= 8) {
      this.subpaths.push(this.current);
      this.closedFlags.push(this.currentClosed);
    }
    this.current = null;
    this.currentClosed = false;
  }
}

/** One cubic curve as four interleaved points: anchor, handle, handle, anchor. */
type Cubic = [number, number, number, number, number, number, number, number];

function cubicAt(cubic: Cubic, t: number): Vector2 {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return v2(
    a * cubic[0] + b * cubic[2] + c * cubic[4] + d * cubic[6],
    a * cubic[1] + b * cubic[3] + c * cubic[5] + d * cubic[7],
  );
}

function cubicDerivative(cubic: Cubic, t: number): Vector2 {
  const mt = 1 - t;
  const a = 3 * mt * mt;
  const b = 6 * mt * t;
  const c = 3 * t * t;
  return v2(
    a * (cubic[2] - cubic[0]) + b * (cubic[4] - cubic[2]) + c * (cubic[6] - cubic[4]),
    a * (cubic[3] - cubic[1]) + b * (cubic[5] - cubic[3]) + c * (cubic[7] - cubic[5]),
  );
}

function splitCubic(cubic: Cubic, t: number): { left: Cubic; right: Cubic } {
  const lerpPoint = (ax: number, ay: number, bx: number, by: number): [number, number] => [ax + (bx - ax) * t, ay + (by - ay) * t];
  const [p01x, p01y] = lerpPoint(cubic[0], cubic[1], cubic[2], cubic[3]);
  const [p12x, p12y] = lerpPoint(cubic[2], cubic[3], cubic[4], cubic[5]);
  const [p23x, p23y] = lerpPoint(cubic[4], cubic[5], cubic[6], cubic[7]);
  const [p012x, p012y] = lerpPoint(p01x, p01y, p12x, p12y);
  const [p123x, p123y] = lerpPoint(p12x, p12y, p23x, p23y);
  const [px, py] = lerpPoint(p012x, p012y, p123x, p123y);
  return {
    left: [cubic[0], cubic[1], p01x, p01y, p012x, p012y, px, py],
    right: [px, py, p123x, p123y, p23x, p23y, cubic[6], cubic[7]],
  };
}

function partialLength(cubic: Cubic, t: number, samples = 16): number {
  let total = 0;
  let previous = cubicAt(cubic, 0);
  for (let index = 1; index <= samples; index += 1) {
    const next = cubicAt(cubic, (t * index) / samples);
    total += next.distance(previous);
    previous = next;
  }
  return total;
}

function cubicLength(cubic: Cubic, samples = 24): number {
  return partialLength(cubic, 1, samples);
}

function polygonLength(cubic: Cubic): number {
  const anchor = v2(cubic[0], cubic[1]);
  const first = v2(cubic[2], cubic[3]);
  const second = v2(cubic[4], cubic[5]);
  const end = v2(cubic[6], cubic[7]);
  return anchor.distance(first) + first.distance(second) + second.distance(end);
}

function ensureCurves(subpath: Float32Array): Float32Array {
  if (subpath.length >= 8) return subpath;
  const x = subpath.length >= 2 ? subpath[0] : 0;
  const y = subpath.length >= 2 ? subpath[1] : 0;
  return Float32Array.from([x, y, x, y, x, y, x, y]);
}

function insertLongestPoint(subpath: Float32Array): Float32Array {
  const segments = (subpath.length / 2 - 1) / 3;
  let longest = 0;
  let longestLength = -1;
  for (let index = 0; index < segments; index += 1) {
    const offset = index * 6;
    const cubic: Cubic = [
      subpath[offset],
      subpath[offset + 1],
      subpath[offset + 2],
      subpath[offset + 3],
      subpath[offset + 4],
      subpath[offset + 5],
      subpath[offset + 6],
      subpath[offset + 7],
    ];
    const length = polygonLength(cubic);
    if (length > longestLength) {
      longestLength = length;
      longest = index;
    }
  }

  const offset = longest * 6;
  const cubic: Cubic = [
    subpath[offset],
    subpath[offset + 1],
    subpath[offset + 2],
    subpath[offset + 3],
    subpath[offset + 4],
    subpath[offset + 5],
    subpath[offset + 6],
    subpath[offset + 7],
  ];
  const { left, right } = splitCubic(cubic, 0.5);

  const out = new Float32Array(subpath.length + 6);
  out.set(subpath.subarray(0, offset + 2), 0);
  out.set(left.slice(2), offset + 2);
  out.set(right.slice(2), offset + 8);
  out.set(subpath.subarray(offset + 8), offset + 14);
  return out;
}
