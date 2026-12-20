import { clamp, lerp, type Matrix3, type Vector2 } from '../dot';
import type { Path } from '../kite/path';
import { Easings, type Easing } from './tween';
import { thereAndBack } from './rate-functions';

/** Paint carried by a scene node. Colors stay plain strings until a color model lands. */
export interface PathStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dash?: string;
}

/**
 * Resolved state of one scene node at a given time.
 * The frame is the boundary between the animation language and any renderer:
 * it holds geometry and properties, never a DOM object.
 */
export interface SceneNodeState {
  id: string;
  path: Path;
  opacity: number;
  drawProgress: number;
  translation: Vector2;
  rotation: number;
  scale: number;
  visible: boolean;
  z: number;
  style: PathStyle;
}

/** Immutable snapshot of every node at one time. */
export interface SceneFrame {
  readonly timeMs: number;
  readonly nodes: readonly SceneNodeState[];
}

/** Properties a numeric track can drive. */
export type NumberProperty = 'opacity' | 'drawProgress' | 'rotation' | 'scale';

interface TrackBase {
  readonly nodeId: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly easing: Easing;
}

/** Morphs a node's geometry from one path to another. */
export interface PathTrack extends TrackBase {
  readonly kind: 'path';
  readonly from: Path;
  readonly to: Path;
}

/** Drives one numeric property of a node. */
export interface NumberTrack extends TrackBase {
  readonly kind: 'number';
  readonly property: NumberProperty;
  readonly from: number;
  readonly to: number;
}

/** Moves a node along a straight vector. */
export interface VectorTrack extends TrackBase {
  readonly kind: 'vector';
  readonly property: 'translation';
  readonly from: Vector2;
  readonly to: Vector2;
}

/** Sets a node's translation to a point along a path. */
export interface PositionTrack extends TrackBase {
  readonly kind: 'position';
  readonly path: Path;
  readonly fromProgress: number;
  readonly toProgress: number;
}

/** One animatable change over a time interval. */
export type Track = PathTrack | NumberTrack | VectorTrack | PositionTrack;

/** Appearance change emitted by an animation. */
export interface SceneEvent {
  readonly kind: 'appear' | 'disappear';
  readonly nodeId: string;
  readonly atMs: number;
}

/** Result of compiling one animation: absolute-time tracks and events. */
export interface CompiledAnimation {
  readonly tracks: readonly Track[];
  readonly events: readonly SceneEvent[];
  readonly durationMs: number;
}

/** Options shared by every animation. */
export interface AnimationOptions {
  /** Duration in milliseconds. Defaults to one second. */
  runTimeMs?: number;
  /** Time curve applied to progress. Defaults to ease-in-out. */
  rateFunc?: Easing;
  /** Fraction of a child's duration used as the delay in lagged compositions. */
  lagRatio?: number;
}

/**
 * Applies tracks to a frame at a given time.
 *
 * This is the whole animation evaluator: it is pure, reads no clock, and can be
 * called for any time, which is what makes seeking and headless export exact.
 * @param frame - Base frame, usually the scene state without tracks.
 * @param tracks - Tracks to apply in order; later tracks win on the same property.
 * @param timeMs - Time to evaluate at.
 * @returns A new frame with every active track applied.
 */
export function applyTracks(frame: SceneFrame, tracks: readonly Track[], timeMs: number): SceneFrame {
  if (tracks.length === 0) return frame;
  let active = false;
  for (const track of tracks) {
    if (timeMs >= track.startMs) {
      active = true;
      break;
    }
  }
  if (!active) return frame;
  const nodes = frame.nodes.map((node) => ({ ...node, style: node.style }));
  const byId = new Map(nodes.map((node) => [node.id, node]));

  for (const track of tracks) {
    if (timeMs < track.startMs) continue;
    const node = byId.get(track.nodeId);
    if (!node) continue;
    const raw = track.durationMs <= 0 ? 1 : clamp((timeMs - track.startMs) / track.durationMs, 0, 1);
    const alpha = track.easing(raw);
    if (track.kind === 'path') {
      node.path = track.from.interpolateAligned(track.to, alpha);
    } else if (track.kind === 'number') {
      const setter = NUMBER_SETTERS[track.property];
      if (setter) setter(node, lerp(track.from, track.to, alpha));
    } else if (track.kind === 'vector') {
      node.translation = track.from.lerp(track.to, alpha);
    } else {
      node.translation = track.path.pointAt(lerp(track.fromProgress, track.toProgress, alpha));
    }
  }

  return { timeMs, nodes };
}

const NUMBER_SETTERS: Record<NumberProperty, (node: SceneNodeState, value: number) => void> = {
  opacity: (node, value) => {
    node.opacity = value;
  },
  drawProgress: (node, value) => {
    node.drawProgress = value;
  },
  rotation: (node, value) => {
    node.rotation = value;
  },
  scale: (node, value) => {
    node.scale = value;
  },
};

/**
 * Base class of every animation.
 *
 * An animation compiles itself into absolute-time tracks against a frame
 * captured at play time. It never mutates the scene: the tracks are the state,
 * so the same animation can be evaluated forwards, backwards, or at any seek.
 */
export abstract class Animation {
  readonly runTimeMs: number;
  readonly rateFunc: Easing;
  readonly lagRatio: number;

  /**
   * Creates an animation.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(options: AnimationOptions = {}) {
    this.runTimeMs = Math.max(0, options.runTimeMs ?? 1000);
    this.rateFunc = options.rateFunc ?? Easings.easeInOut;
    this.lagRatio = options.lagRatio ?? 0;
  }

  /**
   * Compiles the animation into tracks starting at an absolute time.
   * @param frame - Scene state when the animation starts.
   * @param startMs - Absolute start time.
   * @returns Tracks, appearance events, and the duration they span.
   */
  abstract compile(frame: SceneFrame, startMs: number): CompiledAnimation;

  /** True when the animation brings its target into the scene. */
  get isIntroducer(): boolean {
    return false;
  }

  /** True when the animation removes its target from the scene. */
  get isRemover(): boolean {
    return false;
  }
}

/**
 * Morphs a node's path into a target path.
 * Both paths are aligned at compile time, so every later evaluation is a flat lerp.
 */
export class Transform extends Animation {
  /**
   * Creates a path transform.
   * @param nodeId - Node to morph.
   * @param target - Destination path.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly target: Path,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'Transform');
    return {
      tracks: [morphTrack(this.nodeId, node.path, this.target, startMs, this.runTimeMs, this.rateFunc)],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Applies an affine matrix by morphing the node toward its transformed copy.
 */
export class ApplyMatrix extends Animation {
  /**
   * Creates a matrix animation.
   * @param nodeId - Node to transform.
   * @param matrix - Affine transform applied at full progress.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly matrix: Matrix3,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'ApplyMatrix');
    const target = node.path.transformed(this.matrix);
    return {
      tracks: [morphTrack(this.nodeId, node.path, target, startMs, this.runTimeMs, this.rateFunc)],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Applies a point function by morphing the node toward its mapped copy.
 * The function runs at compile time, so the recorded track stays serialisable.
 */
export class ApplyFunction extends Animation {
  /**
   * Creates a point-function animation.
   * @param nodeId - Node to transform.
   * @param mapper - Maps every anchor and handle to its destination.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly mapper: (point: Vector2) => Vector2,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'ApplyFunction');
    const target = node.path.mapped(this.mapper);
    return {
      tracks: [morphTrack(this.nodeId, node.path, target, startMs, this.runTimeMs, this.rateFunc)],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Draws a node's path progressively, as if a pen were tracing it.
 */
export class Create extends Animation {
  /**
   * Creates a drawing animation.
   * @param nodeId - Node to draw.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    protected readonly nodeId: string,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    requireNode(frame, this.nodeId, 'Create');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'drawProgress',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: 0,
          to: 1,
        },
      ],
      events: [{ kind: 'appear', nodeId: this.nodeId, atMs: startMs }],
      durationMs: this.runTimeMs,
    };
  }

  get isIntroducer(): boolean {
    return true;
  }
}

/**
 * Text-oriented drawing animation.
 * Today it shares Create's progress track; glyph-level reveal arrives with the
 * text shaper, and this class is the place it will land.
 */
export class Write extends Create {
  get isIntroducer(): boolean {
    return true;
  }
}

/**
 * Fades a node in from transparent, back to full opacity.
 */
export class FadeIn extends Animation {
  /**
   * Creates a fade-in.
   * @param nodeId - Node to fade.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    requireNode(frame, this.nodeId, 'FadeIn');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'opacity',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: 0,
          to: 1,
        },
      ],
      events: [{ kind: 'appear', nodeId: this.nodeId, atMs: startMs }],
      durationMs: this.runTimeMs,
    };
  }

  get isIntroducer(): boolean {
    return true;
  }
}

/**
 * Fades a node out and removes it when the animation ends.
 */
export class FadeOut extends Animation {
  /**
   * Creates a fade-out.
   * @param nodeId - Node to fade.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'FadeOut');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'opacity',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: node.opacity,
          to: 0,
        },
      ],
      events: [{ kind: 'disappear', nodeId: this.nodeId, atMs: startMs + this.runTimeMs }],
      durationMs: this.runTimeMs,
    };
  }

  get isRemover(): boolean {
    return true;
  }
}

/**
 * Rotates a node around its own origin.
 */
export class Rotate extends Animation {
  /**
   * Creates a rotation.
   * @param nodeId - Node to rotate.
   * @param radians - Angle added to the node's current rotation.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly radians: number,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'Rotate');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'rotation',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: node.rotation,
          to: node.rotation + this.radians,
        },
      ],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Scales a node in place.
 */
export class ScaleInPlace extends Animation {
  /**
   * Creates a scale animation.
   * @param nodeId - Node to scale.
   * @param factor - Multiplier applied to the node's current scale.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly factor: number,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'ScaleInPlace');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'scale',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: node.scale,
          to: node.scale * this.factor,
        },
      ],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Pulses a node's scale to draw attention.
 * Manim's Indicate recolors the target; color tracks arrive with the color model,
 * so this version expresses the emphasis as a there-and-back scale pulse.
 */
export class Indicate extends Animation {
  /**
   * Creates an emphasis pulse.
   * @param nodeId - Node to pulse.
   * @param factor - Peak scale multiplier. Defaults to 1.1.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly factor = 1.1,
    options: AnimationOptions = {},
  ) {
    super({ runTimeMs: 1000, rateFunc: thereAndBack, ...options });
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const node = requireNode(frame, this.nodeId, 'Indicate');
    return {
      tracks: [
        {
          kind: 'number',
          nodeId: this.nodeId,
          property: 'scale',
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
          from: node.scale,
          to: node.scale * this.factor,
        },
      ],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Moves a node's origin along a path.
 * Translation is set absolutely to the point on the path, which is correct for a
 * node whose geometry is centered on its origin.
 */
export class MoveAlongPath extends Animation {
  /**
   * Creates a path-following animation.
   * @param nodeId - Node to move.
   * @param path - Path to follow.
   * @param options - Duration, easing, and lag ratio.
   */
  constructor(
    private readonly nodeId: string,
    private readonly path: Path,
    options: AnimationOptions = {},
  ) {
    super(options);
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    requireNode(frame, this.nodeId, 'MoveAlongPath');
    return {
      tracks: [
        {
          kind: 'position',
          nodeId: this.nodeId,
          path: this.path,
          fromProgress: 0,
          toProgress: 1,
          startMs,
          durationMs: this.runTimeMs,
          easing: this.rateFunc,
        },
      ],
      events: [],
      durationMs: this.runTimeMs,
    };
  }
}

/**
 * Runs several animations in parallel from the same starting frame.
 */
export class AnimationGroup extends Animation {
  private readonly animations: readonly Animation[];

  /**
   * Creates a parallel group.
   * @param animations - Animations that start together.
   * @param options - Overrides; duration defaults to the longest child.
   */
  constructor(animations: readonly Animation[], options: AnimationOptions = {}) {
    super({ ...options, runTimeMs: options.runTimeMs ?? Math.max(0, ...animations.map((animation) => animation.runTimeMs)) });
    this.animations = animations;
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const tracks: Track[] = [];
    const events: SceneEvent[] = [];
    let duration = 0;
    for (const animation of this.animations) {
      const compiled = animation.compile(frame, startMs);
      tracks.push(...compiled.tracks);
      events.push(...compiled.events);
      duration = Math.max(duration, compiled.durationMs);
    }
    return { tracks, events, durationMs: duration };
  }
}

/**
 * Runs animations one after another.
 * Each child compiles against the frame produced by the children before it,
 * so a chain of transforms reads as one continuous motion.
 */
export class Succession extends Animation {
  private readonly animations: readonly Animation[];

  /**
   * Creates a sequence.
   * @param animations - Animations played in order.
   * @param options - Overrides; duration defaults to the sum of the children.
   */
  constructor(animations: readonly Animation[], options: AnimationOptions = {}) {
    super({ ...options, runTimeMs: options.runTimeMs ?? animations.reduce((sum, animation) => sum + animation.runTimeMs, 0) });
    this.animations = animations;
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const tracks: Track[] = [];
    const events: SceneEvent[] = [];
    let offset = 0;
    for (const animation of this.animations) {
      const localFrame = applyTracks(frame, tracks, startMs + offset);
      const compiled = animation.compile(localFrame, startMs + offset);
      tracks.push(...compiled.tracks);
      events.push(...compiled.events);
      offset += compiled.durationMs;
    }
    return { tracks, events, durationMs: offset };
  }
}

/**
 * Starts animations with a delay between each, overlapping them.
 */
export class LaggedStart extends Animation {
  private readonly animations: readonly Animation[];

  /**
   * Creates a staggered group.
   * @param animations - Animations started in order.
   * @param options - Lag ratio is the fraction of a child's duration used as delay.
   */
  constructor(animations: readonly Animation[], options: AnimationOptions = {}) {
    const lagRatio = options.lagRatio ?? 0.05;
    let duration = 0;
    let offset = 0;
    for (const animation of animations) {
      duration = Math.max(duration, offset + animation.runTimeMs);
      offset += lagRatio * animation.runTimeMs;
    }
    super({ ...options, lagRatio, runTimeMs: options.runTimeMs ?? duration });
    this.animations = animations;
  }

  compile(frame: SceneFrame, startMs: number): CompiledAnimation {
    const tracks: Track[] = [];
    const events: SceneEvent[] = [];
    let offset = 0;
    let duration = 0;
    for (const animation of this.animations) {
      const localFrame = applyTracks(frame, tracks, startMs + offset);
      const compiled = animation.compile(localFrame, startMs + offset);
      tracks.push(...compiled.tracks);
      events.push(...compiled.events);
      duration = Math.max(duration, offset + compiled.durationMs);
      offset += this.lagRatio * animation.runTimeMs;
    }
    return { tracks, events, durationMs: duration };
  }
}

function requireNode(frame: SceneFrame, nodeId: string, owner: string): SceneNodeState {
  const node = frame.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error(`${owner}: "${nodeId}" sahne çerçevesinde yok`);
  return node;
}

function morphTrack(nodeId: string, from: Path, target: Path, startMs: number, durationMs: number, easing: Easing): PathTrack {
  const [alignedFrom, alignedTo] = from.alignedWith(target);
  return { kind: 'path', nodeId, startMs, durationMs, easing, from: alignedFrom, to: alignedTo };
}
