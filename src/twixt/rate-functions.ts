import type { Easing } from './tween';

/**
 * Rate functions compatible with Manim's `rate_functions` set.
 *
 * Each function turns a progress ratio (0–1) into a smoothed ratio. Standard
 * curves are clamped outside [0, 1]: a negative ratio returns 0 and a ratio
 * above one returns 1. Back-and-forth curves such as `thereAndBack` return 0
 * outside the range instead.
 */

function clampUnit(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}

/**
 * Normalized progress, clamped to the unit interval.
 * @param ratio - Raw progress.
 * @returns The clamped progress.
 */
export function linear(ratio: number): number {
  return clampUnit(ratio);
}

/**
 * Sigmoid-shaped easing used as Manim's default.
 * @param ratio - Raw progress.
 * @param inflection - Steepness of the sigmoid. Defaults to ten.
 * @returns Eased progress between zero and one.
 */
export function smooth(ratio: number, inflection = 10): number {
  const t = clampUnit(ratio);
  const error = sigmoid(-inflection / 2);
  return Math.min(1, Math.max(0, (sigmoid(inflection * (t - 0.5)) - error) / (1 - 2 * error)));
}

/**
 * First-order SmoothStep: speed is zero at both ends.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function smoothstep(ratio: number): number {
  const t = clampUnit(ratio);
  return 3 * t * t - 2 * t * t * t;
}

/**
 * Second-order SmoothStep: speed and acceleration are zero at both ends.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function smootherstep(ratio: number): number {
  const t = clampUnit(ratio);
  return 6 * t ** 5 - 15 * t ** 4 + 10 * t ** 3;
}

/**
 * Third-order SmoothStep: speed, acceleration, and jerk are zero at both ends.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function smoothererstep(ratio: number): number {
  const t = clampUnit(ratio);
  return 35 * t ** 4 - 84 * t ** 5 + 70 * t ** 6 - 20 * t ** 7;
}

/**
 * Eases quickly into the motion.
 * @param ratio - Raw progress.
 * @param inflection - Steepness of the underlying sigmoid. Defaults to ten.
 * @returns Eased progress.
 */
export function rushInto(ratio: number, inflection = 10): number {
  return 2 * smooth(clampUnit(ratio) / 2, inflection);
}

/**
 * Eases quickly out of the motion.
 * @param ratio - Raw progress.
 * @param inflection - Steepness of the underlying sigmoid. Defaults to ten.
 * @returns Eased progress.
 */
export function rushFrom(ratio: number, inflection = 10): number {
  return 2 * smooth(clampUnit(ratio) / 2 + 0.5, inflection) - 1;
}

/**
 * Circular ease-in that starts slowly.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function slowInto(ratio: number): number {
  const t = clampUnit(ratio);
  return Math.sqrt(1 - (1 - t) * (1 - t));
}

/**
 * Applies the smooth curve to each half separately, producing a soft middle.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function doubleSmooth(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? 0.5 * smooth(2 * t) : 0.5 * (1 + smooth(2 * t - 1));
}

/**
 * Goes to one and returns to zero, for emphasis animations.
 * @param ratio - Raw progress.
 * @param inflection - Steepness of the underlying sigmoid. Defaults to ten.
 * @returns Progress that peaks at the midpoint and is zero outside the interval.
 */
export function thereAndBack(ratio: number, inflection = 10): number {
  if (ratio < 0 || ratio > 1) return 0;
  const triangle = ratio < 0.5 ? 2 * ratio : 2 * (1 - ratio);
  return smooth(triangle, inflection);
}

/**
 * Goes to one, pauses, and returns to zero.
 * @param ratio - Raw progress.
 * @param pauseRatio - Fraction of the interval spent holding one. Defaults to one third.
 * @returns Progress that holds at one around the midpoint.
 */
export function thereAndBackWithPause(ratio: number, pauseRatio = 1 / 3): number {
  if (ratio < 0 || ratio > 1) return 0;
  const slope = 2 / (1 - pauseRatio);
  if (ratio < 0.5 - pauseRatio / 2) return smooth(slope * ratio);
  if (ratio < 0.5 + pauseRatio / 2) return 1;
  return smooth(slope - slope * ratio);
}

/**
 * Pulls back before moving forward, like a runner's start.
 * @param ratio - Raw progress.
 * @param pullFactor - How far the curve dips below zero. Defaults to -0.5.
 * @returns Eased progress.
 */
export function runningStart(ratio: number, pullFactor = -0.5): number {
  const t = clampUnit(ratio);
  const mt = 1 - t;
  return (
    15 * t * t * mt ** 4 * pullFactor +
    20 * t ** 3 * mt ** 3 * pullFactor +
    15 * t ** 4 * mt * mt +
    6 * t ** 5 * mt +
    t ** 6
  );
}

/**
 * Stops at a fraction of the target instead of reaching it.
 * @param func - Easing to scale. Defaults to smooth.
 * @param proportion - Final fraction. Defaults to 0.7.
 * @returns An easing that ends at proportion.
 */
export function notQuiteThere(func: Easing = smooth, proportion = 0.7): Easing {
  return (ratio: number) => proportion * func(ratio);
}

/**
 * Oscillates while going out and back.
 * @param ratio - Raw progress.
 * @param wiggles - Number of oscillations. Defaults to two.
 * @returns The wiggle amount, zero outside the interval.
 */
export function wiggle(ratio: number, wiggles = 2): number {
  if (ratio < 0 || ratio > 1) return 0;
  return thereAndBack(ratio) * Math.sin(wiggles * Math.PI * ratio);
}

/**
 * Compresses an easing into a sub-interval of the progress.
 * @param func - Easing applied inside the window.
 * @param a - Window start. Defaults to 0.4.
 * @param b - Window end. Defaults to 0.6.
 * @returns An easing that holds before a and after b.
 */
export function squishRateFunc(func: Easing, a = 0.4, b = 0.6): Easing {
  return (ratio: number) => {
    if (a === b) return a;
    const t = ratio < a ? 0 : ratio > b ? 1 : (ratio - a) / (b - a);
    return func(t);
  };
}

/**
 * Holds the start longer, reaching the target near the end.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function lingering(ratio: number): number {
  return squishRateFunc(linear, 0, 0.8)(clampUnit(ratio));
}

/**
 * Decays toward one exponentially.
 * @param ratio - Raw progress.
 * @param halfLife - Decay constant. Defaults to 0.1.
 * @returns Progress approaching one.
 */
export function exponentialDecay(ratio: number, halfLife = 0.1): number {
  return 1 - Math.exp(-clampUnit(ratio) / halfLife);
}

/**
 * Sine ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInSine(ratio: number): number {
  return 1 - Math.cos((clampUnit(ratio) * Math.PI) / 2);
}

/**
 * Sine ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutSine(ratio: number): number {
  return Math.sin((clampUnit(ratio) * Math.PI) / 2);
}

/**
 * Sine ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutSine(ratio: number): number {
  return -(Math.cos(Math.PI * clampUnit(ratio)) - 1) / 2;
}

/**
 * Quadratic ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInQuad(ratio: number): number {
  const t = clampUnit(ratio);
  return t * t;
}

/**
 * Quadratic ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutQuad(ratio: number): number {
  const t = clampUnit(ratio);
  return 1 - (1 - t) * (1 - t);
}

/**
 * Quadratic ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutQuad(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

/**
 * Cubic ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInCubic(ratio: number): number {
  const t = clampUnit(ratio);
  return t * t * t;
}

/**
 * Cubic ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutCubic(ratio: number): number {
  return 1 - (1 - clampUnit(ratio)) ** 3;
}

/**
 * Cubic ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutCubic(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Quartic ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInQuart(ratio: number): number {
  return clampUnit(ratio) ** 4;
}

/**
 * Quartic ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutQuart(ratio: number): number {
  return 1 - (1 - clampUnit(ratio)) ** 4;
}

/**
 * Quartic ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutQuart(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;
}

/**
 * Quintic ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInQuint(ratio: number): number {
  return clampUnit(ratio) ** 5;
}

/**
 * Quintic ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutQuint(ratio: number): number {
  return 1 - (1 - clampUnit(ratio)) ** 5;
}

/**
 * Quintic ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutQuint(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2;
}

/**
 * Exponential ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInExpo(ratio: number): number {
  const t = clampUnit(ratio);
  return t === 0 ? 0 : 2 ** (10 * t - 10);
}

/**
 * Exponential ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutExpo(ratio: number): number {
  const t = clampUnit(ratio);
  return t === 1 ? 1 : 1 - 2 ** (-10 * t);
}

/**
 * Exponential ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutExpo(ratio: number): number {
  const t = clampUnit(ratio);
  if (t === 0) return 0;
  if (t === 1) return 1;
  return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
}

/**
 * Circular ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInCirc(ratio: number): number {
  const t = clampUnit(ratio);
  return 1 - Math.sqrt(1 - t * t);
}

/**
 * Circular ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutCirc(ratio: number): number {
  const t = clampUnit(ratio);
  return Math.sqrt(1 - (t - 1) ** 2);
}

/**
 * Circular ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutCirc(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2;
}

/**
 * Overshoots backward before moving forward.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInBack(ratio: number): number {
  const t = clampUnit(ratio);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return c3 * t * t * t - c1 * t * t;
}

/**
 * Overshoots the target before settling.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutBack(ratio: number): number {
  const t = clampUnit(ratio);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/**
 * Overshoots at both ends.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutBack(ratio: number): number {
  const t = clampUnit(ratio);
  const c1 = 1.70158;
  const c2 = c1 * 1.525;
  return t < 0.5
    ? ((2 * t) ** 2 * ((c2 + 1) * 2 * t - c2)) / 2
    : ((2 * t - 2) ** 2 * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
}

/**
 * Elastic ease-in with a spring-like oscillation at the start.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInElastic(ratio: number): number {
  const t = clampUnit(ratio);
  if (t === 0) return 0;
  if (t === 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * c4);
}

/**
 * Elastic ease-out with a spring-like oscillation at the end.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutElastic(ratio: number): number {
  const t = clampUnit(ratio);
  if (t === 0) return 0;
  if (t === 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
}

/**
 * Elastic ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutElastic(ratio: number): number {
  const t = clampUnit(ratio);
  if (t === 0) return 0;
  if (t === 1) return 1;
  const c5 = (2 * Math.PI) / 4.5;
  return t < 0.5
    ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * c5)) / 2
    : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * c5)) / 2 + 1;
}

/**
 * Bounce ease-in.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInBounce(ratio: number): number {
  return 1 - easeOutBounce(1 - clampUnit(ratio));
}

/**
 * Bounce ease-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeOutBounce(ratio: number): number {
  const t = clampUnit(ratio);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t - 1.5 / d1) ** 2 + 0.75;
  if (t < 2.5 / d1) return n1 * (t - 2.25 / d1) ** 2 + 0.9375;
  return n1 * (t - 2.625 / d1) ** 2 + 0.984375;
}

/**
 * Bounce ease-in-out.
 * @param ratio - Raw progress.
 * @returns Eased progress.
 */
export function easeInOutBounce(ratio: number): number {
  const t = clampUnit(ratio);
  return t < 0.5 ? (1 - easeOutBounce(1 - 2 * t)) / 2 : (1 + easeOutBounce(2 * t - 1)) / 2;
}

/**
 * Every easing by name, for data-driven documents that reference one by id.
 */
export const rateFunctions: Readonly<Record<string, Easing>> = {
  linear,
  smooth,
  smoothstep,
  smootherstep,
  smoothererstep,
  rushInto,
  rushFrom,
  slowInto,
  doubleSmooth,
  thereAndBack,
  thereAndBackWithPause,
  runningStart,
  wiggle,
  lingering,
  exponentialDecay,
  easeInSine,
  easeOutSine,
  easeInOutSine,
  easeInQuad,
  easeOutQuad,
  easeInOutQuad,
  easeInCubic,
  easeOutCubic,
  easeInOutCubic,
  easeInQuart,
  easeOutQuart,
  easeInOutQuart,
  easeInQuint,
  easeOutQuint,
  easeInOutQuint,
  easeInExpo,
  easeOutExpo,
  easeInOutExpo,
  easeInCirc,
  easeOutCirc,
  easeInOutCirc,
  easeInBack,
  easeOutBack,
  easeInOutBack,
  easeInElastic,
  easeOutElastic,
  easeInOutElastic,
  easeInBounce,
  easeOutBounce,
  easeInOutBounce,
};
