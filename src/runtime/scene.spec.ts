import { v2 } from '../dot';
import { Path } from '../kite/path';
import { Shape } from '../kite/shape';
import { Create, FadeIn, FadeOut, Transform } from '../twixt/animation';
import { rateFunctions } from '../twixt/rate-functions';
import { Camera } from '../scenery/camera';
import { Scene, SceneNode, drawOrder, evaluateScene, frameToRenderList, nodeMatrix, resolveCamera, resolvedPath } from './scene';

const square = Path.fromShape(new Shape().moveTo(0, 0).lineTo(4, 0).lineTo(4, 4).lineTo(0, 4).close());
const wide = Path.fromShape(new Shape().moveTo(0, 0).lineTo(10, 0).lineTo(10, 4).lineTo(0, 4).close());

describe('Scene', () => {
  it('düğüm ekler ve varsayılan durumu çözer', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square, { z: 2, style: { stroke: '#000' } }));
    const frame = scene.frame();
    expect(frame.timeMs).toBe(0);
    expect(frame.nodes).toHaveLength(1);
    expect(frame.nodes[0]).toMatchObject({ id: 'n', opacity: 1, drawProgress: 1, rotation: 0, scale: 1, visible: true, z: 2 });
  });

  it('oynatılan animasyonu izlere yazar ve zamanı ilerletir', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    const frame = scene.play(new Transform('n', wide, { runTimeMs: 1000, rateFunc: rateFunctions.linear }));
    expect(scene.timeMs).toBe(1000);
    expect(frame.nodes[0].path.bounds?.maxX).toBeCloseTo(10, 3);

    const half = scene.evaluate(500);
    expect(half.nodes[0].path.bounds?.maxX).toBeGreaterThan(4);
    expect(half.nodes[0].path.bounds?.maxX).toBeLessThan(10);
  });

  it('geçmişi sonradan oynatılan animasyondan etkilenmez', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new Transform('n', wide, { runTimeMs: 1000, rateFunc: rateFunctions.linear }));
    const early = scene.evaluate(500);
    scene.play(new FadeOut('n', { runTimeMs: 500 }));
    const later = scene.evaluate(500);
    expect(later).toEqual(early);
  });

  it('seek aynı zaman için aynı kareyi verir', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new Transform('n', wide, { runTimeMs: 1000 }));
    const first = scene.seek(750);
    scene.seek(2000);
    const second = scene.seek(750);
    expect(second).toEqual(first);
  });

  it('görünürlüğü olaylardan çözer', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new FadeOut('n', { runTimeMs: 1000 }));
    expect(scene.evaluate(500).nodes[0].visible).toBe(true);
    expect(scene.evaluate(1000).nodes[0].visible).toBe(false);
    expect(scene.evaluate(0).nodes[0].visible).toBe(true);
  });

  it('sonradan eklenen düğümü geçmişte gizler', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.wait(500);
    scene.add(new SceneNode('n', square));
    expect(scene.evaluate(0).nodes[0].visible).toBe(false);
    expect(scene.evaluate(500).nodes[0].visible).toBe(true);
  });

  it('zamanı sahne süresine kırpar', () => {
    const scene = new Scene({ durationMs: 2000 });
    expect(scene.seek(5000).timeMs).toBe(2000);
    expect(scene.seek(-5).timeMs).toBe(0);
    scene.wait(10_000);
    expect(scene.timeMs).toBe(2000);
  });

  it('IR üzerinden saf değerlendirme yapar', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new Transform('n', wide, { runTimeMs: 1000, rateFunc: rateFunctions.linear }));
    const ir = scene.getIR();
    expect(evaluateScene(ir, 0).nodes[0].path.equals(square, 1e-3)).toBe(true);
    expect(evaluateScene(ir, 1000).nodes[0].path.bounds?.maxX).toBeCloseTo(10, 3);
    expect(ir.tracks).toHaveLength(1);
    expect(ir.events).toHaveLength(1);
  });

  it('bilinmeyen düğüme ait izi yok sayar', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new Transform('n', wide, { runTimeMs: 1000 }));
    const ir = scene.getIR();
    const foreign = { ...ir, tracks: ir.tracks.map((track) => ({ ...track, nodeId: 'other' })) };
    expect(() => evaluateScene(foreign, 500)).not.toThrow();
  });

  it('çizim ilerlemesini yola uygular', () => {
    const node = new SceneNode('n', square, { drawProgress: 0.5 }).toState();
    const half = resolvedPath(node);
    expect(half.segmentCount).toBe(2);
    const full = resolvedPath(new SceneNode('n', square).toState());
    expect(full).toBe(square);
  });

  it('düğüm matrisini kurar', () => {
    const node = new SceneNode('n', square, { translation: v2(10, 5), rotation: Math.PI / 2, scale: 2 }).toState();
    const matrix = nodeMatrix(node);
    const point = matrix.transformPoint(v2(1, 0));
    expect(point.x).toBeCloseTo(10);
    expect(point.y).toBeCloseTo(7);
  });

  it('kamera hareketini kaydeder ve zaman içinde çözer', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.cameraTo({ center: v2(10, 0), zoom: 2 }, { durationMs: 1000, rateFunc: rateFunctions.linear });
    expect(scene.timeMs).toBe(0);
    expect(scene.cameraAt(0).center.x).toBeCloseTo(0);
    expect(scene.cameraAt(500).center.x).toBeCloseTo(5);
    expect(scene.cameraAt(500).zoom).toBeCloseTo(1.5);
    expect(scene.cameraAt(1000).center.x).toBeCloseTo(10);
    expect(scene.cameraAt(5000).zoom).toBeCloseTo(2);
  });

  it('değerlendirilen kare kamerayı taşır', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.cameraTo({ zoom: 3 }, { durationMs: 1000 });
    expect(scene.evaluate(0).camera.zoom).toBeCloseTo(1);
    expect(scene.evaluate(1000).camera.zoom).toBeCloseTo(3);
  });

  it('kamera izleri düğüm izlerinden bağımsızdır', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.cameraTo({ center: v2(5, 5) }, { durationMs: 1000, rateFunc: rateFunctions.linear });
    scene.play(new Transform('n', wide, { runTimeMs: 1000, rateFunc: rateFunctions.linear }));
    const frame = scene.evaluate(500);
    expect(frame.nodes[0].path.bounds?.maxX).toBeGreaterThan(4);
    expect(frame.camera.center.x).toBeCloseTo(2.5);
    expect(frame.camera.center.y).toBeCloseTo(2.5);
  });

  it('kamera izleri sırayla birikir', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.cameraTo({ center: v2(4, 0) }, { durationMs: 1000, rateFunc: rateFunctions.linear });
    scene.wait(1000);
    scene.cameraTo({ center: v2(4, 8) }, { durationMs: 1000, rateFunc: rateFunctions.linear });
    const state = scene.cameraAt(1500);
    expect(state.center.x).toBeCloseTo(4);
    expect(state.center.y).toBeCloseTo(4);
  });

  it('iz yoksa varsayılan kameranın kopyasını döndürür', () => {
    const camera = resolveCamera([], 100);
    expect(camera.zoom).toBe(1);
    expect(camera.center).toEqual(v2(0, 0));
    expect(camera.frameWidth).toBeCloseTo(14.22);
    camera.zoom = 5;
    expect(resolveCamera([], 100).zoom).toBe(1);
  });

  it('kareyi vektör render listesine indirir', () => {
    const scene = new Scene();
    scene.add(new SceneNode('n', square, { translation: v2(5, 5), style: { stroke: '#000', strokeWidth: 2 } }));
    const elements = frameToRenderList(scene.frame());
    expect(elements).toHaveLength(1);
    const element = elements[0];
    expect(element.type).toBe('vector');
    if (element.type === 'vector') {
      expect(element.transform).toBe('matrix(1 0 0 1 5 5)');
      expect(element.stroke).toBe('#000');
      expect(element.strokeWidth).toBe(2);
      expect(element.opacity).toBeUndefined();
    }
  });

  it('render listesi z sırasını korur', () => {
    const scene = new Scene();
    scene.add(new SceneNode('front', square, { z: 2 }), new SceneNode('back', wide, { z: -1 }));
    const widths = frameToRenderList(scene.frame()).map((element) => (element.type === 'vector' ? element.path.bounds?.maxX : undefined));
    expect(widths).toEqual([10, 4]);
  });

  it('görünmez ve saydam düğümleri atlar', () => {
    const scene = new Scene();
    scene.add(new SceneNode('hidden', square, { opacity: 0 }), new SceneNode('shown', square));
    scene.play(new FadeOut('shown', { runTimeMs: 100 }));
    expect(frameToRenderList(scene.evaluate(100))).toHaveLength(0);
    expect(frameToRenderList(scene.evaluate(0))).toHaveLength(1);
  });

  it('kamera dışındaki düğümleri eler', () => {
    const scene = new Scene();
    scene.add(new SceneNode('near', square), new SceneNode('far', square, { translation: v2(1000, 1000) }));
    const camera = new Camera();
    expect(frameToRenderList(scene.frame(), camera)).toHaveLength(1);
    expect(frameToRenderList(scene.frame())).toHaveLength(2);
  });

  it('opaklığı ve kısmi çizimi render listesine taşır', () => {
    const scene = new Scene();
    scene.add(new SceneNode('n', square, { opacity: 0.4, drawProgress: 0.5 }));
    const element = frameToRenderList(scene.frame())[0];
    if (element.type === 'vector') {
      expect(element.opacity).toBe(0.4);
      expect(element.path.segmentCount).toBe(2);
      expect(element.transform).toBeUndefined();
    }
  });

  it('getIR canlı sahneyi paylaşmaz', () => {
    const scene = new Scene();
    scene.add(new SceneNode('n', square));
    const ir = scene.getIR();
    scene.play(new Create('n'));
    expect(ir.tracks).toHaveLength(0);
    expect(ir.events).toHaveLength(1);
  });

  it('FadeOut sonrası FadeIn düğümü geri getirir', () => {
    const scene = new Scene({ durationMs: 10_000 });
    scene.add(new SceneNode('n', square));
    scene.play(new FadeOut('n', { runTimeMs: 500, rateFunc: rateFunctions.linear }));
    scene.play(new FadeIn('n', { runTimeMs: 500, rateFunc: rateFunctions.linear }));
    const end = scene.evaluate(2000);
    expect(end.nodes[0].visible).toBe(true);
    expect(end.nodes[0].opacity).toBeCloseTo(1);
  });

  it('kamera izlerini kronolojik uygular', () => {
    const scene = new Scene();
    scene.cameraTo({ center: v2(10, 0) }, { startMs: 500, durationMs: 500, rateFunc: rateFunctions.linear });
    scene.cameraTo({ center: v2(0, 10) }, { startMs: 0, durationMs: 1000, rateFunc: rateFunctions.linear });
    const state = scene.cameraAt(1000);
    expect(state.center.x).toBeCloseTo(10);
    expect(state.center.y).toBeCloseTo(0);
  });

  it('çizim sırasını z indeksine göre verir', () => {
    const scene = new Scene();
    scene.add(new SceneNode('back', square, { z: -1 }), new SceneNode('front', square, { z: 3 }));
    expect(drawOrder(scene.frame()).map((node) => node.id)).toEqual(['back', 'front']);
  });
});
