import * as rate from './rate-functions';

const standard: [string, (ratio: number) => number][] = [
  ['linear', rate.linear],
  ['smooth', rate.smooth],
  ['smoothstep', rate.smoothstep],
  ['smootherstep', rate.smootherstep],
  ['smoothererstep', rate.smoothererstep],
  ['rushInto', rate.rushInto],
  ['rushFrom', rate.rushFrom],
  ['slowInto', rate.slowInto],
  ['doubleSmooth', rate.doubleSmooth],
  ['runningStart', rate.runningStart],
  ['lingering', rate.lingering],
  ['easeInSine', rate.easeInSine],
  ['easeOutSine', rate.easeOutSine],
  ['easeInOutSine', rate.easeInOutSine],
  ['easeInQuad', rate.easeInQuad],
  ['easeOutQuad', rate.easeOutQuad],
  ['easeInOutQuad', rate.easeInOutQuad],
  ['easeInCubic', rate.easeInCubic],
  ['easeOutCubic', rate.easeOutCubic],
  ['easeInOutCubic', rate.easeInOutCubic],
  ['easeInQuart', rate.easeInQuart],
  ['easeOutQuart', rate.easeOutQuart],
  ['easeInOutQuart', rate.easeInOutQuart],
  ['easeInQuint', rate.easeInQuint],
  ['easeOutQuint', rate.easeOutQuint],
  ['easeInOutQuint', rate.easeInOutQuint],
  ['easeInExpo', rate.easeInExpo],
  ['easeOutExpo', rate.easeOutExpo],
  ['easeInOutExpo', rate.easeInOutExpo],
  ['easeInCirc', rate.easeInCirc],
  ['easeOutCirc', rate.easeOutCirc],
  ['easeInOutCirc', rate.easeInOutCirc],
  ['easeInBounce', rate.easeInBounce],
  ['easeOutBounce', rate.easeOutBounce],
  ['easeInOutBounce', rate.easeInOutBounce],
];

describe('rateFunctions', () => {
  it.each(standard)('%s başlangıç ve bitişte 0/1 döner', (_name, easing) => {
    expect(easing(0)).toBeCloseTo(0, 6);
    expect(easing(1)).toBeCloseTo(1, 6);
  });

  it.each(standard)('%s [0,1] dışında kırpılır', (_name, easing) => {
    expect(easing(-0.5)).toBeCloseTo(0, 6);
    expect(easing(1.5)).toBeCloseTo(1, 6);
  });

  it.each(standard.filter(([name]) => name !== 'runningStart' && !name.includes('Bounce')))('%s tekdüze ilerler', (_name, easing) => {
    let previous = -Infinity;
    for (let step = 0; step <= 100; step += 1) {
      const value = easing(step / 100);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = value;
    }
  });

  it('thereAndBack ortada 1, uçlarda 0 döner', () => {
    expect(rate.thereAndBack(0)).toBe(0);
    expect(rate.thereAndBack(0.5)).toBeCloseTo(1, 6);
    expect(rate.thereAndBack(1)).toBe(0);
    expect(rate.thereAndBack(-0.2)).toBe(0);
  });

  it('thereAndBackWithPause bir süre 1 tutar', () => {
    expect(rate.thereAndBackWithPause(0.5)).toBe(1);
    expect(rate.thereAndBackWithPause(0)).toBe(0);
    expect(rate.thereAndBackWithPause(1)).toBe(0);
  });

  it('wiggle uçlarda sıfırdır', () => {
    expect(rate.wiggle(0)).toBe(0);
    expect(rate.wiggle(1)).toBeCloseTo(0, 6);
    expect(Math.abs(rate.wiggle(0.25))).toBeGreaterThan(0);
  });

  it('notQuiteThere hedefin altında durur', () => {
    expect(rate.notQuiteThere(rate.linear, 0.7)(1)).toBeCloseTo(0.7);
    expect(rate.notQuiteThere(rate.linear)(1)).toBeCloseTo(0.7);
  });

  it('squishRateFunc pencere dışında sabit kalır', () => {
    const squished = rate.squishRateFunc(rate.linear, 0.25, 0.75);
    expect(squished(0)).toBe(0);
    expect(squished(0.5)).toBeCloseTo(0.5);
    expect(squished(1)).toBe(1);
    expect(rate.squishRateFunc(rate.linear, 0.3, 0.3)(0.9)).toBe(0.3);
  });

  it('exponentialDecay bire yaklaşır', () => {
    expect(rate.exponentialDecay(0)).toBe(0);
    expect(rate.exponentialDecay(1)).toBeGreaterThan(0.99);
  });

  it('kayıtlı isimler tüm standart eğrileri içerir', () => {
    for (const [name] of standard) {
      expect(rate.rateFunctions[name]).toBeDefined();
    }
    expect(rate.rateFunctions.easeInOutCubic).toBe(rate.easeInOutCubic);
  });
});
