import { Matrix3, Vector2, v2 } from '../dot';
import type { Bounds2 } from '../kite/shape';

/** Camera values that can be interpolated over time. */
export interface CameraState {
  center: Vector2;
  zoom: number;
  frameWidth: number;
  frameHeight: number;
}

/** Camera used before any camera track runs: Manim's 14.22 by 8 frame at the origin. */
export const DEFAULT_CAMERA_STATE: CameraState = Object.freeze({
  center: v2(0, 0),
  zoom: 1,
  frameWidth: 14.22,
  frameHeight: 8,
});

/**
 * Blends two camera states.
 * @param from - State at ratio zero.
 * @param to - State at ratio one.
 * @param ratio - Blend factor; not clamped.
 * @returns The interpolated state.
 */
export function lerpCameraState(from: CameraState, to: CameraState, ratio: number): CameraState {
  return {
    center: from.center.lerp(to.center, ratio),
    zoom: from.zoom + (to.zoom - from.zoom) * ratio,
    frameWidth: from.frameWidth + (to.frameWidth - from.frameWidth) * ratio,
    frameHeight: from.frameHeight + (to.frameHeight - from.frameHeight) * ratio,
  };
}

/** Options for a camera. */
export interface CameraOptions {
  /** Visible width in scene units. Defaults to 14.22, Manim's frame width. */
  frameWidth?: number;
  /** Visible height in scene units. Defaults to 8. */
  frameHeight?: number;
  /** Center of the visible frame in scene units. Defaults to the origin. */
  frameCenter?: Vector2;
  /** Output width in pixels. Defaults to 1920. */
  viewportWidth?: number;
  /** Output height in pixels. Defaults to 1080. */
  viewportHeight?: number;
  /** Magnification. Defaults to 1. */
  zoom?: number;
}

/**
 * Maps a scene frame onto a pixel viewport.
 *
 * The frame is measured in scene units and the viewport in pixels, with the
 * y axis flipped so scene coordinates read like a graph. The camera owns the
 * single transform every renderer shares, so SVG, canvas, and headless export
 * agree on where a node lands.
 */
export class Camera {
  frameWidth: number;
  frameHeight: number;
  frameCenter: Vector2;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;

  /**
   * Creates a camera.
   * @param options - Frame size and center, viewport size, and zoom.
   */
  constructor(options: CameraOptions = {}) {
    this.frameWidth = positive(options.frameWidth ?? 14.22, 'frameWidth');
    this.frameHeight = positive(options.frameHeight ?? 8, 'frameHeight');
    this.frameCenter = options.frameCenter ?? v2(0, 0);
    this.viewportWidth = positive(options.viewportWidth ?? 1920, 'viewportWidth');
    this.viewportHeight = positive(options.viewportHeight ?? 1080, 'viewportHeight');
    this.zoom = positive(options.zoom ?? 1, 'zoom');
  }

  /**
   * Viewport aspect ratio, width over height.
   */
  get aspectRatio(): number {
    return this.viewportWidth / this.viewportHeight;
  }

  /**
   * Pixels per scene unit horizontally, zoom included.
   */
  get scaleX(): number {
    return (this.viewportWidth / this.frameWidth) * this.zoom;
  }

  /**
   * Pixels per scene unit vertically, zoom included.
   */
  get scale(): number {
    return (this.viewportHeight / this.frameHeight) * this.zoom;
  }

  /**
   * Visible rectangle in scene units; zoom shrinks it around the center.
   */
  get frameBounds(): Bounds2 {
    const halfWidth = this.frameWidth / (2 * this.zoom);
    const halfHeight = this.frameHeight / (2 * this.zoom);
    return {
      minX: this.frameCenter.x - halfWidth,
      minY: this.frameCenter.y - halfHeight,
      maxX: this.frameCenter.x + halfWidth,
      maxY: this.frameCenter.y + halfHeight,
    };
  }

  /**
   * Affine transform from scene units to pixels, y flipped.
   * Horizontal and vertical scales are independent, so the frame always fills
   * the viewport exactly, the way an SVG view box does.
   */
  get viewMatrix(): Matrix3 {
    return Matrix3.translation(this.viewportWidth / 2, this.viewportHeight / 2)
      .times(Matrix3.scaling(this.scaleX, -this.scale))
      .times(Matrix3.translation(-this.frameCenter.x, -this.frameCenter.y));
  }

  /**
   * Converts a scene point to pixels.
   * @param point - Point in scene units.
   * @param matrix - Optional transform already applied, kept for symmetry.
   * @returns The pixel position.
   */
  sceneToView(point: Vector2, matrix?: Matrix3): Vector2 {
    const source = matrix ? matrix.transformPoint(point) : point;
    return this.viewMatrix.transformPoint(source);
  }

  /**
   * Converts a pixel position back to scene units.
   * @param pixel - Position in the viewport.
   * @returns The scene point.
   */
  viewToScene(pixel: Vector2): Vector2 {
    return this.viewMatrix.inverted().transformPoint(pixel);
  }

  /**
   * Tests whether a scene-space box intersects the frame.
   * @param bounds - Box in scene units.
   * @returns True when any part is visible.
   */
  isInFrame(bounds: Bounds2): boolean {
    const frame = this.frameBounds;
    return bounds.minX <= frame.maxX && bounds.maxX >= frame.minX && bounds.minY <= frame.maxY && bounds.maxY >= frame.minY;
  }

  /**
   * Recenters the frame.
   * @param center - New center in scene units.
   * @returns This camera.
   */
  moveTo(center: Vector2): this {
    this.frameCenter = center;
    return this;
  }

  /**
   * Changes magnification.
   * @param zoom - Positive magnification; values are clamped to a usable range.
   * @returns This camera.
   */
  setZoom(zoom: number): this {
    this.zoom = Math.max(1e-6, zoom);
    return this;
  }

  /**
   * Resizes the pixel viewport.
   * @param width - Width in pixels.
   * @param height - Height in pixels.
   * @returns This camera.
   */
  resize(width: number, height: number): this {
    this.viewportWidth = positive(width, 'width');
    this.viewportHeight = positive(height, 'height');
    return this;
  }

  /**
   * Builds a camera whose frame matches a pixel viewport's aspect ratio.
   * @param viewportWidth - Width in pixels.
   * @param viewportHeight - Height in pixels.
   * @param frameHeight - Visible height in scene units. Defaults to 8.
   * @returns A camera with a frame of the same shape as the viewport.
   */
  static fromAspect(viewportWidth: number, viewportHeight: number, frameHeight = 8): Camera {
    return new Camera({
      viewportWidth,
      viewportHeight,
      frameHeight,
      frameWidth: (frameHeight * viewportWidth) / viewportHeight,
    });
  }

  /**
   * Builds a camera from an interpolable state.
   * @param state - Frame center, zoom, and frame size.
   * @param viewportWidth - Width in pixels. Defaults to 1920.
   * @param viewportHeight - Height in pixels. Defaults to 1080.
   * @returns A camera positioned by the state.
   */
  static fromState(state: CameraState, viewportWidth = 1920, viewportHeight = 1080): Camera {
    return new Camera({
      frameCenter: state.center,
      zoom: state.zoom,
      frameWidth: state.frameWidth,
      frameHeight: state.frameHeight,
      viewportWidth,
      viewportHeight,
    });
  }

  /**
   * Current interpolable state of the camera.
   */
  get state(): CameraState {
    return { center: this.frameCenter, zoom: this.zoom, frameWidth: this.frameWidth, frameHeight: this.frameHeight };
  }
}

function positive(value: number, name: string): number {
  if (!(value > 0)) throw new RangeError(`${name} must be greater than zero`);
  return value;
}
