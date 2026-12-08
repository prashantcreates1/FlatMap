import { useEffect, useState } from 'react';
import type { Section } from '../shared/model.ts';

export function SceneCompass({ angle, size }: { angle: number; size?: number }) {
  const [rotation, setRotation] = useState(angle);
  useEffect(() => {
    setRotation(previous => {
      const heading = (previous % 360 + 360) % 360;
      return previous + (angle - heading + 540) % 360 - 180;
    });
  }, [angle]);
  const caption = 'North · ' + angle + '° clockwise from the top of this view';
  return <span className={'scene-compass' + (size != null ? ' sized-compass' : '')}
    style={size != null ? { width: 96 * size / 100 } : undefined} role="img" aria-label={caption} title={caption}>
    <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
      <circle cx="22" cy="22" r="20.5" fill="var(--visitor-glass-active, #243346)" stroke="#ffffff55" />
      <g style={{ transform: 'rotate(' + rotation + 'deg)' }}>
        <text x="22" y="7.5" textAnchor="middle" fill="currentColor" fontSize="6.5" fontWeight="700">N</text>
        <path d="M22 9 24.6 22 19.4 22Z" fill="#fe191a" />
        <path d="M22 35 19.4 22 24.6 22Z" fill="#fff" />
      </g>
    </svg>
  </span>;
}

export function NorthSettings({ scene, angleCount, busy, save }: {
  scene: Section; angleCount: number; busy: boolean;
  save(angle: number | null, step?: number, linked?: boolean): Promise<void>;
}) {
  const [angle, setAngle] = useState(scene.northAngle ?? 0);
  const [step, setStep] = useState<number>();
  const angleStep = step ?? Math.round(360 / angleCount);
  const [reverse, setReverse] = useState(false);
  const [linked, setLinked] = useState(false);
  return <details className="panel reuse-floor-plan">
    <summary>North direction{scene.northAngle == null ? '' : ' · ' + scene.northAngle + '°'}</summary>
    <div className="north-calibration">
      {scene.imageId && <img src={'/api/media/' + scene.imageId} alt="Current view for north calibration" />}
      <SceneCompass angle={angle} />
    </div>
    <p>Match the needle to north on your survey or plan. On a north-up image, use 0°.</p>
    <form onSubmit={event => { event.preventDefault(); void save(angle, undefined, linked); }}>
      <label>North angle clockwise from the top · {angle}°
        <input type="range" min="0" max="359" value={angle} onChange={event => setAngle(event.target.valueAsNumber)} />
      </label>
      <label>Angle in degrees<input type="number" min="0" max="359" required value={angle}
        onChange={event => { if (Number.isFinite(event.target.valueAsNumber)) setAngle(Math.max(0, Math.min(359, Math.round(event.target.valueAsNumber)))); }} /></label>
      {scene.imageId && (scene.kind === 'Floor' || scene.kind === 'Unit') && <label className="check">
        <input type="checkbox" checked={linked} onChange={event => setLinked(event.target.checked)} />
        Apply to matching views using this image
      </label>}
      <div className="button-row">
        <button className="primary" disabled={busy}>Save north</button>
        <button type="button" disabled={busy || scene.northAngle == null} onClick={() => void save(null)}>Clear north</button>
      </div>
    </form>
    {angleCount > 1 && <form onSubmit={event => { event.preventDefault(); void save(angle, reverse ? -angleStep : angleStep); }}>
      <p>For evenly spaced tower views, set how far north turns between consecutive images. Existing calibrated angles are kept.</p>
      <div className="inline-form">
        <label>Degrees per view<input type="number" min="1" max="359" required value={angleStep}
          onChange={event => setStep(event.target.valueAsNumber || 0)} /></label>
        <label>Needle rotation<select value={reverse ? 'left' : 'right'} onChange={event => setReverse(event.target.value === 'left')}>
          <option value="right">Clockwise</option><option value="left">Counterclockwise</option>
        </select></label>
        <button disabled={busy}>Fill missing tower angles</button>
      </div>
    </form>}
  </details>;
}
