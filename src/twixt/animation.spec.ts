import { Matrix3, v2 } from '../dot';
import { Path } from '../kite/path';
import { Shape } from '../kite/shape';
import {
  AnimationGroup,
  ApplyFunction,
  ApplyMatrix,
  Create,
  FadeIn,
  FadeOut,
  Indicate,
  LaggedStart,
  MoveAlongPath,
  Rotate,
  ScaleInPlace,
  Succession,
  Transform,
  Write,
  applyTracks,
  type SceneFrame,
  type SceneNodeState,
} from './animation';
import { rateFunctions } from './rate-functions';

function frameWith(path: Path, overrides: Partial<SceneNodeState> = {}): SceneFrame {
  const node: SceneNodeState = {
    id: 'n',
    path,
    opacity: 1,
    drawProgress: 1,
    translation: v2(0, 0),
    rotation: 0,
    scale: 1,
    visible: true,
    z: 0,
    style: {},
    ...overrides,
  };
  return { timeMs: 0, nodes: [node] };
}

function nodeAt(frame: SceneFrame, timeMs: number): SceneNodeState {
  const resolved = applyTracks(frame, [], timeMs).nodes[0];
  expect(resolved).toBeDefined();
  return resolved;
}

const square = Path.fromShape(new Shape().moveTo(0, 0).lineTo(4, 0).lineTo(4, 4).lineTo(0, 4).close());
const circle = Path.builder().moveTo(2, 0).bezierCurveTo(2, 4, -2, 4, -2, 0).bezierCurveTo(-2, -4, 2, -4, 2, 0).close().build();

describe('Animation', () => {
  it('Transform yolu morph izine çevirir', () => {
    const base = frameWith(square);
    const compiled = new Transform('n', circle, { runTimeMs: 1000, rateFunc: rateFunctions.linear }).compile(base, 0);
    expect(compiled.tracks).toHaveLength(1);
    expect(compiled.durationMs).toBe(1000);

    const [, alignedCircle] = square.alignedWith(circle);
    const start = applyTracks(base, compiled.tracks, 0).nodes[0];
    const middle = applyTracks(base, compiled.tracks, 500).nodes[0];
    const end = applyTracks(base, compiled.tracks, 1000).nodes[0];
    expect(start.path.equals(square, 1e-3)).toBe(true);
    expect(end.path.equals(alignedCircle, 1e-3)).toBe(true);
    expect(middle.path.pointCount).toBe(start.path.pointCount);
  });

  it('Transform bitişten sonra son değeri tutar', () => {
    const base = frameWith(square);
    const compiled = new Transform('n', circle, { runTimeMs: 1000 }).compile(base, 200);
    const [, alignedCircle] = square.alignedWith(circle);
    const after = applyTracks(base, compiled.tracks, 5000).nodes[0];
    expect(after.path.equals(alignedCircle, 1e-3)).toBe(true);
  });

  it('Create çizim ilerlemesini 0dan 1e taşır', () => {
    const base = frameWith(square, { drawProgress: 1 });
    const compiled = new Create('n', { runTimeMs: 800, rateFunc: rateFunctions.linear }).compile(base, 100);
    const before = applyTracks(base, compiled.tracks, 50).nodes[0];
    const middle = applyTracks(base, compiled.tracks, 500).nodes[0];
    const end = applyTracks(base, compiled.tracks, 900).nodes[0];
    expect(before.drawProgress).toBe(1);
    expect(middle.drawProgress).toBeCloseTo(0.5);
    expect(end.drawProgress).toBeCloseTo(1);
  });

  it('Write Create ile aynı izi üretir', () => {
    const base = frameWith(square);
    const create = new Create('n').compile(base, 0);
    const write = new Write('n').compile(base, 0);
    expect(write.tracks).toEqual(create.tracks);
  });

  it('FadeIn sıfırdan tam opaklığa gelir', () => {
    const base = frameWith(square, { opacity: 0.8 });
    const compiled = new FadeIn('n', { runTimeMs: 400, rateFunc: rateFunctions.linear }).compile(base, 0);
    expect(applyTracks(base, compiled.tracks, 0).nodes[0].opacity).toBe(0);
    expect(applyTracks(base, compiled.tracks, 200).nodes[0].opacity).toBeCloseTo(0.5);
    expect(applyTracks(base, compiled.tracks, 400).nodes[0].opacity).toBeCloseTo(1);
  });

  it('FadeOut bitişte kaybolma olayı yayar', () => {
    const base = frameWith(square);
    const compiled = new FadeOut('n', { runTimeMs: 500 }).compile(base, 250);
    expect(compiled.events).toEqual([{ kind: 'disappear', nodeId: 'n', atMs: 750 }]);
    expect(applyTracks(base, compiled.tracks, 750).nodes[0].opacity).toBe(0);
  });

  it('Rotate ve ScaleInPlace mevcut değerin üzerine ekler', () => {
    const base = frameWith(square, { rotation: 0.5, scale: 2 });
    const rotate = new Rotate('n', Math.PI, { runTimeMs: 100, rateFunc: rateFunctions.linear }).compile(base, 0);
    const scale = new ScaleInPlace('n', 1.5, { runTimeMs: 100, rateFunc: rateFunctions.linear }).compile(base, 0);
    expect(applyTracks(base, rotate.tracks, 100).nodes[0].rotation).toBeCloseTo(0.5 + Math.PI);
    expect(applyTracks(base, scale.tracks, 100).nodes[0].scale).toBeCloseTo(3);
  });

  it('ApplyMatrix hedefi matrisle dönüştürür', () => {
    const base = frameWith(square);
    const matrix = Matrix3.translation(10, 5);
    const compiled = new ApplyMatrix('n', matrix, { runTimeMs: 1000, rateFunc: rateFunctions.linear }).compile(base, 0);
    const [, alignedTarget] = square.alignedWith(square.transformed(matrix));
    const end = applyTracks(base, compiled.tracks, 1000).nodes[0];
    expect(end.path.equals(alignedTarget, 1e-3)).toBe(true);
    expect(end.path.bounds?.minX).toBeCloseTo(10, 3);
  });

  it('ApplyFunction noktaları fonksiyonla eşler', () => {
    const base = frameWith(square);
    const compiled = new ApplyFunction('n', (point) => v2(point.x * 2, point.y), {
      runTimeMs: 1000,
      rateFunc: rateFunctions.linear,
    }).compile(base, 0);
    const end = applyTracks(base, compiled.tracks, 1000).nodes[0];
    expect(end.path.bounds?.maxX).toBeCloseTo(8, 3);
  });

  it('Indicate ölçeği şişirip geri getirir', () => {
    const base = frameWith(square);
    const compiled = new Indicate('n', 1.2).compile(base, 0);
    expect(applyTracks(base, compiled.tracks, 0).nodes[0].scale).toBeCloseTo(1);
    expect(applyTracks(base, compiled.tracks, 500).nodes[0].scale).toBeCloseTo(1.2);
    expect(applyTracks(base, compiled.tracks, 1000).nodes[0].scale).toBeCloseTo(1);
  });

  it('MoveAlongPath çevirimi yol üzerinde taşır', () => {
    const base = frameWith(square);
    const line = Path.builder().moveTo(0, 0).lineTo(10, 0).build();
    const compiled = new MoveAlongPath('n', line, { runTimeMs: 1000, rateFunc: rateFunctions.linear }).compile(base, 0);
    expect(applyTracks(base, compiled.tracks, 500).nodes[0].translation.x).toBeCloseTo(5, 2);
    expect(applyTracks(base, compiled.tracks, 1000).nodes[0].translation.x).toBeCloseTo(10, 2);
  });

  it('FadeIn tam opaklığa getirir ve görünürlük olayı yayar', () => {
    const base = frameWith(square, { opacity: 0 });
    const compiled = new FadeIn('n', { runTimeMs: 500 }).compile(base, 100);
    expect(compiled.events).toEqual([{ kind: 'appear', nodeId: 'n', atMs: 100 }]);
    expect(applyTracks(base, compiled.tracks, 600).nodes[0].opacity).toBe(1);
  });

  it('grup süresi gerçek iz uzunluğunu bildirir', () => {
    const base = frameWith(square);
    const group = new AnimationGroup([new Create('n', { runTimeMs: 1000 })], { runTimeMs: 100 });
    expect(group.compile(base, 0).durationMs).toBe(1000);
    const sequence = new Succession([new Create('n', { runTimeMs: 400 }), new FadeOut('n', { runTimeMs: 600 })], {
      runTimeMs: 50,
    });
    expect(sequence.compile(base, 0).durationMs).toBe(1000);
  });

  it('bilinmeyen düğümü açıkça reddeder', () => {
    const base = frameWith(square);
    expect(() => new Transform('missing', circle).compile(base, 0)).toThrow('Transform');
    expect(() => new Create('missing').compile(base, 0)).toThrow('Create');
  });

  it('AnimationGroup çocukları aynı anda başlatır', () => {
    const base = frameWith(square);
    const group = new AnimationGroup([new Create('n', { runTimeMs: 400 }), new FadeOut('n', { runTimeMs: 400 })]);
    const compiled = group.compile(base, 1000);
    const starts = compiled.tracks.map((track) => track.startMs);
    expect(starts).toEqual([1000, 1000]);
    expect(group.runTimeMs).toBe(400);
  });

  it('Succession ikinci animasyonu birincinin son halinden başlatır', () => {
    const base = frameWith(square);
    const middlePath = Path.fromShape(new Shape().moveTo(0, 0).lineTo(6, 0).lineTo(6, 6).lineTo(0, 6).close());
    const sequence = new Succession([
      new Transform('n', middlePath, { runTimeMs: 500, rateFunc: rateFunctions.linear }),
      new Transform('n', circle, { runTimeMs: 500, rateFunc: rateFunctions.linear }),
    ]);
    expect(sequence.runTimeMs).toBe(1000);
    const compiled = sequence.compile(base, 0);
    const [, alignedMiddle] = square.alignedWith(middlePath);
    const [, alignedCircle] = alignedMiddle.alignedWith(circle);
    const boundary = applyTracks(base, compiled.tracks, 500).nodes[0];
    expect(boundary.path.equals(alignedMiddle, 1e-3)).toBe(true);
    const end = applyTracks(base, compiled.tracks, 1000).nodes[0];
    expect(end.path.equals(alignedCircle, 1e-3)).toBe(true);
  });

  it('LaggedStart gecikmeli başlangıç üretir', () => {
    const base = frameWith(square);
    const lagged = new LaggedStart(
      [new Create('n', { runTimeMs: 1000 }), new FadeOut('n', { runTimeMs: 1000 }), new Rotate('n', 1, { runTimeMs: 1000 })],
      { lagRatio: 0.2 },
    );
    const compiled = lagged.compile(base, 0);
    expect(compiled.tracks.map((track) => track.startMs)).toEqual([0, 200, 400]);
    expect(lagged.runTimeMs).toBe(1400);
  });

  it('boş grup ve dizi güvenlidir', () => {
    const base = frameWith(square);
    expect(new AnimationGroup([]).compile(base, 0).tracks).toEqual([]);
    expect(new Succession([]).compile(base, 0).durationMs).toBe(0);
    expect(new LaggedStart([]).compile(base, 0).durationMs).toBe(0);
  });

  it('applyTracks çerçeveyi değiştirmeden döndürür', () => {
    const base = frameWith(square);
    expect(applyTracks(base, [], 100)).toBe(base);
    expect(nodeAt(base, 100).path).toBe(square);
  });
});
