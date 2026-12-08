import type { Point } from '../shared/model.ts';

export function moveVertices(shapes: Point[][], selected: Set<string>, anchor: Point, destination: Point): Point[][] {
  const group = shapes.flatMap((points, shape) => points.filter((_, index) => selected.has(shape + ':' + index)));
  const limit = (value: number, coordinates: number[]) =>
    Math.max(-Math.min(...coordinates), Math.min(1000 - Math.max(...coordinates), value));
  const dx = limit(destination[0] - anchor[0], group.map(point => point[0]));
  const dy = limit(destination[1] - anchor[1], group.map(point => point[1]));
  return shapes.map((points, shape) => points.map(([x, y], index) =>
    selected.has(shape + ':' + index) ? [x + dx, y + dy] : [x, y]));
}

export function snapVertex(point: Point, candidates: Point[], width: number, height: number, radius = 10): Point | undefined {
  let nearest: Point | undefined;
  let limit = radius;
  for (const candidate of candidates) {
    const distance = Math.hypot((candidate[0] - point[0]) * width / 1000, (candidate[1] - point[1]) * height / 1000);
    if (distance < limit) {
      nearest = candidate;
      limit = distance;
    }
  }
  return nearest;
}

export function nearestEdge(shapes: Point[][], [x, y]: Point, width: number, height: number, closed = true) {
  let nearest: { shape: number; index: number; point: Point } | undefined;
  let limit = 10;
  shapes.forEach((points, shape) => points.forEach(([ax, ay], index) => {
    if (points.length >= 256 || (!closed && index === points.length - 1)) return;
    const [bx, by] = points[(index + 1) % points.length];
    const dx = (bx - ax) * width / 1000, dy = (by - ay) * height / 1000;
    const px = (x - ax) * width / 1000, py = (y - ay) * height / 1000;
    const t = (px * dx + py * dy) / (dx * dx + dy * dy);
    if (!(t > .001 && t < .999)) return;
    const distance = Math.hypot(px - dx * t, py - dy * t);
    if (distance < limit) {
      limit = distance;
      nearest = { shape, index: index + 1, point: [ax + (bx - ax) * t, ay + (by - ay) * t] };
    }
  }));
  return nearest;
}

export function outlineLabelPosition(points: Point[]) {
  if (points.length < 3) return undefined;
  const top = Math.min(...points.map(point => point[1]));
  const bottom = Math.max(...points.map(point => point[1]));
  for (const fraction of [.5, .35, .65]) {
    const y = top + (bottom - top) * fraction;
    const cuts = points.flatMap(([x, startY], index) => {
      const [nextX, endY] = points[(index + 1) % points.length];
      return (startY > y) === (endY > y) ? [] :
        [x + (nextX - x) * (y - startY) / (endY - startY)];
    }).sort((a, b) => a - b);
    const segments = cuts.filter((_, index) => index % 2 === 0)
      .map((left, i) => ({ left, width: cuts[i * 2 + 1] - left }))
      .sort((a, b) => b.width - a.width);
    if (segments[0]?.width > 0) return {
      x: segments[0].left + segments[0].width / 2, y, width: segments[0].width,
    };
  }
  return undefined;
}

export function outlineContains(points: Point[], [x, y]: Point) {
  let inside = false;
  points.forEach(([ax, ay], index) => {
    const [bx, by] = points[(index + 1) % points.length];
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  });
  return inside;
}
