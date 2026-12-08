import type { Section } from '../shared/model.ts';

export function sceneName(scene: Section) {
  if (scene.kind === 'Unit') return 'Apartment ' + scene.name;
  return scene.name;
}

export function sceneOrder(a: Section, b: Section) {
  return (a.number ?? 0) - (b.number ?? 0) || a.name.localeCompare(b.name, undefined, { numeric: true });
}

export const sceneNameKey = (name: string) => name.trim().toLowerCase();

export function ScenePicker({ sections, selected, visitorSceneIds, onSelect }: {
  sections: Section[];
  selected: Section;
  visitorSceneIds: string[];
  onSelect(id: string): void;
}) {
  const base = sections.find(scene => scene.id === selected.angleOf) ?? selected;
  const tower = base.kind === 'Tower' ? base : sections.find(scene =>
    scene.kind === 'Tower' && (scene.id === base.parentId ||
      base.kind === 'Unit' && scene.id === sections.find(floor => floor.id === base.parentId)?.parentId));
  const floor = base.kind === 'Floor' ? base : sections.find(scene => scene.kind === 'Floor' && scene.id === base.parentId);
  const towers = sections.filter(scene => scene.kind === 'Tower').sort(sceneOrder);
  const floors = tower ? sections.filter(scene => scene.kind === 'Floor' && scene.parentId === tower.id).sort(sceneOrder) : [];
  const flats = floor ? sections.filter(scene => scene.kind === 'Unit' && scene.parentId === floor.id).sort(sceneOrder) : [];
  const custom = sections.filter(scene => scene.kind === 'Custom' && !scene.angleOf).sort(sceneOrder);
  const groups = new Map<string, Section[]>();
  for (const scene of custom) {
    const key = sceneNameKey(scene.name);
    const group = groups.get(key) ?? [];
    group.push(scene);
    groups.set(key, group);
  }
  const primary: Section[] = [];
  const alternate: Section[] = [];
  for (const group of groups.values()) {
    const preferred = group.find(scene => visitorSceneIds.includes(scene.id)) ??
      group.find(scene => scene.imageId || scene.videoId) ?? group[0];
    primary.push(preferred);
    alternate.push(...group.filter(scene => scene.id !== preferred.id));
  }
  const angles = sections.filter(scene => scene.angleOf === base.id);
  const overview = sections.find(scene => scene.kind === 'Overview') ?? sections[0];

  return <div className="panel scene-picker" aria-label="Choose what to edit">
    <div className="scene-steps">
      <button className={base.kind === 'Overview' ? 'active' : ''} aria-pressed={base.kind === 'Overview'}
        onClick={() => onSelect(overview.id)}>Site overview</button>
      {towers.length > 0 && <label>{towers.length === 1 ? 'Building' : 'Tower'}
        <select value={tower?.id ?? ''} onChange={event => onSelect(event.target.value)}>
          <option value="" disabled>Select {towers.length === 1 ? 'building' : 'tower'}</option>
          {towers.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
        </select>
      </label>}
      {floors.length > 0 && <label>Floor plan
        <select value={floor?.id ?? ''} onChange={event => onSelect(event.target.value || tower!.id)}>
          <option value="">Tower exterior</option>
          {floors.map(scene => <option key={scene.id} value={scene.id}>{sceneName(scene)}</option>)}
        </select>
      </label>}
      {flats.length > 0 && <label>Apartment
        <select value={base.kind === 'Unit' ? base.id : ''} onChange={event => onSelect(event.target.value || floor!.id)}>
          <option value="">Entire floor</option>
          {flats.map(scene => <option key={scene.id} value={scene.id}>{sceneName(scene)}</option>)}
        </select>
      </label>}
      {angles.length > 0 && <label>Render angle
        <select value={selected.id} onChange={event => onSelect(event.target.value)}>
          <option value={base.id}>Main render</option>
          {angles.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
        </select>
      </label>}
    </div>
    {custom.length > 0 && <details open={base.kind === 'Custom' || undefined}><summary>Custom scenes</summary>
      <nav aria-label="Custom scenes" className="custom-scenes">{primary.map(scene =>
        <button key={scene.id} aria-current={base.id === scene.id ? 'page' : undefined}
          onClick={() => onSelect(scene.id)}>{scene.name}</button>)}</nav>
      {alternate.length > 0 && <details open={alternate.some(scene => scene.id === base.id) || undefined}>
        <summary>Other versions ({alternate.length})</summary>
        <nav aria-label="Other scene versions" className="custom-scenes">{alternate.map((scene, index) =>
          <button key={scene.id} aria-current={base.id === scene.id ? 'page' : undefined} onClick={() => onSelect(scene.id)}>
            {scene.name} · {scene.videoId ? 'Video' : scene.imageId ? 'Image' : 'No media'} ({index + 1})
          </button>)}</nav>
      </details>}
    </details>}
  </div>;
}
