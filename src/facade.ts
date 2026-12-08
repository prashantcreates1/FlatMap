import type { Point } from '../shared/model.ts';

export function divideOutline(outline: Point[], count: number): Point[][][] {
  if (outline.length < 3 || !Number.isInteger(count) || count < 1) {
    throw new Error('Close the outline and choose a valid floor range.');
  }
  if (count === 1) return [[outline]];
  const width = Math.max(...outline.map(p => p[0])) - Math.min(...outline.map(p => p[0]));
  const height = Math.max(...outline.map(p => p[1])) - Math.min(...outline.map(p => p[1]));
  const sides = sideEdges(outline).filter(edge => edge.bottom[1] - edge.top[1] > height * .25);
  const left = sides.filter(edge => edge.side === 'left').sort((a, b) =>
    (a.top[0] + a.bottom[0]) - (b.top[0] + b.bottom[0]))[0];
  const right = sides.filter(edge => edge.side === 'right').sort((a, b) =>
    (b.top[0] + b.bottom[0]) - (a.top[0] + a.bottom[0]))[0];
  if (width <= .001 || !left || !right) {
    throw new Error('Trace the four outside corners of the occupied floors, including the left and right sides.');
  }

  function chain(start: number, end: number, excluded: number) {
    const next = (start + 1) % outline.length;
    const step = next === excluded ? -1 : 1;
    const points = [outline[start]];
    for (let i = (start + step + outline.length) % outline.length; i !== end; i = (i + step + outline.length) % outline.length) {
      points.push(outline[i]);
    }
    points.push(outline[end]);
    if (points.some((point, index) => index > 0 && point[0] < points[index - 1][0] - 1e-6)) {
      throw new Error('Use one face or a continuous tower outline without cutouts.');
    }
    return points;
  }

  const top = chain(left.topIndex, right.topIndex, left.bottomIndex);
  const bottom = chain(left.bottomIndex, right.bottomIndex, left.topIndex);
  const fraction = (edge: Point[]) => edge.map(([x]) => (x - edge[0][0]) / (edge[edge.length - 1][0] - edge[0][0]));
  const topFractions = fraction(top), bottomFractions = fraction(bottom);
  const mix = (a: Point, b: Point, t: number): Point =>
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  function at(edge: Point[], positions: number[], t: number): Point {
    const i = positions.findIndex(p => p >= t);
    if (i <= 0) return edge[i === 0 ? 0 : edge.length - 1];
    return mix(edge[i - 1], edge[i], (t - positions[i - 1]) / (positions[i] - positions[i - 1]));
  }
  const pairedCorners = top.length === bottom.length && topFractions.every((value, i) => Math.abs(value - bottomFractions[i]) <= .15);
  const positions = [...new Set([...topFractions, ...bottomFractions])].sort((a, b) => a - b);
  const rails = pairedCorners ? top.map((point, i) => [point, bottom[i]]) :
    positions.map(t => [at(top, topFractions, t), at(bottom, bottomFractions, t)]);

  const boundaries = Array.from({ length: count + 1 }, (_, row) => rails.map(([a, b]) => mix(a, b, row / count)));
  return boundaries.slice(0, -1).map((upper, row) => {
    const ring = [...upper, ...boundaries[row + 1].toReversed()];
    const compact = ring.filter(([x, y], i) => {
      const [px, py] = ring[(i + ring.length - 1) % ring.length];
      return Math.hypot(x - px, y - py) > 1e-7;
    });
    if (compact.length < 3 || compact.length > 256) throw new Error('Simplify the outside outline and try dividing again.');
    return [compact];
  });
}

function sideEdges(outline: Point[]) {
  const center = outline.reduce((sum, point) => sum + point[0], 0) / outline.length;
  return outline.flatMap((start, index) => {
    const next = (index + 1) % outline.length;
    const end = outline[next];
    const [top, bottom] = start[1] < end[1] ? [start, end] : [end, start];
    const height = bottom[1] - top[1];
    if (height <= .001 || Math.abs(top[0] - bottom[0]) > Math.max(6, height * .65)) return [];
    const side = (top[0] + bottom[0]) / 2 < center ? 'left' : 'right';
    return [{ top, bottom, side, topIndex: start === top ? index : next, bottomIndex: start === top ? next : index }];
  });
}

export function alignToSavedSide(outline: Point[], savedShapes: Point[][]): Point[] | undefined {
  let best: { score: number; points: Point[] } | undefined;
  for (const edge of sideEdges(outline)) {
    for (const saved of savedShapes.flatMap(sideEdges)) {
      if (edge.side === saved.side) continue;
      const horizontal = Math.max(Math.abs(edge.top[0] - saved.top[0]), Math.abs(edge.bottom[0] - saved.bottom[0]));
      const vertical = Math.max(Math.abs(edge.top[1] - saved.top[1]), Math.abs(edge.bottom[1] - saved.bottom[1]));
      const height = Math.max(edge.bottom[1] - edge.top[1], saved.bottom[1] - saved.top[1]);
      if (horizontal > 18 || vertical > Math.max(24, height * 2.5)) continue;
      const score = horizontal * 2 + vertical;
      if (best && score >= best.score) continue;
      const points = [...outline];
      points[edge.topIndex] = saved.top;
      points[edge.bottomIndex] = saved.bottom;
      if (new Set(points.map(point => point.join(','))).size < 3) continue;
      best = { score, points };
    }
  }
  return best?.points;
}

export function divideApartments(shapes: Point[][], count: number, divisions?: number[]): Point[][][] {
  const x = shapes.flatMap(shape => shape.map(point => point[0]));
  const left = Math.min(...x), right = Math.max(...x);
  if (count < 1 || right - left < .001) throw new Error('The floor outline has no visible width.');
  const relative = divisions ?? Array.from({ length: count - 1 }, (_, index) => (index + 1) / count);
  if (relative.length !== count - 1 || relative.some((cut, index) =>
    !Number.isFinite(cut) || cut <= 0 || cut >= 1 || (index > 0 && cut <= relative[index - 1]))) {
    throw new Error('Keep the vertical cuts in order from left to right.');
  }
  const cuts = [left, ...relative.map(cut => left + (right - left) * cut), right];
  function clip(points: Point[], x: number, direction: number): Point[] {
    return points.flatMap((end, index) => {
      const start = points[(index + points.length - 1) % points.length];
      const a = (start[0] - x) * direction >= 0, b = (end[0] - x) * direction >= 0;
      const intersection: Point[] = a === b ? [] :
        [[x, start[1] + (end[1] - start[1]) * (x - start[0]) / (end[0] - start[0])]];
      return b ? [...intersection, end] : intersection;
    });
  }
  return cuts.slice(0, -1).map((lower, index) => {
    const pieces = shapes.map(shape => clip(clip(shape, lower, 1), cuts[index + 1], -1))
      .map(points => points.filter(([x, y], i) => {
        const [px, py] = points[(i + points.length - 1) % points.length];
        return Math.hypot(x - px, y - py) > 1e-7;
      })).filter(points => points.length > 2 && Math.abs(points.reduce((area, [x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length];
        return area + x * ny - y * nx;
      }, 0)) > 1e-6);
    if (!pieces.length) throw new Error('An apartment falls in a gap. Outline that apartment by hand.');
    if (pieces.some(points => points.length > 256)) throw new Error('Simplify the floor outline before dividing it.');
    return pieces;
  });
}

export function joinFloorFaces(faces: Point[][], saved: Point[][] = []) {
  const joined = faces.slice();
  const remaining = new Set(faces.map((_, index) => index));
  const anchors = saved.slice();
  let joinedSaved = false;

  if (anchors.length) {
    for (const index of remaining) {
      const aligned = alignToSavedSide(faces[index], saved);
      if (!aligned) continue;
      joined[index] = aligned;
      anchors.push(aligned);
      remaining.delete(index);
      joinedSaved = true;
    }
  }

  while (remaining.size) {
    let attached = false;
    for (const index of remaining) {
      const aligned = alignToSavedSide(faces[index], anchors);
      if (!aligned) continue;
      joined[index] = aligned;
      anchors.push(aligned);
      remaining.delete(index);
      attached = true;
    }
    if (!attached) {
      const index = remaining.values().next().value!;
      anchors.push(faces[index]);
      remaining.delete(index);
    }
  }

  return { faces: joined, joinedSaved };
}

export function divideFloorFaces(outlines: Point[][], count: number) {
  const divided = outlines.map(outline => divideOutline(outline, count));
  return Array.from({ length: count }, (_, index) => divided.flatMap(face => face[index]));
}
