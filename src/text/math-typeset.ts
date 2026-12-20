/**
 * Lightweight math typesetting.
 *
 * Manim delegates math to LaTeX and renders it as an opaque texture; Lerno
 * instead lays out a TeX subset itself and returns positioned text runs and
 * rules. The result is resolution-independent, interpolatable (each run is a
 * plain box you can transform), and works without a LaTeX toolchain, which
 * matters on a 4 GB classroom board.
 *
 * Coordinates are relative to the layout's baseline origin: x grows right and
 * y grows down, so a run at y = -10 sits ten units above the baseline.
 */

/** Font measurements the layout engine needs, in scene units. */
export interface MathMetrics {
  /** Horizontal advance of a text fragment at a font size. */
  advance(text: string, size: number): number;
  /** Height above the baseline. */
  ascent(size: number): number;
  /** Depth below the baseline. */
  descent(size: number): number;
}

/** One positioned text fragment. */
export interface MathRun {
  text: string;
  x: number;
  y: number;
  size: number;
  /** Structural path such as `0.sup` or `1.num`, stable across re-typesetting. */
  key: string;
}

/** One positioned horizontal rule (fraction bar, radical overline). */
export interface MathRule {
  x: number;
  y: number;
  width: number;
  thickness: number;
  /** Structural path of the rule. */
  key: string;
}

/** Typeset result, relative to the baseline origin. */
export interface MathLayout {
  runs: MathRun[];
  rules: MathRule[];
  width: number;
  height: number;
  ascent: number;
  descent: number;
}

export interface TypesetOptions {
  /** Font size of the outermost level. Defaults to 32. */
  size?: number;
  metrics?: MathMetrics;
  /** Size ratio for scripts and fraction parts. Defaults to 0.7. */
  scriptScale?: number;
}

interface Box {
  width: number;
  ascent: number;
  descent: number;
  runs: MathRun[];
  rules: MathRule[];
}

const GREEK: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  phi: 'φ',
  omega: 'ω',
  Delta: 'Δ',
  Sigma: 'Σ',
  Omega: 'Ω',
  Pi: 'Π',
};

const OPERATORS: Record<string, string> = {
  cdot: '·',
  times: '×',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  infty: '∞',
  to: '→',
  rightarrow: '→',
  degree: '°',
};

const FUNCTIONS = ['sin', 'cos', 'tan', 'cot', 'log', 'ln', 'exp', 'max', 'min'];

function widthOfChar(char: string): number {
  if (char === ' ') return 0.28;
  if ('0123456789'.includes(char)) return 0.56;
  if ('.'.includes(char)) return 0.26;
  if (','.includes(char)) return 0.28;
  if ('()[]'.includes(char)) return 0.36;
  if ('{}'.includes(char)) return 0.35;
  if ('=≠≤≥≈+−±∓<>'.includes(char)) return 0.7;
  if ('·×÷/|'.includes(char)) return 0.5;
  if ('√'.includes(char)) return 0.65;
  if ('αβγδθλμπρσφωΔΣΩΠ'.includes(char)) return 0.58;
  if (char === char.toUpperCase() && char !== char.toLowerCase()) return 0.62;
  return 0.52;
}

/** Metrics tuned for a humanist sans-serif; renderers can supply their own. */
export const defaultMathMetrics: MathMetrics = {
  advance(text: string, size: number): number {
    let total = 0;
    for (const char of text) total += widthOfChar(char);
    return total * size;
  },
  ascent(size: number): number {
    return size * 0.75;
  },
  descent(size: number): number {
    return size * 0.25;
  },
};

function emptyBox(): Box {
  return { width: 0, ascent: 0, descent: 0, runs: [], rules: [] };
}

function textBox(text: string, size: number, metrics: MathMetrics): Box {
  return {
    width: metrics.advance(text, size),
    ascent: metrics.ascent(size),
    descent: metrics.descent(size),
    runs: [{ text, x: 0, y: 0, size, key: '' }],
    rules: [],
  };
}

function shift(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    runs: box.runs.map((run) => ({ ...run, x: run.x + dx, y: run.y + dy })),
    rules: box.rules.map((rule) => ({ ...rule, x: rule.x + dx, y: rule.y + dy })),
  };
}

function composeKey(prefix: string, key: string): string {
  if (!prefix) return key;
  if (!key) return prefix;
  return `${prefix}.${key}`;
}

function prefixKeys(box: Box, prefix: string): Box {
  return {
    ...box,
    runs: box.runs.map((run) => ({ ...run, key: composeKey(prefix, run.key) })),
    rules: box.rules.map((rule) => ({ ...rule, key: composeKey(prefix, rule.key) })),
  };
}

function join(boxes: readonly Box[]): Box {
  const result = emptyBox();
  let cursor = 0;
  boxes.forEach((box, index) => {
    const placed = shift(prefixKeys(box, String(index)), cursor, 0);
    result.runs.push(...placed.runs);
    result.rules.push(...placed.rules);
    cursor += box.width;
    result.ascent = Math.max(result.ascent, box.ascent);
    result.descent = Math.max(result.descent, box.descent);
  });
  result.width = cursor;
  return result;
}

function fraction(numerator: Box, denominator: Box, size: number, metrics: MathMetrics): Box {
  const pad = size * 0.08;
  const gap = size * 0.08;
  const axis = size * 0.26;
  const inner = Math.max(numerator.width, denominator.width);
  const width = inner + pad * 2;
  const barY = -axis;
  const numDy = barY - gap - numerator.descent;
  const denDy = barY + gap + denominator.ascent;

  const num = shift(prefixKeys(numerator, 'num'), (width - numerator.width) / 2, numDy);
  const den = shift(prefixKeys(denominator, 'den'), (width - denominator.width) / 2, denDy);

  return {
    width,
    ascent: Math.max(0, -numDy + numerator.ascent),
    descent: Math.max(0, denDy + denominator.descent),
    runs: [...num.runs, ...den.runs],
    rules: [
      ...num.rules,
      ...den.rules,
      { x: 0, y: barY, width, thickness: Math.max(1, size * 0.05), key: 'bar' },
    ],
  };
}

function radical(content: Box, size: number, metrics: MathMetrics): Box {
  const gap = size * 0.1;
  const glyphSize = content.ascent + content.descent + gap;
  const glyph = textBox('√', glyphSize, metrics);
  const overlineY = -content.ascent - gap;
  const width = glyph.width + content.width + size * 0.06;
  const glyphY = content.ascent * 0.15;
  const body = shift(prefixKeys(content, 'body'), glyph.width, 0);

  return {
    width,
    ascent: Math.max(content.ascent + gap + size * 0.05, glyph.ascent - glyphY),
    descent: Math.max(content.descent, glyphY + glyph.descent),
    runs: [
      { text: '√', x: 0, y: glyphY, size: glyphSize, key: 'rad' },
      ...body.runs,
    ],
    rules: [
      { x: glyph.width, y: overlineY, width: content.width + size * 0.06, thickness: Math.max(1, size * 0.04), key: 'bar' },
      ...body.rules,
    ],
  };
}

function scripted(base: Box, sup: Box | null, sub: Box | null, size: number): Box {
  const raise = size * 0.45;
  const lower = size * 0.22;
  const scriptWidth = Math.max(sup?.width ?? 0, sub?.width ?? 0);
  const runs: MathRun[] = [...prefixKeys(base, 'base').runs];
  const rules: MathRule[] = [...prefixKeys(base, 'base').rules];
  let ascent = base.ascent;
  let descent = base.descent;

  if (sup) {
    const placed = shift(prefixKeys(sup, 'sup'), base.width + size * 0.03, -raise);
    runs.push(...placed.runs);
    rules.push(...placed.rules);
    ascent = Math.max(ascent, raise + sup.ascent);
  }
  if (sub) {
    const placed = shift(prefixKeys(sub, 'sub'), base.width + size * 0.03, lower);
    runs.push(...placed.runs);
    rules.push(...placed.rules);
    descent = Math.max(descent, lower + sub.descent);
  }

  return { width: base.width + (scriptWidth > 0 ? size * 0.03 + scriptWidth : 0), ascent, descent, runs, rules };
}

class Parser {
  private index = 0;
  private depth = 0;

  constructor(
    private readonly source: string,
    private readonly size: number,
    private readonly metrics: MathMetrics,
    private readonly scriptScale: number,
  ) {}

  private get levelSize(): number {
    return this.size * Math.pow(this.scriptScale, this.depth);
  }

  parse(): Box {
    const box = this.parseRow(false);
    if (this.index < this.source.length) {
      throw new Error(`Unexpected "${this.source[this.index]}" at position ${this.index}`);
    }
    return box;
  }

  private peek(): string | undefined {
    return this.source[this.index];
  }

  /** Skips whitespace, which math mode ignores. */
  private skipSpaces(): void {
    while (this.source[this.index] === ' ') this.index++;
  }

  private nested<T>(fn: () => T): T {
    this.depth++;
    try {
      return fn();
    } finally {
      this.depth--;
    }
  }

  private parseRow(insideGroup: boolean): Box {
    const boxes: Box[] = [];
    while (this.index < this.source.length) {
      this.skipSpaces();
      if (this.index >= this.source.length) break;
      const char = this.source[this.index];
      if (char === '}') {
        if (!insideGroup) throw new Error(`Unmatched "}" at position ${this.index}`);
        break;
      }
      if (char === '^' || char === '_') {
        throw new Error(`Script "${char}" without a base at position ${this.index}`);
      }
      boxes.push(this.parseAtom());
    }
    return join(boxes);
  }

  private parseGroup(): Box {
    this.skipSpaces();
    if (this.peek() === '{') {
      this.index++;
      const inner = this.parseRow(true);
      if (this.peek() !== '}') throw new Error('Missing closing "}"');
      this.index++;
      return inner;
    }
    return this.parseAtom();
  }

  private parseScriptArg(): Box {
    this.skipSpaces();
    if (this.peek() === '{') return this.parseGroup();
    return this.parseBase();
  }

  private parseAtom(): Box {
    let base = this.parseBase();
    let sup: Box | null = null;
    let sub: Box | null = null;
    for (;;) {
      this.skipSpaces();
      const next = this.peek();
      if (next !== '^' && next !== '_') break;
      const kind = this.source[this.index++];
      const script = this.nested(() => this.parseScriptArg());
      if (kind === '^') {
        if (sup) throw new Error('Double superscript');
        sup = script;
      } else {
        if (sub) throw new Error('Double subscript');
        sub = script;
      }
    }
    if (sup || sub) base = scripted(base, sup, sub, this.levelSize);
    return base;
  }

  private parseBase(): Box {
    this.skipSpaces();
    const char = this.peek();
    if (char === undefined) throw new Error('Unexpected end of input');
    if (char === '{') {
      return this.parseGroup();
    }
    if (char === '\\') {
      return this.parseCommand();
    }
    this.index++;
    // A math minus, not the hyphen that a keyboard produces.
    return textBox(char === '-' ? '−' : char, this.levelSize, this.metrics);
  }

  private parseCommand(): Box {
    this.index++;
    let name = '';
    while (this.index < this.source.length && /[a-zA-Z]/.test(this.source[this.index])) {
      name += this.source[this.index++];
    }
    if (name.length === 0) {
      const escaped = this.source[this.index++];
      if (escaped === undefined) throw new Error('Dangling "\\"');
      return textBox(escaped, this.levelSize, this.metrics);
    }
    if (name === 'frac') {
      const numerator = this.nested(() => this.parseGroup());
      const denominator = this.nested(() => this.parseGroup());
      return fraction(numerator, denominator, this.levelSize, this.metrics);
    }
    if (name === 'sqrt') {
      const content = this.parseGroup();
      return radical(content, this.levelSize, this.metrics);
    }
    if (Object.hasOwn(GREEK, name)) return textBox(GREEK[name], this.levelSize, this.metrics);
    if (Object.hasOwn(OPERATORS, name)) return textBox(OPERATORS[name], this.levelSize, this.metrics);
    if (FUNCTIONS.includes(name)) return textBox(name, this.levelSize, this.metrics);
    throw new Error(`Unknown command "\\${name}"`);
  }
}

/**
 * Typesets a TeX subset into positioned runs and rules.
 * Supported: letters, digits, operators, `\frac`, `\sqrt`, `^`, `_`, `{}`,
 * Greek letters, common operators, and function names.
 * @param source - Math source, without surrounding `$`.
 * @param options - Font size, metrics, and script scale.
 * @returns The layout relative to its baseline origin.
 * @throws When braces or scripts are unbalanced or a command is unknown.
 */
export function typesetMath(source: string, options: TypesetOptions = {}): MathLayout {
  const size = options.size ?? 32;
  const metrics = options.metrics ?? defaultMathMetrics;
  const scriptScale = options.scriptScale ?? 0.7;
  const box = new Parser(source, size, metrics, scriptScale).parse();
  return {
    runs: box.runs,
    rules: box.rules,
    width: box.width,
    ascent: box.ascent,
    descent: box.descent,
    height: box.ascent + box.descent,
  };
}

/**
 * Moves a layout to an absolute position.
 * @param layout - Layout from `typesetMath`.
 * @param dx - Horizontal offset.
 * @param dy - Vertical offset, added to every baseline.
 * @returns A new layout with shifted runs and rules.
 */
export function translateMath(layout: MathLayout, dx: number, dy: number): MathLayout {
  return {
    ...layout,
    runs: layout.runs.map((run) => ({ ...run, x: run.x + dx, y: run.y + dy })),
    rules: layout.rules.map((rule) => ({ ...rule, x: rule.x + dx, y: rule.y + dy })),
  };
}

/** A run that survives a typeset-to-typeset change and can interpolate. */
export interface MathRunPair {
  from: MathRun;
  to: MathRun;
}

/**
 * Correspondence between two typeset layouts.
 * `pairs` transform in place, `exits` fade out, and `enters` fade in, which is
 * the data a `Transform`-style animation needs to morph one formula into another.
 */
export interface MathMatch {
  pairs: MathRunPair[];
  exits: MathRun[];
  enters: MathRun[];
}

/**
 * Matches the runs of two layouts by structure, then text, then key.
 *
 * Matching by key and text first means a reordered formula keeps its glyphs
 * (`ab` to `ba` pairs a with a), while a changed superscript still pairs with
 * the superscript it replaces (`x^2` to `x^3`).
 * @param from - The layout before the change.
 * @param to - The layout after the change.
 * @returns Pairs plus the runs that only exist on one side.
 */
export function matchMathLayout(from: MathLayout, to: MathLayout): MathMatch {
  const usedFrom = new Set<number>();
  const matchedTo = new Set<number>();
  const pairs: MathRunPair[] = [];

  const passes: ((a: MathRun, b: MathRun) => boolean)[] = [
    (a, b) => a.key === b.key && a.text === b.text,
    (a, b) => a.text === b.text,
    (a, b) => a.key === b.key,
  ];

  for (const matches of passes) {
    to.runs.forEach((target, toIndex) => {
      if (matchedTo.has(toIndex)) return;
      const fromIndex = from.runs.findIndex((candidate, index) => !usedFrom.has(index) && matches(candidate, target));
      if (fromIndex < 0) return;
      usedFrom.add(fromIndex);
      matchedTo.add(toIndex);
      pairs.push({ from: from.runs[fromIndex], to: target });
    });
  }

  return {
    pairs,
    exits: from.runs.filter((_, index) => !usedFrom.has(index)),
    enters: to.runs.filter((_, index) => !matchedTo.has(index)),
  };
}
