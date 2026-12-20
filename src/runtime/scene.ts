import { Matrix3, clamp, v2, type Vector2 } from '../dot';
import { Path } from '../kite/path';
import type { Bounds2 } from '../kite/shape';
import { Camera, DEFAULT_CAMERA_STATE, lerpCameraState, type CameraState } from '../scenery/camera';
import type { RenderElement } from '../scenery/render';
import { Easings, type Easing } from '../twixt/tween';
import {
  Animation,
  applyTracks,
  type PathStyle,
  type SceneEvent,
  type SceneFrame,
  type SceneNodeState,
  type Track,
} from '../twixt/animation';

/** Options for a scene node. */
export interface SceneNodeOptions {
  opacity?: number;
  drawProgress?: number;
  translation?: Vector2;
  rotation?: number;
  scale?: number;
  z?: number;
  style?: PathStyle;
}

/**
 * Declarative node of a scene.
 * A node is only a base state; animations never mutate it, they add tracks that
 * are evaluated on top. That is what keeps every time addressable.
 */
export class SceneNode {
  readonly id: string;
  readonly path: Path;
  readonly opacity: number;
  readonly drawProgress: number;
  readonly translation: Vector2;
  readonly rotation: number;
  readonly scale: number;
  readonly z: number;
  readonly style: PathStyle;

  /**
   * Creates a scene node.
   * @param id - Unique id inside the scene.
   * @param path - Base geometry.
   * @param options - Initial property values and paint.
   */
  constructor(id: string, path: Path, options: SceneNodeOptions = {}) {
    this.id = id;
    this.path = path;
    this.opacity = options.opacity ?? 1;
    this.drawProgress = options.drawProgress ?? 1;
    this.translation = options.translation ?? v2(0, 0);
    this.rotation = options.rotation ?? 0;
    this.scale = options.scale ?? 1;
    this.z = options.z ?? 0;
    this.style = options.style ?? {};
  }

  /**
   * Snapshots the node as plain state.
   * @returns A fresh state object the evaluator may copy.
   */
  toState(): SceneNodeState {
    return {
      id: this.id,
      path: this.path,
      opacity: this.opacity,
      drawProgress: this.drawProgress,
      translation: this.translation,
      rotation: this.rotation,
      scale: this.scale,
      visible: true,
      z: this.z,
      style: { ...this.style },
    };
  }
}

/** One camera move over a time interval. */
export interface CameraTrackIR {
  readonly startMs: number;
  readonly durationMs: number;
  readonly easing: Easing;
  readonly from: CameraState;
  readonly to: CameraState;
}

/** Serialisable description of everything a scene knows at one point in time. */
export interface SceneIR {
  readonly durationMs: number;
  readonly nodes: readonly SceneNodeState[];
  readonly tracks: readonly Track[];
  readonly events: readonly SceneEvent[];
  readonly camera: readonly CameraTrackIR[];
}

/** A frame plus the camera that should view it. */
export interface SceneEvaluation extends SceneFrame {
  readonly camera: CameraState;
}

/** Options for a camera move. */
export interface CameraMoveOptions {
  /** Duration in milliseconds. Defaults to one second. */
  durationMs?: number;
  /** Time curve. Defaults to ease-in-out. */
  rateFunc?: Easing;
  /** Absolute start time. Defaults to the playhead. */
  startMs?: number;
}

/** Options for a scene. */
export interface SceneOptions {
  /** Total duration in milliseconds; defaults to one minute. */
  durationMs?: number;
}

/**
 * Mutable authoring surface over an immutable scene IR.
 *
 * `play` compiles an animation against the current frame, appends its tracks,
 * and moves the playhead. `evaluate` is pure: it can be called for any time,
 * which makes seeking, headless export, and tests share one code path.
 */
export class Scene {
  readonly durationMs: number;
  private readonly nodeMap = new Map<string, SceneNode>();
  private readonly tracks: Track[] = [];
  private readonly events: SceneEvent[] = [];
  private readonly cameraTracks: CameraTrackIR[] = [];
  private cachedNodeStates: SceneNodeState[] | null = null;
  private time = 0;

  /**
   * Creates an empty scene.
   * @param options - Total duration.
   */
  constructor(options: SceneOptions = {}) {
    this.durationMs = options.durationMs ?? 60_000;
  }

  /**
   * Playhead position in milliseconds.
   */
  get timeMs(): number {
    return this.time;
  }

  /**
   * Adds nodes; they become visible at the current time.
   * @param nodes - Nodes to add, later ones on top.
   * @returns This scene, so calls can be chained.
   */
  add(...nodes: SceneNode[]): this {
    for (const node of nodes) {
      this.nodeMap.set(node.id, node);
      this.events.push({ kind: 'appear', nodeId: node.id, atMs: this.time });
    }
    this.cachedNodeStates = null;
    return this;
  }

  /**
   * Plays an animation from the current time.
   * @param animation - Animation to compile and record.
   * @returns The frame at the new playhead position.
   */
  play(animation: Animation): SceneEvaluation {
    const compiled = animation.compile(this.evaluate(), this.time);
    this.tracks.push(...compiled.tracks);
    this.events.push(...compiled.events);
    this.time = Math.min(this.durationMs, this.time + compiled.durationMs);
    return this.evaluate();
  }

  /**
   * Records a camera move without moving the playhead.
   * Call wait or play to let it run; several moves can overlap.
   * @param target - Fields to move toward; omitted fields keep their current value.
   * @param options - Duration, easing, and start time.
   * @returns This scene.
   */
  cameraTo(target: Partial<CameraState>, options: CameraMoveOptions = {}): this {
    const startMs = options.startMs ?? this.time;
    const from = this.cameraAt(startMs);
    this.cameraTracks.push({
      startMs,
      durationMs: Math.max(0, options.durationMs ?? 1000),
      easing: options.rateFunc ?? Easings.easeInOut,
      from,
      to: {
        center: target.center ?? from.center,
        zoom: target.zoom ?? from.zoom,
        frameWidth: target.frameWidth ?? from.frameWidth,
        frameHeight: target.frameHeight ?? from.frameHeight,
      },
    });
    return this;
  }

  /**
   * Camera state at a time.
   * @param timeMs - Time to evaluate; defaults to the playhead.
   * @returns The resolved camera.
   */
  cameraAt(timeMs = this.time): CameraState {
    return resolveCamera(this.cameraTracks, timeMs);
  }

  /**
   * Holds for a duration without changing anything.
   * @param durationMs - Milliseconds to wait; the playhead stops at the duration.
   * @returns This scene.
   */
  wait(durationMs: number): this {
    this.time = Math.min(this.durationMs, this.time + Math.max(0, durationMs));
    return this;
  }

  /**
   * Moves the playhead to an absolute time.
   * @param timeMs - Target time; clamped to the scene duration.
   * @returns The frame at that time.
   */
  seek(timeMs: number): SceneEvaluation {
    this.time = clamp(timeMs, 0, this.durationMs);
    return this.evaluate();
  }

  /**
   * Moves the playhead forward or backward.
   * @param deltaMs - Signed milliseconds.
   * @returns The frame at the new time.
   */
  advance(deltaMs: number): SceneEvaluation {
    return this.seek(this.time + deltaMs);
  }

  /**
   * Current frame.
   * @returns The evaluated state at the playhead.
   */
  frame(): SceneEvaluation {
    return this.evaluate();
  }

  /**
   * Evaluates the scene at a time.
   * @param timeMs - Time to evaluate; defaults to the playhead.
   * @returns The resolved frame.
   */
  evaluate(timeMs = this.time): SceneEvaluation {
    return evaluateScene(
      {
        durationMs: this.durationMs,
        nodes: this.nodeStates(),
        tracks: this.tracks,
        events: this.events,
        camera: this.cameraTracks,
      },
      timeMs,
    );
  }

  /**
   * Immutable description of the scene, suitable for caching or serialising.
   * @returns Nodes, tracks, events, and duration, detached from the live scene.
   */
  getIR(): SceneIR {
    return {
      durationMs: this.durationMs,
      nodes: this.nodeStates().map((node) => ({ ...node, style: { ...node.style } })),
      tracks: [...this.tracks],
      events: [...this.events],
      camera: [...this.cameraTracks],
    };
  }

  private nodeStates(): SceneNodeState[] {
    if (!this.cachedNodeStates) {
      this.cachedNodeStates = [...this.nodeMap.values()].map((node) => node.toState());
    }
    return this.cachedNodeStates;
  }
}

/**
 * Resolves the camera at a time by replaying camera moves in order.
 * @param tracks - Camera moves, appended chronologically.
 * @param timeMs - Time to evaluate.
 * @returns The camera state; the default camera when no move has started.
 */
export function resolveCamera(tracks: readonly CameraTrackIR[], timeMs: number): CameraState {
  let state: CameraState = { ...DEFAULT_CAMERA_STATE };
  const ordered = [...tracks].sort((a, b) => a.startMs - b.startMs);
  for (const track of ordered) {
    if (timeMs < track.startMs) continue;
    const raw = track.durationMs <= 0 ? 1 : clamp((timeMs - track.startMs) / track.durationMs, 0, 1);
    state = lerpCameraState(track.from, track.to, track.easing(raw));
  }
  return state;
}

/**
 * Evaluates a scene IR at a time.
 *
 * Visibility is replayed from events: a node with no events is visible, and the
 * first event decides the state before it. Nothing here reads a clock or mutates
 * the IR.
 * @param ir - Scene description.
 * @param timeMs - Time to evaluate.
 * @returns The resolved frame.
 */
export function evaluateScene(ir: SceneIR, timeMs: number): SceneEvaluation {
  const eventsByNode = new Map<string, SceneEvent[]>();
  for (const event of ir.events) {
    const list = eventsByNode.get(event.nodeId);
    if (list) list.push(event);
    else eventsByNode.set(event.nodeId, [event]);
  }
  for (const list of eventsByNode.values()) list.sort((a, b) => a.atMs - b.atMs);

  const nodes: SceneNodeState[] = ir.nodes.map((node) => {
    const events = eventsByNode.get(node.id) ?? [];
    let visible = events.length === 0 || events[0].kind === 'disappear';
    for (const event of events) {
      if (event.atMs > timeMs) break;
      visible = event.kind === 'appear';
    }
    return { ...node, visible };
  });

  const frame: SceneFrame = { timeMs, nodes };
  return { ...applyTracks(frame, ir.tracks, timeMs), camera: resolveCamera(ir.camera, timeMs) };
}

/**
 * Geometry a node shows at its current draw progress.
 * A finished node returns its own path without copying.
 * @param node - Resolved node state.
 * @returns The full path, or the drawn part of it.
 */
export function resolvedPath(node: SceneNodeState): Path {
  const progress = clamp(node.drawProgress, 0, 1);
  return progress >= 1 ? node.path : node.path.partial(0, progress);
}

/**
 * Local transform of a node: translation, then rotation, then scale.
 * @param node - Resolved node state.
 * @returns The affine matrix a renderer applies to the geometry.
 */
export function nodeMatrix(node: SceneNodeState): Matrix3 {
  return Matrix3.translation(node.translation.x, node.translation.y)
    .times(Matrix3.rotation(node.rotation))
    .times(Matrix3.scaling(node.scale, node.scale));
}

/**
 * Sorts nodes by their z index, lowest first.
 * @param frame - Frame to order.
 * @returns A new array in draw order.
 */
export function drawOrder(frame: SceneFrame): SceneNodeState[] {
  return [...frame.nodes].sort((a, b) => a.z - b.z);
}

/**
 * Lowers a resolved frame into the framework-agnostic render tree.
 *
 * Geometry stays in scene units and each node's local transform is emitted as an
 * SVG-style matrix, so any display can draw the list directly. When a camera is
 * given, nodes outside its frame are culled before they reach the renderer.
 * @param frame - Resolved frame to draw.
 * @param camera - Optional camera used for culling.
 * @returns Render elements in draw order.
 */
export function frameToRenderList(frame: SceneFrame, camera?: Camera): RenderElement[] {
  const elements: RenderElement[] = [];
  for (const node of drawOrder(frame)) {
    if (!node.visible || node.opacity <= 0) continue;
    const path = resolvedPath(node);
    const bounds = path.bounds;
    if (!bounds) continue;
    const matrix = nodeMatrix(node);
    if (camera && !camera.isInFrame(transformedBounds(bounds, matrix))) continue;
    elements.push({
      type: 'vector',
      path,
      transform: matrix.equals(Matrix3.IDENTITY) ? undefined : matrix.toSVG(),
      opacity: node.opacity === 1 ? undefined : node.opacity,
      fill: node.style.fill,
      stroke: node.style.stroke,
      strokeWidth: node.style.strokeWidth,
      dash: node.style.dash,
    });
  }
  return elements;
}

function transformedBounds(bounds: Bounds2, matrix: Matrix3): Bounds2 {
  const corners = [
    matrix.transformPoint(v2(bounds.minX, bounds.minY)),
    matrix.transformPoint(v2(bounds.maxX, bounds.minY)),
    matrix.transformPoint(v2(bounds.maxX, bounds.maxY)),
    matrix.transformPoint(v2(bounds.minX, bounds.maxY)),
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    if (corner.x < minX) minX = corner.x;
    if (corner.y < minY) minY = corner.y;
    if (corner.x > maxX) maxX = corner.x;
    if (corner.y > maxY) maxY = corner.y;
  }
  return { minX, minY, maxX, maxY };
}
