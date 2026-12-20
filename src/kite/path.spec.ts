import { Matrix3, v2 } from '../dot';
import { Path } from './path';
import { Shape } from './shape';

describe('Path', () => {
  it('builder ile kübik alt yollar üretir', () => {
    const path = Path.builder().moveTo(0, 0).lineTo(10, 0).lineTo(10, 10).close().build();
    expect(path.segmentCount).toBe(3);
    expect(path.subpathCount).toBe(1);
    expect(path.pointCount).toBe(10);
    expect(path.toSVG()).toBe('M 0 0 C 3.3333332538604736 0 6.666666507720947 0 10 0 C 10 3.3333332538604736 10 6.666666507720947 10 10 C 6.666666507720947 6.666666507720947 3.3333332538604736 3.3333332538604736 0 0 Z');
  });

  it('Shape komutlarını yola çevirir', () => {
    const path = Path.fromShape(Shape.rect(0, 0, 10, 5));
    expect(path.subpathCount).toBe(1);
    expect(path.segmentCount).toBe(4);
    expect(path.bounds).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });
    expect(path.isEmpty).toBe(false);
  });

  it('quadratic eğriyi kübike yükseltir ve geometriyi korur', () => {
    const path = Path.fromShape(Shape.circle(5, 5, 3));
    expect(path.segmentCount).toBe(4);
    expect(path.bounds?.minX).toBeCloseTo(2);
    expect(path.bounds?.maxY).toBeCloseTo(8);
  });

  it('uzunluk ve nokta konumları', () => {
    const line = Path.builder().moveTo(0, 0).lineTo(10, 0).build();
    expect(line.length).toBeCloseTo(10, 4);
    expect(line.pointAt(0).x).toBeCloseTo(0, 4);
    expect(line.pointAt(0.5).x).toBeCloseTo(5, 3);
    expect(line.pointAt(1).x).toBeCloseTo(10, 4);
    expect(line.tangentAt(0.5).x).toBeCloseTo(1, 4);
  });

  it('kısmi yol kesip açar', () => {
    const line = Path.builder().moveTo(0, 0).lineTo(10, 0).build();
    const half = line.partial(0, 0.5);
    expect(half.length).toBeCloseTo(5, 4);
    expect(half.subpathCount).toBe(1);
    expect(line.partial(0.5, 0.5).isEmpty).toBe(true);
    expect(line.partial(0, 1)).toBe(line);
  });

  it('kapalı yolu kısmi çizimde açar', () => {
    const square = Path.fromShape(Shape.rect(0, 0, 4, 4));
    const partial = square.partial(0, 0.5);
    expect(partial.toSVG().endsWith('Z')).toBe(false);
    expect(partial.segmentCount).toBe(2);
  });

  it('nokta fonksiyonu ile eşler', () => {
    const path = Path.builder().moveTo(1, 2).lineTo(3, 4).build();
    const mapped = path.mapped((point) => v2(point.x + 10, point.y - 1));
    expect(mapped.equals(path.transformed(Matrix3.translation(10, -1)), 1e-4)).toBe(true);
  });

  it('kısmi aralığı doğru keser', () => {
    const line = Path.builder().moveTo(0, 0).lineTo(10, 0).build();
    const middle = line.partial(0.25, 0.5);
    expect(middle.bounds?.minX).toBeCloseTo(2.5);
    expect(middle.bounds?.maxX).toBeCloseTo(5);
    const late = line.partial(0.5, 0.75);
    expect(late.bounds?.minX).toBeCloseTo(5);
    expect(late.bounds?.maxX).toBeCloseTo(7.5);
  });

  it('boş ve tek noktalı yolları hizalar', () => {
    const line = Path.builder().moveTo(0, 0).lineTo(10, 0).build();
    const [fromEmpty, toLine] = new Path().alignedWith(line);
    expect(fromEmpty.pointCount).toBe(toLine.pointCount);
    expect(new Path().interpolate(line, 1).equals(line, 1e-5)).toBe(true);

    const single = new Path([Float32Array.from([1, 2])]);
    const [a, b] = single.alignedWith(line);
    expect(a.pointCount).toBe(b.pointCount);
    expect(a.pointCount).toBeGreaterThanOrEqual(4);
  });

  it('kapalı bayraklarını interpolasyon oranına göre seçer', () => {
    const open = Path.builder().moveTo(0, 0).lineTo(4, 0).lineTo(4, 4).build();
    const closed = Path.fromShape(Shape.rect(0, 0, 4, 4));
    expect(open.interpolate(closed, 0).toData().closed).toEqual([false]);
    expect(open.interpolate(closed, 1).toData().closed).toEqual([true]);
    expect(closed.interpolate(open, 0).toData().closed).toEqual([true]);
    expect(closed.interpolate(open, 1).toData().closed).toEqual([false]);
    expect(closed.partial(0, 1).toData().closed).toEqual([true]);
  });

  it('affine dönüşüm uygular', () => {
    const path = Path.builder().moveTo(1, 1).lineTo(2, 1).build();
    const moved = path.transformed(Matrix3.translation(10, 5));
    expect(moved.bounds).toEqual({ minX: 11, minY: 6, maxX: 12, maxY: 6 });
  });

  it('farklı nokta sayılı yolları hizalar', () => {
    const square = Path.fromShape(Shape.rect(0, 0, 4, 4));
    const circle = Path.fromShape(Shape.circle(2, 2, 2));
    const [a, b] = square.alignedWith(circle);
    expect(a.pointCount).toBe(b.pointCount);
    expect(a.pointCount).toBeGreaterThanOrEqual(square.pointCount);
    expect(a.bounds?.maxX).toBeCloseTo(4);
    expect(b.bounds?.maxX).toBeCloseTo(4);
  });

  it('şekiller arasında morph yapar', () => {
    const square = Path.fromShape(Shape.rect(0, 0, 4, 4));
    const circle = Path.fromShape(Shape.circle(2, 2, 2));
    const start = square.interpolate(circle, 0);
    const end = square.interpolate(circle, 1);
    const middle = square.interpolate(circle, 0.5);
    expect(start.equals(square, 1e-4)).toBe(true);
    expect(end.equals(circle, 1e-4)).toBe(true);
    expect(middle.pointCount).toBe(start.pointCount);
    expect(middle.bounds?.maxX).toBeGreaterThan(3.5);
    expect(middle.bounds?.maxX).toBeLessThan(4.5);
  });

  it('alt yol sayısı farklı olduğunda düzleştirir', () => {
    const two = Path.builder().moveTo(0, 0).lineTo(1, 0).moveTo(0, 1).lineTo(1, 1).build();
    const one = Path.builder().moveTo(0, 0).lineTo(1, 1).build();
    const [a, b] = two.alignedWith(one);
    expect(a.subpathCount).toBe(1);
    expect(b.subpathCount).toBe(1);
    expect(a.pointCount).toBe(b.pointCount);
  });

  it('hizalanmamış yolları interpolateAligned reddeder', () => {
    const a = Path.builder().moveTo(0, 0).lineTo(1, 0).build();
    const b = Path.builder().moveTo(0, 0).lineTo(1, 0).lineTo(1, 1).build();
    expect(() => a.interpolateAligned(b, 0.5)).toThrow(RangeError);
  });

  it('veriye çevirip geri yükler', () => {
    const path = Path.fromShape(Shape.polygon([v2(0, 0), v2(4, 0), v2(4, 3)]));
    const restored = Path.fromData(path.toData());
    expect(restored.equals(path)).toBe(true);
    expect(restored.toSVG()).toBe(path.toSVG());
  });

  it('bozuk alt yolu reddeder', () => {
    expect(() => new Path([Float32Array.from([0, 0, 1])])).toThrow(RangeError);
    expect(() => new Path([Float32Array.from([0, 0, 1, 1])])).toThrow(RangeError);
  });

  it('boş yolu güvenle temsil eder', () => {
    const empty = new Path();
    expect(empty.isEmpty).toBe(true);
    expect(empty.bounds).toBeNull();
    expect(empty.toSVG()).toBe('');
    expect(empty.pointAt(0.5).equals(v2(0, 0))).toBe(true);
  });
});
