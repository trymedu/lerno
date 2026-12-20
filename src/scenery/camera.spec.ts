import { Matrix3, v2 } from '../dot';
import { Camera } from './camera';

describe('Camera', () => {
  it('merkezi viewport merkezine eşler', () => {
    const camera = new Camera();
    const center = camera.sceneToView(v2(0, 0));
    expect(center.x).toBeCloseTo(960);
    expect(center.y).toBeCloseTo(540);
  });

  it('y eksenini çevirir', () => {
    const camera = new Camera();
    const up = camera.sceneToView(v2(0, 1));
    expect(up.y).toBeLessThan(540);
    expect(540 - up.y).toBeCloseTo(135);
  });

  it('ölçek viewport yüksekliğine göre hesaplanır', () => {
    const camera = new Camera({ viewportWidth: 800, viewportHeight: 600, frameHeight: 6 });
    expect(camera.scale).toBe(100);
    expect(camera.aspectRatio).toBeCloseTo(800 / 600);
  });

  it('gidiş dönüş aynı noktayı verir', () => {
    const camera = new Camera({ frameCenter: v2(3, -2), zoom: 2 });
    const point = v2(-1.5, 4);
    const roundTrip = camera.viewToScene(camera.sceneToView(point));
    expect(roundTrip.x).toBeCloseTo(point.x, 6);
    expect(roundTrip.y).toBeCloseTo(point.y, 6);
  });

  it('zoom merkezden uzaklığı büyütür', () => {
    const camera = new Camera();
    const plain = camera.sceneToView(v2(1, 0)).x - 960;
    camera.setZoom(2);
    const zoomed = camera.sceneToView(v2(1, 0)).x - 960;
    expect(zoomed).toBeCloseTo(plain * 2);
  });

  it('moveTo çerçeveyi taşır', () => {
    const camera = new Camera({ frameWidth: 4, frameHeight: 2 });
    camera.moveTo(v2(10, 5));
    expect(camera.frameBounds).toEqual({ minX: 8, minY: 4, maxX: 12, maxY: 6 });
    expect(camera.sceneToView(v2(10, 5)).x).toBeCloseTo(960);
  });

  it('çerçeve kesişimini test eder', () => {
    const camera = new Camera({ frameWidth: 4, frameHeight: 4 });
    expect(camera.isInFrame({ minX: 1, minY: 1, maxX: 2, maxY: 2 })).toBe(true);
    expect(camera.isInFrame({ minX: 1, minY: 1, maxX: 9, maxY: 9 })).toBe(true);
    expect(camera.isInFrame({ minX: 5, minY: 5, maxX: 9, maxY: 9 })).toBe(false);
  });

  it('viewMatrix sahne dönüşümüyle aynı sonucu verir', () => {
    const camera = new Camera({ frameCenter: v2(1, 2), zoom: 1.5 });
    const point = v2(4, -3);
    const viaMatrix = camera.viewMatrix.transformPoint(point);
    const viaMethod = camera.sceneToView(point);
    expect(viaMatrix.x).toBeCloseTo(viaMethod.x);
    expect(viaMatrix.y).toBeCloseTo(viaMethod.y);
  });

  it('önce uygulanmış dönüşümü kabul eder', () => {
    const camera = new Camera();
    const shifted = camera.sceneToView(v2(0, 0), Matrix3.translation(2, 0));
    expect(shifted.x).toBeCloseTo(960 + 2 * camera.scaleX);
  });

  it('viewport oranından kamera kurar', () => {
    const camera = Camera.fromAspect(800, 400, 4);
    expect(camera.frameWidth).toBe(8);
    expect(camera.frameHeight).toBe(4);
    expect(camera.aspectRatio).toBe(2);
  });

  it('zoom çerçeve kesişimini büyütür', () => {
    const camera = new Camera({ frameWidth: 4, frameHeight: 4, zoom: 0.5 });
    expect(camera.isInFrame({ minX: 3, minY: 0, maxX: 3.2, maxY: 0.2 })).toBe(true);
    camera.setZoom(2);
    expect(camera.isInFrame({ minX: 3, minY: 0, maxX: 3.2, maxY: 0.2 })).toBe(false);
  });

  it('viewport oranı farklıyken çerçeveyi tam doldurur', () => {
    const camera = new Camera({ frameWidth: 4, frameHeight: 4, viewportWidth: 800, viewportHeight: 400 });
    const inside = camera.sceneToView(v2(1.9, 1.9));
    expect(inside.x).toBeGreaterThan(0);
    expect(inside.x).toBeLessThan(800);
    expect(inside.y).toBeGreaterThan(0);
    expect(inside.y).toBeLessThan(400);
    expect(camera.sceneToView(v2(2.5, 0)).x).toBeGreaterThan(800);
    expect(camera.isInFrame({ minX: 2.4, minY: -0.1, maxX: 2.6, maxY: 0.1 })).toBe(false);
  });

  it('varsayılan kamera durumu paylaşılmaz', () => {
    const state = new Camera().state;
    state.zoom = 5;
    expect(new Camera().zoom).toBe(1);
  });

  it('geçersiz ölçüleri reddeder', () => {
    expect(() => new Camera({ frameWidth: 0 })).toThrow(RangeError);
    expect(() => new Camera({ viewportHeight: -1 })).toThrow(RangeError);
    expect(() => new Camera().resize(0, 100)).toThrow(RangeError);
  });
});
