import { defaultMathMetrics, matchMathLayout, translateMath, typesetMath } from './math-typeset';

describe('typesetMath', () => {
  const size = 100;

  it('lays out plain text on the baseline', () => {
    const layout = typesetMath('ab', { size });
    expect(layout.runs).toEqual([
      { text: 'a', x: 0, y: 0, size, key: '0' },
      { text: 'b', x: 52, y: 0, size, key: '1' },
    ]);
    expect(layout.width).toBeCloseTo(104, 6);
    expect(layout.ascent).toBeCloseTo(75, 6);
    expect(layout.descent).toBeCloseTo(25, 6);
    expect(layout.height).toBeCloseTo(100, 6);
  });

  it('ignores spaces in the source', () => {
    expect(typesetMath('a b', { size }).width).toBeCloseTo(typesetMath('ab', { size }).width, 6);
  });

  it('ignores spaces around scripts and command arguments', () => {
    expect(typesetMath('x ^2', { size })).toEqual(typesetMath('x^2', { size }));
    expect(typesetMath('x^ 2', { size })).toEqual(typesetMath('x^2', { size }));
    expect(typesetMath('x ^ 2', { size })).toEqual(typesetMath('x^2', { size }));
    expect(typesetMath('\\frac {1} {2}', { size })).toEqual(typesetMath('\\frac{1}{2}', { size }));
  });

  it('keeps structural keys stable when spaces are added', () => {
    expect(typesetMath('a b').runs.map((run) => run.key)).toEqual(typesetMath('ab').runs.map((run) => run.key));
  });

  it('raises superscripts and shrinks them', () => {
    const layout = typesetMath('a^2', { size });
    const sup = layout.runs[1];
    expect(sup.text).toBe('2');
    expect(sup.size).toBeCloseTo(70, 6);
    expect(sup.y).toBeCloseTo(-45, 6);
    expect(sup.x).toBeCloseTo(55, 6);
    expect(layout.ascent).toBeCloseTo(97.5, 6);
  });

  it('lowers subscripts', () => {
    const layout = typesetMath('x_1', { size });
    expect(layout.runs[1].y).toBeCloseTo(22, 6);
    expect(layout.descent).toBeCloseTo(39.5, 6);
  });

  it('stacks a superscript and a subscript on the same base', () => {
    const layout = typesetMath('a^{2}_{3}', { size });
    expect(layout.runs.map((run) => run.text)).toEqual(['a', '2', '3']);
    expect(layout.runs[1].y).toBeLessThan(0);
    expect(layout.runs[2].y).toBeGreaterThan(0);
    expect(layout.runs[1].x).toBeCloseTo(layout.runs[2].x, 6);
  });

  it('centers fraction parts over a bar', () => {
    const layout = typesetMath('\\frac{1}{2}', { size });
    expect(layout.rules).toHaveLength(1);
    const [rule] = layout.rules;
    expect(rule.y).toBeCloseTo(-26, 6);
    expect(rule.width).toBeCloseTo(55.2, 6);
    expect(rule.thickness).toBeCloseTo(5, 6);
    expect(layout.runs).toHaveLength(2);
    expect(layout.runs[0].y).toBeCloseTo(-51.5, 6);
    expect(layout.runs[1].y).toBeCloseTo(34.5, 6);
    expect(layout.runs[0].size).toBeCloseTo(70, 6);
    expect(layout.ascent).toBeCloseTo(104, 6);
    expect(layout.descent).toBeCloseTo(52, 6);
  });

  it('keeps extents non-negative for empty fraction parts', () => {
    const layout = typesetMath('\\frac{}{}', { size });
    expect(layout.ascent).toBeGreaterThanOrEqual(0);
    expect(layout.descent).toBeGreaterThanOrEqual(0);
    expect(layout.height).toBeCloseTo(layout.ascent + layout.descent, 6);
  });

  it('covers the radical glyph in its descent for tall content', () => {
    const layout = typesetMath('\\sqrt{\\frac{1}{2}}', { size });
    const rad = layout.runs.find((run) => run.key === '0.rad');
    expect(rad).toBeDefined();
    if (!rad) return;
    expect(layout.descent).toBeGreaterThanOrEqual(rad.y + defaultMathMetrics.descent(rad.size) - 1e-9);
    expect(layout.ascent).toBeGreaterThanOrEqual(defaultMathMetrics.ascent(rad.size) - rad.y - 1e-9);
  });

  it('draws an overline for square roots', () => {
    const layout = typesetMath('\\sqrt{x}', { size });
    expect(layout.rules).toHaveLength(1);
    expect(layout.rules[0].y).toBeCloseTo(-85, 6);
    expect(layout.rules[0].width).toBeCloseTo(58, 6);
    expect(layout.runs[0].text).toBe('√');
    expect(layout.runs[1]).toEqual({ text: 'x', x: 71.5, y: 0, size, key: '0.body.0' });
  });

  it('maps greek letters, operators and functions', () => {
    expect(typesetMath('\\pi').runs[0].text).toBe('π');
    expect(typesetMath('a \\cdot b').runs.map((run) => run.text)).toEqual(['a', '·', 'b']);
    expect(typesetMath('\\sin x').runs.map((run) => run.text)).toEqual(['sin', 'x']);
  });

  it('accepts commands without braces for single-character arguments', () => {
    const layout = typesetMath('\\frac12', { size });
    expect(layout.rules).toHaveLength(1);
    expect(layout.runs.map((run) => run.text)).toEqual(['1', '2']);
  });

  it('throws on malformed input', () => {
    expect(() => typesetMath('{a')).toThrow('Missing closing "}"');
    expect(() => typesetMath('a}')).toThrow('Unmatched "}"');
    expect(() => typesetMath('^2')).toThrow('without a base');
    expect(() => typesetMath('a^1^2')).toThrow('Double superscript');
    expect(() => typesetMath('\\nope')).toThrow('Unknown command');
    expect(() => typesetMath('\\constructor')).toThrow('Unknown command');
    expect(() => typesetMath('\\')).toThrow('Dangling');
  });

  it('uses injected metrics', () => {
    const layout = typesetMath('ab', {
      size: 10,
      metrics: { advance: (text, s) => text.length * s, ascent: () => 8, descent: () => 2 },
    });
    expect(layout.width).toBe(20);
    expect(layout.ascent).toBe(8);
  });

  it('exposes sane default metrics', () => {
    expect(defaultMathMetrics.advance('a', 10)).toBeCloseTo(5.2, 6);
    expect(defaultMathMetrics.ascent(10)).toBeCloseTo(7.5, 6);
    expect(defaultMathMetrics.descent(10)).toBeCloseTo(2.5, 6);
  });
});

describe('translateMath', () => {
  it('offsets runs and rules together', () => {
    const layout = translateMath(typesetMath('\\frac{1}{2}', { size: 100 }), 20, 5);
    expect(layout.runs[0].x).toBeCloseTo(20 + (55.2 - 39.2) / 2, 6);
    expect(layout.runs[0].y).toBeCloseTo(-51.5 + 5, 6);
    expect(layout.rules[0].x).toBe(20);
    expect(layout.rules[0].y).toBeCloseTo(-21, 6);
    expect(layout.width).toBeCloseTo(55.2, 6);
  });
});

describe('structural keys', () => {
  it('names bases, scripts, fraction parts and radicals', () => {
    expect(typesetMath('a^2').runs.map((run) => run.key)).toEqual(['0.base', '0.sup']);
    const fraction = typesetMath('\\frac{1}{2}');
    expect(fraction.runs.map((run) => run.key)).toEqual(['0.num.0', '0.den.0']);
    expect(fraction.rules.map((rule) => rule.key)).toEqual(['0.bar']);
    const root = typesetMath('\\sqrt{x}');
    expect(root.runs.map((run) => run.key)).toEqual(['0.rad', '0.body.0']);
    expect(root.rules.map((rule) => rule.key)).toEqual(['0.bar']);
  });

  it('composes keys through nesting', () => {
    const layout = typesetMath('\\frac{a^2}{b}');
    expect(layout.runs.map((run) => run.key)).toEqual(['0.num.0.base', '0.num.0.sup', '0.den.0']);
  });
});

describe('matchMathLayout', () => {
  it('pairs a changed superscript with the one it replaces', () => {
    const match = matchMathLayout(typesetMath('x^2'), typesetMath('x^3'));
    expect(match.pairs.map((pair) => [pair.from.text, pair.to.text])).toEqual([
      ['x', 'x'],
      ['2', '3'],
    ]);
    expect(match.enters).toHaveLength(0);
    expect(match.exits).toHaveLength(0);
  });

  it('reports added terms as enters', () => {
    const match = matchMathLayout(typesetMath('a+b'), typesetMath('a+b+c'));
    expect(match.enters.map((run) => run.text)).toEqual(['+', 'c']);
    expect(match.exits).toHaveLength(0);
    expect(match.pairs).toHaveLength(3);
  });

  it('reports removed terms as exits', () => {
    const match = matchMathLayout(typesetMath('a+b'), typesetMath('a'));
    expect(match.exits.map((run) => run.text)).toEqual(['+', 'b']);
    expect(match.enters).toHaveLength(0);
  });

  it('follows glyphs when the order changes', () => {
    const match = matchMathLayout(typesetMath('ab'), typesetMath('ba'));
    expect(match.pairs.map((pair) => [pair.from.text, pair.to.text])).toEqual([
      ['b', 'b'],
      ['a', 'a'],
    ]);
  });

  it('morphs a lone symbol into another through its key', () => {
    const match = matchMathLayout(typesetMath('x'), typesetMath('y'));
    expect(match.pairs.map((pair) => [pair.from.text, pair.to.text])).toEqual([['x', 'y']]);
  });

  it('handles an empty side', () => {
    const entering = matchMathLayout(typesetMath(''), typesetMath('x'));
    expect(entering.enters).toHaveLength(1);
    expect(entering.pairs).toHaveLength(0);
    const leaving = matchMathLayout(typesetMath('x'), typesetMath(''));
    expect(leaving.exits).toHaveLength(1);
  });
});
