/**
 * Declarative group layout for scenes.
 *
 * Manim positions groups by mutating mobjects (`VGroup.arrange(DOWN, buff=0.5)`).
 * Lerno instead treats layout as a pure function: every element is described by
 * a box (width and height), the solver returns anchors, and the caller decides
 * how to apply them to nodes, text runs, or paths. The same solver therefore
 * lays out an SVG group, a canvas scene, or a headless test.
 *
 * Coordinates are screen-space: x grows to the right and y grows downward.
 */

/** Direction in which consecutive items are placed. */
export type LayoutDirection = 'right' | 'left' | 'down' | 'up';

/** Cross-axis alignment of items inside a row or column. */
export type LayoutAlign = 'start' | 'center' | 'end';

/** Anything with a size that the layout solver can place. */
export interface LayoutItem {
  width: number;
  height: number;
}

/** Anchor of a placed item: the point the layout computes. */
export interface Placement {
  x: number;
  y: number;
}

/** A placement together with the size of the item it belongs to. */
export interface PlacedBox extends Placement, LayoutItem {}

/** Result of arranging a list of items. */
export interface LayoutResult {
  placements: Placement[];
  width: number;
  height: number;
}

export interface ArrangeOptions {
  direction?: LayoutDirection;
  gap?: number;
  align?: LayoutAlign;
}

export interface GridOptions {
  columns?: number;
  gapX?: number;
  gapY?: number;
  align?: LayoutAlign;
}

export interface NextToOptions {
  direction?: LayoutDirection;
  gap?: number;
  align?: LayoutAlign;
}

/** Edges that `alignTo` can line up. */
export type AlignEdge = 'left' | 'right' | 'top' | 'bottom' | 'center';

function crossOffset(align: LayoutAlign, available: number, size: number): number {
  if (align === 'start') return 0;
  if (align === 'end') return available - size;
  return (available - size) / 2;
}

/**
 * Arranges items along one direction, starting at the origin.
 * The returned placements are item centers; the group's box starts at (0, 0).
 * @param items - Sizes to place, in order.
 * @param options - Direction, spacing between items, and cross-axis alignment.
 * @returns Placements plus the overall width and height of the arrangement.
 */
export function arrange(items: readonly LayoutItem[], options: ArrangeOptions = {}): LayoutResult {
  const direction = options.direction ?? 'right';
  const gap = options.gap ?? 0;
  const align = options.align ?? 'center';
  const horizontal = direction === 'right' || direction === 'left';

  const mainSize = items.reduce((total, item) => total + (horizontal ? item.width : item.height), 0) + gap * Math.max(0, items.length - 1);
  const crossSize = items.reduce((largest, item) => Math.max(largest, horizontal ? item.height : item.width), 0);

  const placements: Placement[] = [];
  let cursor = 0;
  for (const item of items) {
    const itemMain = horizontal ? item.width : item.height;
    const itemCross = horizontal ? item.height : item.width;
    const cross = crossOffset(align, crossSize, itemCross);
    const mainStart = direction === 'right' || direction === 'down' ? cursor : mainSize - cursor - itemMain;
    const centerMain = mainStart + itemMain / 2;
    const centerCross = cross + itemCross / 2;

    placements.push(
      horizontal
        ? { x: centerMain, y: centerCross }
        : { x: centerCross, y: centerMain },
    );
    cursor += itemMain + gap;
  }

  return horizontal
    ? { placements, width: mainSize, height: crossSize }
    : { placements, width: crossSize, height: mainSize };
}

/**
 * Arranges items in a wrapping grid, row by row.
 * Column widths and row heights follow the largest item in each column and row,
 * so uneven items stay aligned on both axes.
 * @param items - Sizes to place, in reading order.
 * @param options - Column count (default: a square-ish grid), spacing, and cell alignment.
 * @returns Placements plus the overall width and height of the grid.
 */
export function grid(items: readonly LayoutItem[], options: GridOptions = {}): LayoutResult {
  const count = items.length;
  if (count === 0) return { placements: [], width: 0, height: 0 };

  const columns = Math.max(1, options.columns ?? Math.ceil(Math.sqrt(count)));
  const gapX = options.gapX ?? 0;
  const gapY = options.gapY ?? 0;
  const align = options.align ?? 'center';

  const rows = Math.ceil(count / columns);
  const columnWidths = new Array<number>(columns).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);
  items.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    columnWidths[column] = Math.max(columnWidths[column], item.width);
    rowHeights[row] = Math.max(rowHeights[row], item.height);
  });

  const columnStarts: number[] = [];
  let x = 0;
  for (const width of columnWidths) {
    columnStarts.push(x);
    x += width + gapX;
  }
  const rowStarts: number[] = [];
  let y = 0;
  for (const height of rowHeights) {
    rowStarts.push(y);
    y += height + gapY;
  }

  const placements = items.map((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      x: columnStarts[column] + crossOffset(align, columnWidths[column], item.width) + item.width / 2,
      y: rowStarts[row] + crossOffset(align, rowHeights[row], item.height) + item.height / 2,
    };
  });

  const width = columnWidths.reduce((total, w) => total + w, 0) + gapX * (columns - 1);
  const height = rowHeights.reduce((total, h) => total + h, 0) + gapY * (rows - 1);
  return { placements, width, height };
}

/**
 * Places one box next to another, touching on the given side.
 * @param subject - Size of the box being placed.
 * @param reference - The box it is placed relative to.
 * @param options - Side to attach to, spacing, and alignment along that side.
 * @returns The subject's new center.
 */
export function nextTo(subject: LayoutItem, reference: PlacedBox, options: NextToOptions = {}): Placement {
  const direction = options.direction ?? 'right';
  const gap = options.gap ?? 0;
  const align = options.align ?? 'center';

  const refLeft = reference.x - reference.width / 2;
  const refTop = reference.y - reference.height / 2;

  switch (direction) {
    case 'right':
      return {
        x: refLeft + reference.width + gap + subject.width / 2,
        y: refTop + crossOffset(align, reference.height, subject.height) + subject.height / 2,
      };
    case 'left':
      return {
        x: refLeft - gap - subject.width / 2,
        y: refTop + crossOffset(align, reference.height, subject.height) + subject.height / 2,
      };
    case 'down':
      return {
        x: refLeft + crossOffset(align, reference.width, subject.width) + subject.width / 2,
        y: refTop + reference.height + gap + subject.height / 2,
      };
    case 'up':
      return {
        x: refLeft + crossOffset(align, reference.width, subject.width) + subject.width / 2,
        y: refTop - gap - subject.height / 2,
      };
  }
}

/**
 * Lines one box up with an edge or center of another.
 * @param subject - Size of the box being aligned.
 * @param reference - The box it aligns to.
 * @param edge - Which edge or center to match.
 * @returns The subject's adjusted center.
 */
export function alignTo(subject: LayoutItem, reference: PlacedBox, edge: AlignEdge): Placement {
  switch (edge) {
    case 'left':
      return { x: reference.x - reference.width / 2 + subject.width / 2, y: reference.y };
    case 'right':
      return { x: reference.x + reference.width / 2 - subject.width / 2, y: reference.y };
    case 'top':
      return { x: reference.x, y: reference.y - reference.height / 2 + subject.height / 2 };
    case 'bottom':
      return { x: reference.x, y: reference.y + reference.height / 2 - subject.height / 2 };
    case 'center':
      return { x: reference.x, y: reference.y };
  }
}

/**
 * Measures the bounding box around placed items.
 * @param items - Sizes of the placed items.
 * @param placements - Their centers, in the same order.
 * @returns Bounds in screen space plus width and height.
 */
export function boundsOf(
  items: readonly LayoutItem[],
  placements: readonly Placement[],
): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } {
  if (items.length === 0 || items.length !== placements.length) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  items.forEach((item, index) => {
    const placement = placements[index];
    minX = Math.min(minX, placement.x - item.width / 2);
    minY = Math.min(minY, placement.y - item.height / 2);
    maxX = Math.max(maxX, placement.x + item.width / 2);
    maxY = Math.max(maxY, placement.y + item.height / 2);
  });
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}
