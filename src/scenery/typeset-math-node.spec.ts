import { MathNode, TypesetMathNode } from './node';
import type { GroupRender, LineRender, TextRender } from './render';

const groupOf = (node: TypesetMathNode): GroupRender => {
  const rendered = node.toRender();
  if (rendered.type !== 'group') throw new Error(`expected a group, got ${rendered.type}`);
  return rendered;
};

describe('MathNode typesetting', () => {
  it('lays out its source with the core engine', () => {
    const layout = new MathNode('a^2', 0, 0).layout();
    expect(layout.runs.map((run) => run.key)).toEqual(['0.base', '0.sup']);
    expect(layout.runs[1].size).toBeCloseTo(32 * 0.7, 6);
  });

  it('uses the node font size', () => {
    const layout = new MathNode('a', 0, 0, { fontSize: 50 }).layout();
    expect(layout.runs[0].size).toBe(50);
  });

  it('matches two formulas part by part', () => {
    const match = new MathNode('x^2', 0, 0).matchTo(new MathNode('x^3', 0, 0));
    expect(match.pairs.map((pair) => [pair.from.text, pair.to.text])).toEqual([
      ['x', 'x'],
      ['2', '3'],
    ]);
    expect(match.enters).toHaveLength(0);
    expect(match.exits).toHaveLength(0);
  });

  it('rejects full LaTeX that the core subset cannot lay out', () => {
    expect(() => new MathNode('\\begin{matrix} a \\end{matrix}', 0, 0).layout()).toThrow();
  });
});

describe('TypesetMathNode', () => {
  it('lowers to text runs and rule lines', () => {
    const node = new TypesetMathNode('\\frac{1}{2}', 100, 200, { fill: '#123456', fontSize: 40 });
    const group = groupOf(node);
    expect(group.children).toHaveLength(3);

    const texts = group.children.filter((child): child is TextRender => child.type === 'text');
    expect(texts.map((child) => child.text)).toEqual(['1', '2']);
    expect(texts.every((child) => child.fill === '#123456')).toBe(true);
    expect(texts[0].y).toBeLessThan(200);
    expect(texts[1].y).toBeGreaterThan(200);

    const rules = group.children.filter((child): child is LineRender => child.type === 'line');
    expect(rules).toHaveLength(1);
    expect(rules[0].y1).toBe(rules[0].y2);
    expect(rules[0].stroke).toBe('#123456');
    expect(rules[0].x2).toBeGreaterThan(rules[0].x1);
  });

  it('anchors at the start, middle and end', () => {
    const start = groupOf(new TypesetMathNode('ab', 100, 0, { fontSize: 20 }));
    const middle = groupOf(new TypesetMathNode('ab', 100, 0, { fontSize: 20, anchor: 'middle' }));
    const end = groupOf(new TypesetMathNode('ab', 100, 0, { fontSize: 20, anchor: 'end' }));
    const firstX = (group: GroupRender): number => (group.children[0] as TextRender).x;

    expect(firstX(start)).toBeCloseTo(100, 6);
    expect(firstX(middle)).toBeCloseTo(100 - (20.8 / 2), 6);
    expect(firstX(end)).toBeCloseTo(100 - 20.8, 6);
  });

  it('exposes its layout', () => {
    const layout = new TypesetMathNode('\\sqrt{x}', 0, 0, { fontSize: 10 }).layout;
    expect(layout.runs.map((run) => run.text)).toEqual(['√', 'x']);
    expect(layout.rules).toHaveLength(1);
  });

  it('keeps node options such as opacity', () => {
    const node = new TypesetMathNode('a', 0, 0, { opacity: 0.5 });
    expect(node.toRender().opacity).toBe(0.5);
  });
});
