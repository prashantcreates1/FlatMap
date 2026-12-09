import { LandmarkGlyph, roadArrowPaths } from './map-symbols.tsx';
import { RoadArrows } from './road-overlay.tsx';
import { SceneCompass } from './scene-compass.tsx';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { defaultProjectAppearance } from '../shared/model.ts';
import type { ProjectAppearance } from '../shared/model.ts';

const themes = [
  { name: 'FlatMap', panel: '#0b1930', accent: '#41dfbc' },
  { name: 'Amethyst', panel: '#241c33', accent: '#d0bcff' },
  { name: 'Warm paper', panel: '#f8f4ed', accent: '#6043b2' },
  { name: 'Evergreen', panel: '#1b2520', accent: '#a8d5bd' },
  { name: 'Coastal', panel: '#10212b', accent: '#bce9da' },
  { name: 'Warm bronze', panel: '#30251f', accent: '#f4c497' },
  { name: 'Slate blue', panel: '#1d2940', accent: '#bacfff' },
  { name: 'Porcelain', panel: '#f0f3f2', accent: '#1c735e' },
];

function colorLuminance(color: string) {
  const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}

export function appearanceColors(appearance: ProjectAppearance): CSSProperties {
  const light = colorLuminance(appearance.panel) > .35;
  return {
    '--visitor-panel-color': appearance.panel,
    '--visitor-accent': appearance.accent,
    '--visitor-accent-ink': colorLuminance(appearance.accent) > .179 ? '#000' : '#fff',
    '--visitor-ink': light ? '#16252a' : '#f1f6ff',
    '--visitor-muted': light ? '#304549' : '#c1d3df',
  } as CSSProperties;
}

export function ProjectAppearanceSettings({ appearance, busy, save }: {
  appearance: ProjectAppearance; busy: boolean; save(value: ProjectAppearance): Promise<void>;
}) {
  const [draft, setDraft] = useState(appearance);
  function update<K extends keyof ProjectAppearance>(key: K, value: ProjectAppearance[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }
  return <details className="panel reuse-floor-plan">
    <summary>Tour appearance</summary>
    <form onSubmit={event => { event.preventDefault(); void save(draft); }}>
      <fieldset className="appearance-fieldset" disabled={busy}>
        <legend>Theme</legend>
        <div className="button-row appearance-presets">{themes.map(theme =>
          <button type="button" key={theme.name} aria-pressed={draft.panel === theme.panel && draft.accent === theme.accent}
            onClick={() => setDraft(current => ({ ...current, panel: theme.panel, accent: theme.accent }))}>
            <span className="appearance-swatch" style={{ background: theme.panel, borderColor: theme.accent }} />
            {theme.name}
          </button>)}</div>
        <div className="structure-grid appearance-options">
          <label>Accent color<input type="color" value={draft.accent} onChange={event => update('accent', event.target.value)} /></label>
          <label>Panel color<input type="color" value={draft.panel} onChange={event => update('panel', event.target.value)} /></label>
          <label>Panel style<select value={draft.style} onChange={event => update('style', event.target.value as ProjectAppearance['style'])}>
            <option value="glass">Frosted glass</option><option value="solid">Solid panels</option><option value="minimal">Lightweight overlays</option>
          </select></label>
          <label>Landmark icon<select value={draft.landmark} onChange={event => update('landmark', event.target.value as ProjectAppearance['landmark'])}>
            <option value="building">Building pin</option><option value="pin">Dot pin</option><option value="flag">Flag pin</option>
          </select></label>
        </div>
      </fieldset>
      <fieldset className="appearance-fieldset" disabled={busy}>
        <legend>Road style</legend>
        <div className="button-row appearance-presets" role="group" aria-label="Road arrow icon">
          {([['chevron', 'Chevron'], ['arrow', 'Straight'], ['double', 'Double']] as const).map(([icon, name]) =>
            <button type="button" key={icon} aria-pressed={draft.roadArrow === icon} onClick={() => update('roadArrow', icon)}>
              <svg width="23" height="21" viewBox="-12 -10 24 20" aria-hidden="true">
                <path d={roadArrowPaths[icon]} stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>{name}
            </button>)}
        </div>
        <div className="structure-grid appearance-options">
          {([
            ['roadOpacity', 'Road opacity', 15, 100, '%', 1],
            ['roadWidth', 'Road stroke', 2, 14, ' px', 1],
            ['arrowSpeed', 'Arrow speed', 25, 250, '%', 5],
            ['arrowSize', 'Arrow size', 50, 200, '%', 5],
          ] as const).map(([key, label, min, max, unit, step]) => <label key={key}>
            {label} · {draft[key]}{unit}
            <input type="range" min={min} max={max} step={step} value={draft[key]} aria-label={label}
              onChange={event => update(key, event.target.valueAsNumber)} />
          </label>)}
        </div>
      </fieldset>
      <fieldset className="appearance-fieldset" disabled={busy}>
        <legend>Compass</legend>
        <div className="button-row">
          <label>Compass size (%)
            <input type="number" min="50" max="200" step="1" required
              value={Number.isFinite(draft.compassSize) ? draft.compassSize : ''}
              onChange={event => update('compassSize', event.target.valueAsNumber)} />
          </label>
          <label>Compass placement<select value={draft.compassPlacement}
            onChange={event => update('compassPlacement', event.target.value as ProjectAppearance['compassPlacement'])}>
            <option value="bottom-right">Bottom right</option>
            <option value="bottom-left">Bottom left</option>
            <option value="top-right">Top right</option>
            <option value="top-left">Top left</option>
          </select></label>
          <SceneCompass angle={35} size={Math.max(50, Math.min(200, draft.compassSize || 100))} />
        </div>
      </fieldset>
      <div className="appearance-sample" data-panel-style={draft.style} style={appearanceColors(draft)} aria-label="Theme preview">
        <strong>Tour preview</strong>
        <svg width="180" height="44" viewBox="0 0 180 44" aria-hidden="true">
          <path d="M 11 35 Q 85 5 168 18" stroke="var(--visitor-accent)" fill="none"
            strokeWidth={draft.roadWidth} strokeOpacity={draft.roadOpacity / 100} strokeLinecap="round" />
          <RoadArrows path="M 11 35 Q 85 5 168 18" direction="forward" icon={draft.roadArrow}
            speed={draft.arrowSpeed} size={draft.arrowSize} count={2} />
        </svg>
        <svg width="32" height="36" viewBox="0 0 36 43" aria-hidden="true">
          <path d="M18 38C15 33 4 24 4 16a14 14 0 0 1 28 0c0 8-11 17-14 22Z" fill="var(--visitor-accent)" />
          <circle cx="18" cy="15" r="7.2" fill="#162b3c" /><LandmarkGlyph icon={draft.landmark} />
        </svg>
      </div>
      <div className="button-row">
        <button className="primary" disabled={busy}>Save appearance</button>
        <button type="button" disabled={busy} onClick={() => setDraft(defaultProjectAppearance)}>Restore defaults</button>
      </div>
    </form>
  </details>;
}
