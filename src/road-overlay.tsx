import { roadArrowPaths } from './map-symbols.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Point, ProjectAppearance } from '../shared/model.ts';

export function roadPath(points: Point[], handles: (Point | null)[] = []) {
  if (!points.length) return '';
  return 'M ' + points[0].join(' ') + points.slice(1).map((point, index) => {
    const start = points[index];
    const out = handles[index];
    const incoming = handles[index + 1];
    if (!out && !incoming) return ' L ' + point.join(' ');
    const a = out ? [start[0] + out[0], start[1] + out[1]] : start;
    const b = incoming ? [point[0] - incoming[0], point[1] - incoming[1]] : point;
    return ' C ' + a.join(' ') + ' ' + b.join(' ') + ' ' + point.join(' ');
  }).join('');
}

export function connectedRoadPaths(parts: Point[][], handlesFor: (index: number) => (Point | null)[] | undefined) {
  const remaining = parts.flatMap((points, index) => points.length < 2 ? [] : [{
    points,
    handles: points.map((_, i) => handlesFor(index)?.[i] ?? null),
  }]);
  const samePoint = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
  const endpointCounts = new Map<string, number>();
  for (const { points } of remaining) {
    for (const endpoint of [points[0], points.at(-1)!]) {
      const key = endpoint.join(',');
      endpointCounts.set(key, (endpointCounts.get(key) ?? 0) + 1);
    }
  }
  const paths: string[] = [];
  while (remaining.length) {
    const first = remaining.shift()!;
    let start = first.points[0];
    let finish = first.points.at(-1)!;
    let path = roadPath(first.points, first.handles);
    for (const prepend of [false, true]) {
      while (remaining.length) {
        const end = prepend ? start : finish;
        if (endpointCounts.get(end.join(',')) !== 2) break;
        const matches = remaining.filter(part => samePoint(end, part.points[0]) || samePoint(end, part.points.at(-1)!));
        if (matches.length !== 1) break;
        const part = matches[0];
        remaining.splice(remaining.indexOf(part), 1);
        const reverse = !samePoint(end, prepend ? part.points.at(-1)! : part.points[0]);
        const points = reverse ? [...part.points].reverse() : part.points;
        const handles = reverse ? [...part.handles].reverse().map((handle): Point | null =>
          handle && [-handle[0], -handle[1]]) : part.handles;
        // Joining SVG commands preserves each segment's tangent at the shared point.
        const next = roadPath(points, handles);
        if (prepend) {
          start = points[0];
          path = next + stripMove(path);
        } else {
          finish = points.at(-1)!;
          path += stripMove(next);
        }
      }
    }
    paths.push(path);
  }
  return paths;
}

function stripMove(path: string) {
  return path.replace(/^M [^ ]+ [^ ]+/, '');
}

export function RoadArrows({ path, direction = 'both', paused = false, icon = 'chevron', speed = 100, size = 100, count, fixedAtEnd, frameSize }: {
  path: string; direction?: 'both' | 'forward' | 'reverse'; paused?: boolean; icon?: ProjectAppearance['roadArrow']; speed?: number; size?: number; count?: number;
  fixedAtEnd?: boolean; frameSize?: { width: number; height: number };
}) {
  const metric = useRef<SVGPathElement>(null);
  const arrows = useRef<SVGGElement>(null);
  const elapsed = useRef(0);
  const [autoCount, setAutoCount] = useState(1);
  const markerCount = count ?? autoCount;
  const scaleX = frameSize ? 1000 / frameSize.width : 1;
  const scaleY = frameSize ? 1000 / frameSize.height : 1;
  useLayoutEffect(() => {
    if (!metric.current || !arrows.current) return;
    const line = metric.current;
    const length = line.getTotalLength();
    if (!length) return;
    const sampleCount = Math.min(256, Math.max(16, Math.ceil(length / 6)));
    const sampleStep = length / sampleCount;
    const screenDistances = [0];
    const samples = [line.getPointAtLength(0)];
    for (let index = 1; index <= sampleCount; index++) {
      const point = line.getPointAtLength(index * sampleStep);
      const last = samples[index - 1];
      screenDistances.push(screenDistances[index - 1] + Math.hypot((point.x - last.x) / scaleX, (point.y - last.y) / scaleY));
      samples.push(point);
    }
    const screenLength = screenDistances[sampleCount];
    if (!screenLength) return;
    if (count === undefined) setAutoCount(Math.max(1, Math.min(16, Math.round(screenLength / (direction === 'both' ? 150 : 95)))));
    const duration = count === undefined ? screenLength / .072 : 3800;
    const fadeLength = Math.min(22, screenLength * .2);
    const markers = [...arrows.current.children];
    let previous = performance.now();
    let frame = 0;

    function pointAtDistance(distance: number) {
      let low = 0;
      let high = sampleCount;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (screenDistances[middle] < distance) low = middle;
        else high = middle;
      }
      const span = screenDistances[high] - screenDistances[low];
      const fraction = span ? (distance - screenDistances[low]) / span : 0;
      const start = samples[low];
      const finish = samples[high];
      return { x: start.x + (finish.x - start.x) * fraction, y: start.y + (finish.y - start.y) * fraction };
    }

    function draw(time: number) {
      if (!paused) elapsed.current += Math.min(50, Math.max(0, time - previous)) * speed / 100;
      previous = time;
      markers.forEach((marker, index) => {
        const reverse = direction === 'reverse' || (direction === 'both' && index >= markerCount);
        const stagger = reverse && direction === 'both' ? .5 / markerCount : 0;
        const progress = fixedAtEnd ? 1 : (elapsed.current / duration + (index % markerCount + .5) / markerCount + stagger) % 1;
        const distance = (reverse ? 1 - progress : progress) * screenLength;
        const center = pointAtDistance(distance);
        const from = pointAtDistance(Math.max(0, distance - 4));
        const to = pointAtDistance(Math.min(screenLength, distance + 4));
        const rotation = Math.atan2((to.y - from.y) / scaleY, (to.x - from.x) / scaleX) * 180 / Math.PI + (reverse ? 180 : 0);
        marker.setAttribute('transform', `translate(${center.x} ${center.y}) scale(${scaleX} ${scaleY}) rotate(${rotation}) scale(${size / 100})`);
        marker.setAttribute('opacity', String(paused || fixedAtEnd ? 1 : Math.min(1, distance / fadeLength, (screenLength - distance) / fadeLength)));
      });
      if (!paused && !fixedAtEnd) frame = requestAnimationFrame(draw);
    }

    draw(previous);
    return () => cancelAnimationFrame(frame);
  }, [path, direction, paused, speed, size, count, markerCount, fixedAtEnd, scaleX, scaleY]);
  return <g aria-hidden="true" className="map-road-arrows">
    <path ref={metric} d={path} visibility="hidden" />
    <g ref={arrows}>{Array.from({ length: direction === 'both' ? markerCount * 2 : markerCount }, (_, index) => <g key={index}>
      <path d={roadArrowPaths[icon]} className="map-road-arrow-shadow" vectorEffect="non-scaling-stroke" />
      <path d={roadArrowPaths[icon]} className="map-road-arrow" vectorEffect="non-scaling-stroke" />
    </g>)}</g>
  </g>;
}

const roadColors = ['#f4b956', '#ef646c', '#38db79', '#37c9e6', '#80a8ff', '#c29bf2', '#f4f6fb'];

export function OutlineColor({ label, color, visualPicker, onChange }: {
  label: string; color: string; visualPicker?: boolean; onChange(color: string): void;
}) {
  const [draft, setDraft] = useState<string>();
  const text = draft ?? color;
  return <fieldset className="road-color-field">
    <legend>{label}</legend>
    <div className="road-color-swatches">{roadColors.map(value =>
      <button key={value} type="button" className="road-color-swatch" style={{ background: value }}
        title={value} aria-label={label + ' ' + value} aria-pressed={value.toLowerCase() === color.toLowerCase()}
        onClick={() => { setDraft(undefined); onChange(value); }} />)}</div>
    {visualPicker ? <label className="outline-custom-color">
      <input type="color" value={color} onChange={event => onChange(event.currentTarget.value)} />
      Custom color
    </label> : <label>Custom hex color
      <input value={text} placeholder="#f4b956" maxLength={7} spellCheck={false}
        aria-invalid={Boolean(text) && !/^#[0-9a-f]{6}$/i.test(text)}
        onChange={event => {
          const value = event.target.value;
          setDraft(value);
          if (/^#[0-9a-f]{6}$/i.test(value)) onChange(value);
        }}
        onBlur={() => setDraft(undefined)} />
    </label>}
  </fieldset>;
}
