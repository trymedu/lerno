import type { RenderElement } from '../scenery/render';
import { alignTo, nextTo, type PlacedBox } from '../scenery/layout';
import { typesetMath, type MathLayout, type MathMetrics } from '../text/math-typeset';
import type { Axes } from './axes';

/** Tuning for `axesLabels`. Every field is optional. */
export interface AxesLabelOptions {
  /** Font size handed to the typesetter. Defaults to 16. */
  fontSize?: number;
  /** Distance between the axis line and the label box. Defaults to 6. */
  gap?: number;
  /** Whether to label the x axis. Defaults to true. */
  xLabels?: boolean;
  /** Whether to label the y axis. Defaults to true. */
  yLabels?: boolean;
  /** Whether to label the shared origin. Defaults to false. */
  includeZero?: boolean;
  /**
   * Alignment along the axis: `start` puts the label's leading edge on the
   * tick, `end` its trailing edge, and `middle` centers it. Defaults to `middle`.
   */
  anchor?: 'start' | 'middle' | 'end';
  /** Font metrics for the typesetter; defaults to `defaultMathMetrics`. */
  metrics?: MathMetrics;
}

/** One typeset axis label, positioned in scene space. */
export interface AxesLabel {
  /** The axis the label belongs to. */
  axis: 'x' | 'y';
  /** Tick value the label describes. */
  value: number;
  /** Plain text source of the label, `String(value)`. */
  text: string;
  /** Typeset runs and rules, relative to the label's baseline origin. */
  layout: MathLayout;
  /** Left edge of the label box in scene space. */
  x: number;
  /** Top edge of the label box in scene space. */
  y: number;
}

interface LabelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_FONT_SIZE = 16;
const DEFAULT_GAP = 6;

function overlaps(a: LabelRect, b: LabelRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function insideFrame(rect: LabelRect, frame: LabelRect): boolean {
  return (
    rect.x >= frame.x &&
    rect.y >= frame.y &&
    rect.x + rect.width <= frame.x + frame.width &&
    rect.y + rect.height <= frame.y + frame.height
  );
}

function anchorEdge(anchor: 'start' | 'middle' | 'end', axis: 'x' | 'y'): 'left' | 'right' | 'center' | 'top' | 'bottom' {
  if (axis === 'x') {
    if (anchor === 'start') return 'left';
    if (anchor === 'end') return 'right';
    return 'center';
  }
  if (anchor === 'start') return 'top';
  if (anchor === 'end') return 'bottom';
  return 'center';
}

/**
 * Typesets and places a label for every visible tick.
 *
 * X labels sit below the x axis line and y labels sit left of the y axis line,
 * both centered on their tick unless `anchor` says otherwise. A label is
 * dropped when its box leaves the axes frame or intersects a label already
 * placed, so dense axes degrade to a readable subset instead of overprinting.
 * @param axes - Axes whose ticks, lines, and frame drive placement.
 * @param options - Font size, gap, axis toggles, origin inclusion, anchor, and metrics.
 * @returns Placed labels in placement order: x axis first, then y axis.
 */
export function axesLabels(axes: Axes, options: AxesLabelOptions = {}): AxesLabel[] {
  const fontSize = options.fontSize ?? DEFAULT_FONT_SIZE;
  const gap = options.gap ?? DEFAULT_GAP;
  const anchor = options.anchor ?? 'middle';
  const includeZero = options.includeZero ?? false;
  const showX = options.xLabels ?? true;
  const showY = options.yLabels ?? true;
  const [xAxis, yAxis] = axes.axisLines();
  const frame: LabelRect = { ...axes.frame };
  const labels: AxesLabel[] = [];
  const boxes: LabelRect[] = [];

  const place = (axis: 'x' | 'y', value: number, center: { x: number; y: number }, layout: MathLayout): void => {
    const rect: LabelRect = {
      x: center.x - layout.width / 2,
      y: center.y - layout.height / 2,
      width: layout.width,
      height: layout.height,
    };
    if (!insideFrame(rect, frame)) return;
    if (boxes.some((box) => overlaps(rect, box))) return;
    boxes.push(rect);
    labels.push({ axis, value, text: String(value), layout, x: rect.x, y: rect.y });
  };

  if (showX) {
    for (const value of axes.ticks('x')) {
      if (value === 0 && !includeZero) continue;
      const tick = axes.toScene(value, 0);
      const layout = typesetMath(String(value), { size: fontSize, metrics: options.metrics });
      const subject = { width: layout.width, height: layout.height };
      const reference: PlacedBox = { x: tick.x, y: xAxis.from.y, width: 0, height: 0 };
      const below = nextTo(subject, reference, { direction: 'down', gap, align: 'center' });
      const center = alignTo(subject, { x: tick.x, y: below.y, width: 0, height: 0 }, anchorEdge(anchor, 'x'));
      place('x', value, center, layout);
    }
  }

  if (showY) {
    for (const value of axes.ticks('y')) {
      if (value === 0 && !includeZero) continue;
      const tick = axes.toScene(0, value);
      const layout = typesetMath(String(value), { size: fontSize, metrics: options.metrics });
      const subject = { width: layout.width, height: layout.height };
      const reference: PlacedBox = { x: yAxis.from.x, y: tick.y, width: 0, height: 0 };
      const left = nextTo(subject, reference, { direction: 'left', gap, align: 'center' });
      const center = alignTo(subject, { x: left.x, y: tick.y, width: 0, height: 0 }, anchorEdge(anchor, 'y'));
      place('y', value, center, layout);
    }
  }

  return labels;
}

/**
 * Converts a placed label into a render-tree text element.
 * @param label - Label produced by `axesLabels`.
 * @param fill - Optional text color.
 * @returns A text element at the first run's baseline, or at the label's top-left when the layout has no runs.
 */
export function labelToText(label: AxesLabel, fill?: string): Extract<RenderElement, { type: 'text' }> {
  const run = label.layout.runs[0];
  if (!run) {
    return { type: 'text', x: label.x, y: label.y, text: label.text, fill };
  }
  return {
    type: 'text',
    x: label.x + run.x,
    y: label.y + label.layout.ascent + run.y,
    text: run.text,
    fill,
    fontSize: run.size,
  };
}
