import type { Hotspot, Point, Section } from '../shared/model.ts';

function hull(points: Point[]) {
  const sorted = [...new Map(points.map(point => [point.join(','), point])).values()]
    .sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  function edge(vertices: Point[]) {
    const result: Point[] = [];
    for (const point of vertices) {
      while (result.length > 1) {
        const [a, b] = result.slice(-2);
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        result.pop();
      }
      result.push(point);
    }
    return result.slice(0, -1);
  }
  return [...edge(sorted), ...edge(sorted.toReversed())];
}

export function siteTowerOutlines(hotspots: Hotspot[], sections: Section[]): Hotspot[] {
  const byId = new Map(sections.map(scene => [scene.id, scene]));
  const authored = new Map<string, Hotspot[]>();
  for (const item of hotspots) {
    if (item.kind !== 'Tower' || !item.targetId || byId.get(item.targetId)?.kind !== 'Tower') continue;
    const outlines = authored.get(item.targetId) ?? [];
    outlines.push(item);
    authored.set(item.targetId, outlines);
  }
  const manual = [...authored.values()].map(([first, ...rest]) => rest.length || first.polygons.length
    ? { ...first, points: hull([first, ...rest].flatMap(item => [item.points, ...item.polygons]).flat()), polygons: [] }
    : first);
  const vertices = new Map<string, Point[]>();
  for (const item of hotspots) {
    const target = item.targetId ? byId.get(item.targetId) : undefined;
    const floor = target?.kind === 'Unit' && target.parentId ? byId.get(target.parentId) : target;
    const towerId = floor?.kind === 'Floor' ? floor.parentId : null;
    if (!towerId || authored.has(towerId) || byId.get(towerId)?.kind !== 'Tower') continue;
    const points = vertices.get(towerId) ?? [];
    points.push(...item.points, ...item.polygons.flat());
    vertices.set(towerId, points);
  }
  const inferred: Hotspot[] = [];
  for (const [towerId, corners] of vertices) {
    const points = hull(corners);
    if (points.length < 3) continue;
    inferred.push({
      id: towerId, targetId: towerId, label: byId.get(towerId)!.name, kind: 'Tower', points,
      polygons: [], color: null, polygonColors: [], polygonNames: [], status: 'Unspecified', towerId: null,
    });
  }
  return [...manual, ...inferred];
}
