import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { GalleryDraft, GalleryEntry, VisitorGallery } from '../shared/visitor-gallery.ts';
import { categoryAppearance, categoryGroup, categoryTitle, mapCategoryIcons, visitorPanelAttributes, type MapPresentation } from '../shared/visitor-gallery.ts';
import { mapCategories, mapCategoryLabel, type Hotspot, type MapLibrary, type Section } from '../shared/model.ts';
import { MapCategoryGlyph } from './map-symbols.tsx';
import { api, errorMessage } from './api.ts';

type DraftEntry = GalleryDraft['entries'][number];
const mediaUrl = (id: string) => '/api/media/' + id;
const thumbnail = (item: Extract<GalleryEntry, { kind: 'image' | 'video' }>) =>
  item.kind === 'image' ? mediaUrl(item.imageId) + '/thumbnail' : 'https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg';

function youtubeId(value: string) {
  const input = value.trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol)) return undefined;
    let id: string | null | undefined;
    if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1];
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
      id = url.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
    }
    return id && /^[\w-]{11}$/.test(id) ? id : undefined;
  } catch { return undefined; }
}

async function galleryUpload(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw new Error('Choose PNG, JPEG, or WebP images up to 20 MiB each.');
  const source = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the render.');
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/webp', .83);
    if (data.length > 1_200_000) throw new Error('Choose a smaller render or export it with more compression.');
    return data;
  } finally { source.close(); }
}

export function GallerySettings({ gallery, scenes, path, library, projectTarget, overview, save }: {
  gallery: VisitorGallery; scenes: Section[]; save(value: GalleryDraft): Promise<VisitorGallery>;
  path: string; library?: MapLibrary; projectTarget?: string; overview?: string;
}) {
  const [draft, setDraft] = useState<GalleryDraft>(gallery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [categorySettingsOpen, setCategorySettingsOpen] = useState(false);
  const [categorySceneId, setCategorySceneId] = useState('');
  const [categoryItems, setCategoryItems] = useState<{ id: string; items: Hotspot[]; error?: string }>();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState('');
  const presentation = draft.mapPresentation;
  useEffect(() => {
    if (!appearanceOpen) return;
    const controller = new AbortController();
    api<string[]>(path + '/map-categories', { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setCustomCategories(items); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [appearanceOpen, path]);
  const editableCategories = [...new Set([
    ...mapCategories.filter(category => category !== 'Custom'),
    ...customCategories,
    ...Object.values(library ?? {}).flatMap(item => item.details.category === 'Custom' ? [mapCategoryLabel(item.details)] : []),
    ...Object.keys(presentation?.categories ?? {}),
    'Project',
  ])];
  function updateMapPresentation(value: MapPresentation) {
    setDraft({ ...draft, mapPresentation: value });
    setNotice('');
  }
  const categoryScene = scenes.find(scene => scene.id === categorySceneId) ?? scenes[0];
  const categoryViewId = categoryScene?.id;
  useEffect(() => {
    if (!categorySettingsOpen || !categoryViewId) return;
    const controller = new AbortController();
    api<Hotspot[]>(path + '/sections/' + categoryViewId + '/hotspots', { signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) setCategoryItems({ id: categoryViewId, items });
      }).catch(error => {
        if (!controller.signal.aborted) setCategoryItems({ id: categoryViewId, items: [], error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [categorySettingsOpen, categoryViewId, path]);
  const availableCategories = [...new Set((categoryItems?.id === categoryViewId ? categoryItems?.items ?? [] : []).flatMap(item => {
    if (item.mapDetails?.hideInLegend) return [];
    if (item.mapDetails?.legendCategory) return [categoryGroup(presentation, item.mapDetails.legendCategory)];
    if (item.targetId && (item.targetId === projectTarget || item.targetId === overview)) return [categoryGroup(presentation, 'Project')];
    const entry = item.mapDetails?.libraryId ? library?.[item.mapDetails.libraryId] : undefined;
    return [categoryGroup(presentation, mapCategoryLabel(entry?.details ?? item.mapDetails))];
  }))];
  const categoryDefaults = categoryViewId ? draft.placement?.[categoryViewId]?.defaultCategories : undefined;
  function updateCategoryDefaults(defaultCategories: string[] | null | undefined) {
    if (!categoryViewId) return;
    setDraft({ ...draft, placement: { ...draft.placement,
      [categoryViewId]: { ...draft.placement?.[categoryViewId], defaultCategories } } });
    setNotice('');
  }
  const [parentId, setParentId] = useState<string | null>(null);
  const [video, setVideo] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [openCategories, setOpenCategories] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<string>();
  const imagePicker = useRef<HTMLDialogElement>(null);
  const [imageSelection, setImageSelection] = useState<Set<string>>(() => new Set());
  const [imageSearch, setImageSearch] = useState('');
  const [imageDestination, setImageDestination] = useState('');
  const dragged = useRef<string | undefined>(undefined);
  const [dropTarget, setDropTarget] = useState<string>();
  const categories = draft.entries.filter(item => item.kind === 'category');
  const byId = new Map(draft.entries.map(item => [item.id, item]));
  const renders = draft.entries.filter(item => item.kind === 'image');
  const matchingRenders = renders.filter(item =>
    (item.title + ' ' + (item.parentId ? categoryLabel(item.parentId) : '')).toLowerCase().includes(imageSearch.trim().toLowerCase()));

  function contains(ancestor: string, child: string | null) {
    for (let id = child; id; id = byId.get(id)?.parentId ?? null) if (id === ancestor) return true;
    return false;
  }
  function categoryLabel(id: string): string {
    const item = byId.get(id);
    return item ? (item.parentId ? categoryLabel(item.parentId) + ' / ' : '') + (item.title || 'Untitled') : '';
  }
  function updateEntries(entries: DraftEntry[]) {
    setDraft({ ...draft, entries });
    setNotice('');
  }
  function move(id: string, parent: string | null, before?: string) {
    const item = byId.get(id);
    if (!item || id === before || contains(id, parent)) return;
    const entries = draft.entries.filter(entry => entry.id !== id);
    const index = before ? entries.findIndex(entry => entry.id === before) : -1;
    entries.splice(index < 0 ? entries.length : index, 0, { ...item, parentId: parent });
    updateEntries(entries);
  }
  function append(entries: DraftEntry[]) {
    if (draft.entries.length + entries.length > 200) throw new Error('A gallery can have up to 200 items and categories.');
    updateEntries([...draft.entries, ...entries]);
    setOpenCategories(current => {
      const next = new Set(current);
      for (const entry of entries) {
        for (let id = entry.parentId; id; id = byId.get(id)?.parentId ?? null) next.add(id);
      }
      return next;
    });
  }
  function drop(label: string, parent: string | null, before?: string) {
    return {
      'data-drop-active': dropTarget === label || undefined,
      onDragOver: (event: React.DragEvent) => {
        if (!dragged.current || dragged.current === before || contains(dragged.current, parent)) return;
        event.preventDefault(); event.stopPropagation(); setDropTarget(label);
      },
      onDragLeave: () => setDropTarget(current => current === label ? undefined : current),
      onDrop: (event: React.DragEvent) => {
        event.preventDefault(); event.stopPropagation();
        if (dragged.current) move(dragged.current, parent, before);
        dragged.current = undefined; setDropTarget(undefined);
      },
    };
  }
  function rows(parent: string | null): ReactNode {
    const siblings = draft.entries.filter(item => item.parentId === parent);
    return <ol className="gallery-tree">{siblings.map((item, index) => <li key={item.id}>
      <div className="gallery-drop-slot" {...drop('before-' + item.id, parent, item.id)} />
      <div className="gallery-edit-row" {...(item.kind === 'category' ? drop(item.id, item.id) : {})}>
        <span draggable={!busy} className="gallery-drag" title="Drag to move" onDragStart={event => {
          dragged.current = item.id; event.dataTransfer.setData('text/plain', item.id); event.dataTransfer.effectAllowed = 'move';
        }} onDragEnd={() => { dragged.current = undefined; setDropTarget(undefined); }}>⠿</span>
        {item.kind === 'category' && <button type="button" className="gallery-category-toggle"
          aria-expanded={openCategories.has(item.id)} onClick={() => setOpenCategories(current => {
            const next = new Set(current);
            if (next.has(item.id)) next.delete(item.id);
            else next.add(item.id);
            return next;
          })}>
          <span aria-hidden="true">{openCategories.has(item.id) ? '▾' : '▸'}</span>
          <strong>{item.title || 'Untitled category'}</strong>
          <small>{draft.entries.filter(entry => entry.parentId === item.id).length}</small>
        </button>}
        {item.kind === 'image' && (item.upload || item.imageId) && <img className="gallery-edit-thumb"
          src={item.upload ?? mediaUrl(item.imageId!) + '/thumbnail'} alt="" loading="lazy" />}
        {item.kind === 'video' && <img className="gallery-edit-thumb" src={thumbnail(item)} alt="" loading="lazy" />}
        {item.kind !== 'category' && <span className="gallery-row-title">{item.title || 'Untitled'}</span>}
        <button type="button" className="gallery-row-edit" aria-label={'Edit ' + item.title}
          aria-expanded={editing === item.id} onClick={() => setEditing(editing === item.id ? undefined : item.id)}>
          {editing === item.id ? 'Done' : 'Edit'}
        </button>
        {item.kind === 'category' && <button type="button" className="gallery-row-edit gallery-delete-category"
          aria-label={'Delete category ' + item.title} onClick={() => {
            const children = draft.entries.filter(entry => entry.parentId === item.id);
            updateEntries(draft.entries.flatMap(entry => entry.id === item.id ?
              children.map(child => ({ ...child, parentId: item.parentId })) :
              entry.parentId === item.id ? [] : [entry]));
            if (parentId === item.id) setParentId(item.parentId);
            if (editing === item.id) setEditing(undefined);
            setNotice(children.length ? 'Category removed. Its contents moved up one level.' : 'Category removed.');
          }}>Delete category</button>}
      </div>
      {editing === item.id && <div className="gallery-edit-row gallery-item-settings">
        <input aria-label={item.kind + ' title'} maxLength={100} value={item.title} onChange={event =>
          updateEntries(draft.entries.map(entry => entry.id === item.id ? { ...entry, title: event.target.value } : entry))} />
        <select aria-label={'Move ' + item.title + ' to category'} value={item.parentId ?? ''} onChange={event => move(item.id, event.target.value || null)}>
          <option value="">Top level</option>
          {categories.filter(category => !contains(item.id, category.id)).map(category =>
            <option key={category.id} value={category.id}>{categoryLabel(category.id)}</option>)}
        </select>
        <div className="button-row">
          <button type="button" aria-label={'Move ' + item.title + ' up'} disabled={!index} onClick={() => move(item.id, parent, siblings[index - 1].id)}>↑</button>
          <button type="button" aria-label={'Move ' + item.title + ' down'} disabled={index === siblings.length - 1}
            onClick={() => move(item.id, parent, siblings[index + 2]?.id)}>↓</button>
          {item.kind !== 'category' && <button type="button" onClick={() =>
            updateEntries(draft.entries.filter(entry => entry.id !== item.id))}>Remove</button>}
        </div>
      </div>}
      {item.kind === 'category' && openCategories.has(item.id) && rows(item.id)}
    </li>)}</ol>;
  }
  return <details className="panel reuse-floor-plan">
    <summary>Visitor gallery and panels</summary>
    <fieldset className="gallery-editor" disabled={busy}>
      <div className="button-row">
        <button type="button" className="primary" onClick={async () => {
          setBusy(true); setError(''); setNotice('');
          try { setDraft(await save(draft)); setNotice('Gallery and panel settings saved.'); }
          catch (failure) { setError(errorMessage(failure)); }
          finally { setBusy(false); }
        }}>Save gallery and panels</button>
        <button type="button" disabled={!renders.length} onClick={() => {
          setImageSelection(new Set());
          setImageSearch('');
          setImageDestination(parentId ?? '');
          imagePicker.current?.showModal();
        }}>Select renders</button>
        {notice && <small role="status">{notice}</small>}
        {error && <span className="error" role="alert">{error}</span>}
      </div>
      <details className="gallery-view-settings">
        <summary>Visitor display defaults</summary>
        <div className="gallery-display-defaults">
          <label className="check"><input type="checkbox" checked={draft.showImageNames !== false} onChange={event => {
            setDraft({ ...draft, showImageNames: event.target.checked }); setNotice('');
          }} />Show gallery image names</label>
          <fieldset>
            <legend>Open by default</legend>
            {([['gallery', 'Gallery'], ['connectivity', 'Location & Connectivity'], ['filters', 'Filters'],
              ['exploreTowers', 'Towers picker'], ['towerFloors', 'Floors list on tower views'],
              ['sceneDetails', 'Apartments list / scene details'], ['browseFloors', 'Browse floors on floor and apartment views']] as const).map(([key, label]) =>
              <label className="check" key={key}><input type="checkbox" checked={draft.openByDefault?.[key] ?? false} onChange={event => {
                setDraft({ ...draft, openByDefault: { ...draft.openByDefault, [key]: event.target.checked } }); setNotice('');
              }} />{label}</label>)}
          </fieldset>
        </div>
      </details>
      <details className="gallery-view-settings" onToggle={event => setAppearanceOpen(event.currentTarget.open)}>
        <summary>Map title and categories</summary>
        <div className="gallery-display-defaults">
          <label>Map card title<input value={presentation?.title ?? ''} placeholder="Location & Connectivity" maxLength={80}
            onChange={event => updateMapPresentation({ ...presentation, title: event.target.value })} /></label>
          <div className="gallery-map-category-add">
            <label>New map category<input value={newCategory} maxLength={50} placeholder="e.g. Restaurants"
              onChange={event => setNewCategory(event.target.value)} /></label>
            <button type="button" disabled={!newCategory.trim() ||
              [...editableCategories, 'Custom', 'Uncategorized', 'Show all'].some(category =>
                [category, categoryTitle(presentation, category)].some(name => name.toLowerCase() === newCategory.trim().toLowerCase()))}
              onClick={() => {
                const name = newCategory.trim();
                updateMapPresentation({ ...presentation, categories: {
                  ...presentation?.categories, [name]: { name },
                } });
                setNewCategory('');
              }}>Add category</button>
          </div>
          <small>Deleting a category moves its items to Uncategorized on the visitor map.</small>
          <div className="gallery-category-manager">
            {editableCategories.map(category => {
              const style = categoryAppearance(presentation, category);
              const update = (change: NonNullable<MapPresentation['categories']>[string]) => updateMapPresentation({
                ...presentation, categories: { ...presentation?.categories, [category]: { ...style, ...change } },
              });
              return <div key={category} className="gallery-category-editor-row">
                <MapCategoryGlyph category={style?.icon ?? category} />
                <label>{categoryTitle(undefined, category)}
                  <input aria-label={category + ' category name'} maxLength={50} value={style?.name ?? ''}
                    placeholder={categoryTitle(undefined, category)} disabled={style?.deleted}
                    onChange={event => update({ name: event.target.value })} />
                </label>
                <label>Icon<select aria-label={category + ' category icon'} value={style?.icon ?? ''} disabled={style?.deleted}
                  onChange={event => update({ icon: mapCategoryIcons.find(icon => icon === event.target.value) })}>
                  <option value="">Automatic</option>
                  {mapCategoryIcons.map(icon => <option key={icon}>{icon}</option>)}
                </select></label>
                <button type="button" aria-label={(style?.deleted ? 'Restore ' : 'Delete ') + category + ' category'}
                  onClick={() => update({ deleted: !style?.deleted })}>{style?.deleted ? 'Restore' : 'Delete'}</button>
              </div>;
            })}
          </div>
        </div>
      </details>
      {scenes.length > 0 && <details className="gallery-view-settings">
      <summary>Panel visibility by view</summary>
      <div className="gallery-scene-list">
        {scenes.map(scene => <div key={scene.id}>
          <strong>{scene.name}</strong>
          {([['hiddenConnectivity', 'Location & Connectivity', 'connectivity', 'left'], ['hiddenGallery', 'Gallery', 'gallery', 'right']] as const).map(([key, label, panel, defaultSide]) =>
            <div key={key} className="gallery-panel-placement">
            <label className="check"><input type="checkbox" checked={!draft[key].includes(scene.id)} onChange={event => {
              const ids = draft[key].filter(id => id !== scene.id);
              setDraft({ ...draft, [key]: event.target.checked ? ids : [...ids, scene.id] }); setNotice('');
            }} />{label}</label>
            <select aria-label={label + ' position on ' + scene.name} value={draft.placement?.[scene.id]?.[panel] ?? defaultSide}
              disabled={draft[key].includes(scene.id)} onChange={event => {
                const side = event.target.value;
                if (side !== 'left' && side !== 'right') return;
                setDraft({ ...draft, placement: { ...draft.placement, [scene.id]: { ...draft.placement?.[scene.id], [panel]: side } } });
                setNotice('');
              }}><option value="left">Left</option><option value="right">Right</option></select>
            </div>)}
        </div>)}
      </div>
      </details>}
      {categoryScene && <details className="gallery-view-settings" onToggle={event => setCategorySettingsOpen(event.currentTarget.open)}>
        <summary>Default map categories by view</summary>
        <div className="gallery-display-defaults">
          <div className="inline-form">
            <label>Starting view<select value={categoryViewId} onChange={event => setCategorySceneId(event.target.value)}>
              {scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
            </select></label>
            <label>Initial categories<select value={categoryDefaults === undefined ? 'roads' : categoryDefaults === null ? 'all' : 'custom'}
              onChange={event => updateCategoryDefaults(event.target.value === 'roads' ? undefined :
                event.target.value === 'all' ? null : [])}>
              <option value="roads">Roads when available</option>
              <option value="all">Show all</option>
              <option value="custom">Choose categories</option>
            </select></label>
          </div>
          {Array.isArray(categoryDefaults) && <fieldset>
            <legend>Categories shown on arrival</legend>
            {categoryItems?.id !== categoryViewId ? <small role="status">Loading categories…</small> :
              categoryItems?.error ? <small role="alert">{categoryItems.error}</small> :
              !availableCategories.length ? <small>No categories are listed for this view.</small> :
              availableCategories.map(category => <label className="check" key={category}>
                <input type="checkbox" checked={categoryDefaults.includes(category)} onChange={event => {
                  const selected = categoryDefaults.filter(item => item !== category && availableCategories.includes(item));
                  updateCategoryDefaults(event.target.checked ? [...selected, category] : selected);
                }} />{categoryTitle(presentation, category)}
              </label>)}
          </fieldset>}
        </div>
      </details>}
      <details className="gallery-view-settings">
      <summary>Add gallery content</summary>
      <div className="inline-form gallery-add-tools">
        <label>Add to<select value={parentId ?? ''} onChange={event => setParentId(event.target.value || null)}>
          <option value="">Top level</option>
          {categories.map(category => <option key={category.id} value={category.id}>{categoryLabel(category.id)}</option>)}
        </select></label>
        <label>Category name<input value={categoryName} maxLength={100} placeholder="e.g. Elevation views"
          onChange={event => setCategoryName(event.target.value)} /></label>
        <button type="button" disabled={!categoryName.trim() || draft.entries.length >= 200} onClick={() => {
          append([{ id: crypto.randomUUID(), parentId, title: categoryName.trim(), kind: 'category' }]);
          setCategoryName('');
        }}>Add category</button>
        <label className="file-button">Add renders<input type="file" multiple accept="image/png,image/jpeg,image/webp"
          onChange={async event => {
            const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = '';
            if (!files.length) return;
            setError(''); setBusy(true);
            try {
              if (draft.entries.length + files.length > 200) throw new Error('A gallery can have up to 200 items and categories.');
              const items: DraftEntry[] = [];
              for (const file of files) items.push({ id: crypto.randomUUID(), parentId, kind: 'image',
                title: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Render', upload: await galleryUpload(file) });
              append(items);
            } catch (failure) { setError(errorMessage(failure)); }
            finally { setBusy(false); }
          }} /></label>
        <label>YouTube link<input value={video} onChange={event => setVideo(event.target.value)} placeholder="https://youtu.be/…" /></label>
        <button type="button" disabled={!youtubeId(video) || draft.entries.length >= 200} onClick={() => {
          const videoId = youtubeId(video);
          if (!videoId) return;
          const walkthrough = categories.find(item => !item.parentId && item.title.toLowerCase() === 'walkthroughs');
          const defaultCategory = parentId || walkthrough ? undefined : { id: crypto.randomUUID(), parentId: null, title: 'Walkthroughs', kind: 'category' as const };
          if (defaultCategory && draft.entries.length >= 199) { setError('Choose a category with room for the walkthrough.'); return; }
          append([...(defaultCategory ? [defaultCategory] : []), { id: crypto.randomUUID(), parentId: parentId ?? walkthrough?.id ?? defaultCategory?.id ?? null,
            kind: 'video', title: 'Walkthrough', videoId }]);
          setVideo('');
        }}>Add walkthrough</button>
      </div>
      </details>
      {draft.entries.length > 0 && <div className="gallery-tree-scroll" role="region" aria-label="Gallery items" tabIndex={0}>
        <div className="gallery-drop-root" {...drop('root', null)}>Drop here to move to top level</div>
        {rows(null)}
      </div>}
      <dialog ref={imagePicker} className="gallery-image-picker" aria-labelledby="gallery-image-picker-title">
        <div className="gallery-picker-header">
          <strong id="gallery-image-picker-title">Select renders</strong>
          <button type="button" aria-label="Close render picker" onClick={() => imagePicker.current?.close()}>✕</button>
        </div>
        <div className="gallery-picker-tools">
          <input type="search" aria-label="Search renders" placeholder="Search renders or categories" value={imageSearch}
            onChange={event => setImageSearch(event.target.value)} />
          <button type="button" disabled={!matchingRenders.length} onClick={() =>
            setImageSelection(current => new Set([...current, ...matchingRenders.map(item => item.id)]))}>Select results</button>
          <button type="button" disabled={!imageSelection.size} onClick={() => setImageSelection(new Set())}>Clear</button>
        </div>
        <div className="gallery-picker-grid" role="group" aria-label="Renders">
          {matchingRenders.map(item => <button type="button" className="gallery-picker-tile" key={item.id}
            aria-pressed={imageSelection.has(item.id)} onClick={() => setImageSelection(current => {
              const next = new Set(current);
              if (next.has(item.id)) next.delete(item.id);
              else next.add(item.id);
              return next;
            })}>
            <img src={item.upload ?? mediaUrl(item.imageId!) + '/thumbnail'} alt="" loading="lazy" />
            <strong title={item.title}>{item.title}</strong>
            <small title={item.parentId ? categoryLabel(item.parentId) : 'Top level'}>
              {item.parentId ? categoryLabel(item.parentId) : 'Top level'}
            </small>
            {imageSelection.has(item.id) && <span className="gallery-picker-check" aria-hidden="true">✓</span>}
          </button>)}
          {!matchingRenders.length && <p>No matching renders.</p>}
        </div>
        <div className="gallery-picker-footer">
          <strong aria-live="polite">{imageSelection.size} selected</strong>
          <label>Move to<select value={imageDestination} onChange={event => setImageDestination(event.target.value)}>
            <option value="">Top level</option>
            {categories.map(category => <option key={category.id} value={category.id}>{categoryLabel(category.id)}</option>)}
          </select></label>
          <button type="button" className="primary" disabled={!imageSelection.size} onClick={() => {
            const destination = imageDestination || null;
            const moved = renders.filter(item => imageSelection.has(item.id) && item.parentId !== destination);
            const ids = new Set(moved.map(item => item.id));
            updateEntries([...draft.entries.filter(item => !ids.has(item.id)),
              ...moved.map(item => ({ ...item, parentId: destination }))]);
            setOpenCategories(current => {
              const next = new Set(current);
              for (let id = destination; id; id = byId.get(id)?.parentId ?? null) next.add(id);
              return next;
            });
            setNotice(moved.length ? moved.length + ' moved. Save gallery and panels to publish the changes.' : 'Selected renders are already in this category.');
            imagePicker.current?.close();
          }}>Assign category</button>
        </div>
      </dialog>
    </fieldset>
  </details>;
}

export function VisitorGalleryCard({ entries, side = 'right', showImageNames = true, defaultOpen, onViewerOpen }: {
  entries: GalleryEntry[]; side?: 'left' | 'right'; showImageNames?: boolean; defaultOpen?: boolean; onViewerOpen(open: boolean): void;
}) {
  const [active, setActive] = useState<Extract<GalleryEntry, { kind: 'image' | 'video' }>>();
  const [panelOpen, setPanelOpen] = useState(defaultOpen ?? false);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(() => new Set());
  const [photoStatus, setPhotoStatus] = useState<{ id: string; failed: boolean }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const slides = active ? entries.filter(item => item.kind !== 'category' && item.parentId === active.parentId) : [];
  const index = slides.findIndex(item => item.id === active?.id);
  function step(offset: number) {
    const next = slides[index + offset];
    if (next && next.kind !== 'category') setActive(next);
  }
  useLayoutEffect(() => {
    if (active && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      onViewerOpen(true);
    }
  }, [active, onViewerOpen]);
  useEffect(() => {
    const row = strip.current;
    const thumb = row?.querySelector('[aria-current="true"]');
    if (!row || !thumb) return;
    const frame = row.getBoundingClientRect();
    const tile = thumb.getBoundingClientRect();
    if (tile.left < frame.left) row.scrollBy(tile.left - frame.left - 4, 0);
    if (tile.right > frame.right) row.scrollBy(tile.right - frame.right + 4, 0);
  }, [active]);
  function categoryCover(id: string): string | undefined {
    for (const item of entries) {
      if (item.parentId !== id) continue;
      const cover = item.kind === 'category' ? categoryCover(item.id) : thumbnail(item);
      if (cover) return cover;
    }
  }
  function contents(parentId: string | null): ReactNode {
    const children = entries.filter(item => item.parentId === parentId);
    return <div className="gallery-visitor-thumbs">
      {children.map(item => {
        if (item.kind === 'category') {
          const cover = categoryCover(item.id);
          return <details key={item.id} className="gallery-category" open={expandedCategories.has(item.id)}
            onToggle={event => {
              if (event.target !== event.currentTarget) return;
              const open = event.currentTarget.open;
              setExpandedCategories(current => {
                if (current.has(item.id) === open) return current;
                const next = new Set(current);
                if (open) next.add(item.id);
                else next.delete(item.id);
                return next;
              });
            }}>
            <summary>
              {cover && <img src={cover} alt="" loading="lazy" decoding="async" />}
              <strong>{item.title}</strong>
              <span className="gallery-disclosure" aria-hidden="true">›</span>
            </summary>{expandedCategories.has(item.id) && contents(item.id)}
          </details>;
        }
        return <button key={item.id} type="button" aria-label={item.title} onClick={() => setActive(item)}>
          <span className="gallery-tile-image">
            <img src={thumbnail(item)} loading="lazy" decoding="async" alt="" />
            {item.kind === 'video' && <span aria-hidden="true">▶</span>}
          </span>
          {(showImageNames || item.kind === 'video') && <span className="gallery-tile-title" title={item.title}>{item.title}</span>}
        </button>;
      })}
    </div>;
  }
  return <>
    <details className="visitor-filters visitor-surface visitor-gallery-card" data-side={side} {...visitorPanelAttributes(defaultOpen)}
      onToggle={event => { if (event.target === event.currentTarget) setPanelOpen(event.currentTarget.open); }}>
      <summary>Gallery</summary>
      {panelOpen && <div className="visitor-filter-body">{contents(null)}</div>}
    </details>
    <dialog className={'map-photo-dialog visitor-gallery-dialog' + (fullscreen ? ' gallery-fullscreen' : '')} ref={dialog}
      onCancel={event => {
        if (!fullscreen) return;
        event.preventDefault();
        setFullscreen(false);
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }}
      aria-labelledby="visitor-gallery-title" onClose={() => {
        if (dialog.current?.open) return;
        setActive(undefined); setFullscreen(false); setPhotoStatus(undefined); onViewerOpen(false);
      }}>
      {active && <>
        <div className="map-photo-dialog-header">
          <strong id="visitor-gallery-title">{showImageNames || active.kind === 'video' ? active.title : 'Gallery'}</strong>
          {slides.length > 1 && <span className="map-photo-count" aria-live="polite">{index + 1} / {slides.length}</span>}
          <button type="button" autoFocus aria-label="Close gallery" onClick={() => dialog.current?.close()}>✕</button>
        </div>
        <div className="map-gallery-stage">
          {active.kind === 'image' ? <>
            <img key={active.id} src={mediaUrl(active.imageId)} alt={active.title} decoding="async" fetchPriority="high"
              onLoad={() => setPhotoStatus({ id: active.id, failed: false })}
              onError={() => setPhotoStatus({ id: active.id, failed: true })} />
            {(photoStatus?.id !== active.id || photoStatus.failed) && <span className="gallery-image-status" role="status">
              {photoStatus?.id === active.id ? 'This image could not be loaded.' : 'Loading image…'}
            </span>}
          </> :
            <iframe title={active.title} src={'https://www.youtube-nocookie.com/embed/' + active.videoId + '?autoplay=1'}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
          {slides.length > 1 && <>
            <button type="button" className="map-gallery-prev" aria-label="Previous gallery item" disabled={index <= 0} onClick={() => step(-1)}>‹</button>
            <button type="button" className="map-gallery-next" aria-label="Next gallery item" disabled={index >= slides.length - 1} onClick={() => step(1)}>›</button>
          </>}
          <button type="button" className="gallery-fullscreen-button" aria-pressed={fullscreen}
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title={fullscreen ? 'Exit full screen' : 'Full screen'}
            onClick={() => setFullscreen(value => !value)}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={fullscreen ? 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4' : 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5'} />
            </svg>
          </button>
        </div>
        {slides.length > 1 && <div className="gallery-viewer-navigation">
          <div className="map-photo-strip" ref={strip} role="group" aria-label="Gallery thumbnails">
            {slides.map(item => item.kind !== 'category' && <button key={item.id} type="button" title={showImageNames || item.kind === 'video' ? item.title : undefined}
              aria-label={'Show ' + item.title} aria-current={item.id === active.id ? 'true' : undefined} onClick={() => setActive(item)}>
              <img src={thumbnail(item)} alt="" loading="lazy" decoding="async" />
              {item.kind === 'video' && <span aria-hidden="true">▶</span>}
            </button>)}
          </div>
        </div>}
      </>}
    </dialog>
  </>;
}
