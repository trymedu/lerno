import { Axes } from './axes';
import { axesLabels, labelToText, type AxesLabel } from './axes-labels';

const make = (): Axes =>
  new Axes({
    xRange: [-5, 5],
    yRange: [-3, 3],
    frame: { x: 0, y: 0, width: 1000, height: 600 },
    padding: 50,
    xStep: 1,
    yStep: 1,
  });

const overlaps = (a: AxesLabel, b: AxesLabel): boolean => {
  const aw = a.layout.width;
  const ah = a.layout.height;
  const bw = b.layout.width;
  const bh = b.layout.height;
  return a.x < b.x + bw && b.x < a.x + aw && a.y < b.y + bh && b.y < a.y + ah;
};

describe('axesLabels', () => {
  it('labels every tick of a default axes except the origin', () => {
    const labels = axesLabels(make());
    expect(labels).toHaveLength(10 + 6);
    expect(labels.filter((label) => label.axis === 'x')).toHaveLength(10);
    expect(labels.filter((label) => label.axis === 'y')).toHaveLength(6);
    expect(labels.some((label) => label.value === 0)).toBe(false);
  });

  it('skips the origin by default and includes it on request', () => {
    expect(axesLabels(make()).some((label) => label.value === 0)).toBe(false);

    const xOnly = axesLabels(make(), { yLabels: false, includeZero: true });
    const zeros = xOnly.filter((label) => label.value === 0);
    expect(zeros).toHaveLength(1);
    expect(zeros[0].axis).toBe('x');
    expect(zeros[0].text).toBe('0');

    const yOnly = axesLabels(make(), { xLabels: false, includeZero: true });
    expect(yOnly.filter((label) => label.axis === 'y')).toHaveLength(7);
  });

  it('drops labels that overlap already placed ones in a tiny frame', () => {
    const tiny = new Axes({
      xRange: [-5, 5],
      yRange: [-3, 3],
      frame: { x: 0, y: 0, width: 120, height: 80 },
      padding: 10,
      xStep: 1,
      yStep: 1,
    });
    const labels = axesLabels(tiny);
    const full = axesLabels(make());

    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThan(full.length);
    expect(labels.filter((label) => label.axis === 'x').length).toBeLessThan(11);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        expect(overlaps(labels[i], labels[j])).toBe(false);
      }
    }
  });

  it('drops labels that leave the axes frame', () => {
    const cramped = new Axes({
      xRange: [-5, 5],
      yRange: [-3, 3],
      frame: { x: 0, y: 0, width: 20, height: 20 },
      padding: 0,
      xStep: 1,
      yStep: 1,
    });
    const labels = axesLabels(cramped);
    for (const label of labels) {
      expect(label.x).toBeGreaterThanOrEqual(0);
      expect(label.y).toBeGreaterThanOrEqual(0);
      expect(label.x + label.layout.width).toBeLessThanOrEqual(20);
      expect(label.y + label.layout.height).toBeLessThanOrEqual(20);
    }
    expect(labels.length).toBeLessThan(11);
  });

  it('formats tick values as plain strings, including decimals', () => {
    const axes = new Axes({
      xRange: [-1, 1],
      yRange: [-1, 1],
      frame: { x: 0, y: 0, width: 400, height: 200 },
      padding: 20,
      xStep: 0.5,
      yStep: 1,
    });
    const texts = axesLabels(axes, { yLabels: false }).map((label) => label.text);
    expect(texts).toEqual(['-1', '-0.5', '0.5', '1']);
  });

  it('places y labels left of the y axis line, centered on their tick', () => {
    const axes = make();
    const yAxisX = axes.axisLines()[1].from.x;
    const labels = axesLabels(axes, { xLabels: false });
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label.axis).toBe('y');
      expect(label.x + label.layout.width).toBeLessThanOrEqual(yAxisX);
      expect(label.y + label.layout.height / 2).toBeCloseTo(axes.toScene(0, label.value).y, 6);
    }
  });

  it('centers x labels on their tick by default', () => {
    const axes = make();
    const labels = axesLabels(axes, { yLabels: false });
    const one = labels.find((label) => label.value === 1);
    expect(one).toBeDefined();
    expect(one!.x + one!.layout.width / 2).toBeCloseTo(axes.toScene(1, 0).x, 6);
    expect(one!.y).toBeGreaterThan(axes.axisLines()[0].from.y);
  });

  it('honors the anchor option along the axis', () => {
    const axes = make();
    const tickX = axes.toScene(2, 0).x;
    const middle = axesLabels(axes, { yLabels: false }).find((label) => label.value === 2)!;
    const start = axesLabels(axes, { yLabels: false, anchor: 'start' }).find((label) => label.value === 2)!;
    const end = axesLabels(axes, { yLabels: false, anchor: 'end' }).find((label) => label.value === 2)!;

    expect(middle.x + middle.layout.width / 2).toBeCloseTo(tickX, 6);
    expect(start.x).toBeCloseTo(tickX, 6);
    expect(end.x + end.layout.width).toBeCloseTo(tickX, 6);
  });

  it('can disable either axis', () => {
    expect(axesLabels(make(), { xLabels: false }).every((label) => label.axis === 'y')).toBe(true);
    expect(axesLabels(make(), { yLabels: false }).every((label) => label.axis === 'x')).toBe(true);
    expect(axesLabels(make(), { xLabels: false, yLabels: false })).toEqual([]);
  });

  it('respects fontSize in the typeset layout', () => {
    const small = axesLabels(make(), { fontSize: 10 }).find((label) => label.value === 1)!;
    const large = axesLabels(make(), { fontSize: 20 }).find((label) => label.value === 1)!;
    expect(large.layout.width).toBeGreaterThan(small.layout.width);
    expect(large.layout.runs[0].size).toBe(20);
  });
});

describe('labelToText', () => {
  it('builds a text render element from the first run', () => {
    const label = axesLabels(make(), { yLabels: false }).find((entry) => entry.value === 3)!;
    const run = label.layout.runs[0];
    const element = labelToText(label, '#222222');

    expect(element).toEqual({
      type: 'text',
      x: label.x + run.x,
      y: label.y + label.layout.ascent + run.y,
      text: run.text,
      fill: '#222222',
      fontSize: run.size,
    });
    expect(element.type).toBe('text');
  });

  it('falls back to the label top-left when the layout has no runs', () => {
    const label: AxesLabel = {
      axis: 'x',
      value: 4,
      text: '4',
      layout: { runs: [], rules: [], width: 0, height: 0, ascent: 0, descent: 0 },
      x: 12,
      y: 34,
    };
    expect(labelToText(label)).toEqual({ type: 'text', x: 12, y: 34, text: '4', fill: undefined });
  });
});
