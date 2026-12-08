import { useState } from 'react';
import { mapPhotos, maxMapPhotos } from '../shared/model.ts';
import type { MapPresentation } from '../shared/visitor-gallery.ts';
import { MapCategorySelect, usesFreeTextCategory } from './map-category-select.tsx';
import type { MapLibrary, MapLibraryItem, Section } from '../shared/model.ts';
import { errorMessage } from './api.ts';

export async function prepareMapPhoto(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP image up to 10 MiB.');
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 480 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not prepare this image.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL('image/webp', .8);
    if (photo.length > 180_000) throw new Error('Choose a smaller photo.');
    return photo;
  } finally { image.close(); }
}

export async function appendMapPhotos(photos: string[], files: File[]) {
  if (photos.length + files.length > maxMapPhotos) throw new Error('Add up to ' + maxMapPhotos + ' photos per hotspot.');
  const next = [...photos];
  for (const file of files) next.push(await prepareMapPhoto(file));
  return next;
}

export function MapPhotoFields({ photos, busy, onAdd, onRemove }: {
  photos: string[];
  busy: boolean;
  onAdd(files: File[]): void;
  onRemove(index: number): void;
}) {
  return <div className="map-photo-fields">
    <div className="button-row">
      {photos.length < maxMapPhotos && <label className="file-button">
        Add photos
        <input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) onAdd(files);
        }} />
      </label>}
      <small>{photos.length} / {maxMapPhotos} photos</small>
    </div>
    {photos.length > 0 && <div className="map-photo-thumbnails">{photos.map((photo, index) =>
      <div key={index}>
        <img src={photo} alt={'Photo ' + (index + 1)} />
        <button type="button" disabled={busy} aria-label={'Remove photo ' + (index + 1)}
          onClick={() => onRemove(index)}>Remove</button>
      </div>)}</div>}
  </div>;
}

export function MapLibrarySettings({ library, scenes, onSave, onPlace, presentation }: {
  library?: MapLibrary;
  presentation?: MapPresentation;
  scenes: Section[];
  onSave(item: MapLibraryItem): Promise<void>;
  onPlace(id: string): void;
}) {
  const [draft, setDraft] = useState<MapLibraryItem>();
  const [sceneId, setSceneId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const scene = scenes.find(item => item.id === sceneId) ?? scenes[0];
  const items = Object.values(library ?? {}).sort((a, b) => a.label.localeCompare(b.label));
  return <details className="panel reuse-floor-plan map-library-settings">
    <summary>Map library and project highlight</summary>
    <div className="shape-options">
      <div className="inline-form">
        <label>Main project highlight<select value={scene?.id ?? ''} disabled={!scene}
          onChange={event => setSceneId(event.target.value)}>
          {!scene && <option value="">No starting views with media</option>}
          {scenes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <button type="button" disabled={!scene || busy || Boolean(draft)} onClick={() => scene && onPlace(scene.id)}>Place or edit highlight</button>
      </div>
      <small>Place the highlight on each starting view where landmark arrows should point to the project.</small>
      {!draft ? <div className="inline-form">
        <label>Saved map items<select value="" onChange={event => {
          setDraft(library?.[event.target.value]); setError(''); setMessage('');
        }}>
          <option value="">{items.length ? 'Choose an item to edit' : 'No saved map items'}</option>
          {items.map(item => <option key={item.id} value={item.id}>{item.label} · {item.details.category}</option>)}
        </select></label>
        <button type="button" onClick={() => {
          setError(''); setMessage('');
          setDraft({ id: crypto.randomUUID(), label: '', color: null, details: { category: 'Landmark', description: '', animated: false, reverse: false } });
        }}>Add map item</button>
      </div> : <form className="shape-options" onSubmit={async event => {
        event.preventDefault();
        setError(''); setBusy(true);
        try {
          await onSave(draft);
          setDraft(undefined);
          setMessage('Map item saved. Choose it from Map library in a starting-view editor.');
        } catch (failure) { setError(errorMessage(failure)); }
        finally { setBusy(false); }
      }}>
        <fieldset className="shape-options map-library-fields" disabled={busy}>
          <label>Name<input required maxLength={100} value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
          <label>Category<MapCategorySelect category={draft.details.category} customCategory={draft.details.customCategory}
            presentation={presentation} allowRoad onChange={(category, customCategory) => {
            setDraft({ ...draft, details: { ...draft.details, category, customCategory,
              animated: category === 'Road' && (draft.details.category !== 'Road' || draft.details.animated) } });
          }} /></label>
          {draft.details.category === 'Custom' && usesFreeTextCategory(presentation, draft.details.customCategory) && <label>Custom category<input required maxLength={50}
            value={draft.details.customCategory ?? ''} onChange={event => setDraft({ ...draft, details: { ...draft.details, customCategory: event.target.value } })} /></label>}
          <label>Description<textarea maxLength={500} value={draft.details.description}
            onChange={event => setDraft({ ...draft, details: { ...draft.details, description: event.target.value } })} /></label>
          <label>Distance from project<input maxLength={50} placeholder="e.g. 3.5 km"
            value={draft.details.distanceFromProject ?? ''}
            onChange={event => setDraft({ ...draft, details: { ...draft.details, distanceFromProject: event.target.value } })} /></label>
          <label className="map-library-color">Color<input type="color" value={draft.outlineStyle?.color ?? draft.color ?? '#80a8ff'} onChange={event => {
            const color = event.target.value;
            setDraft({ ...draft, color, outlineStyle: { ...draft.outlineStyle, color } });
          }} /></label>
          {draft.details.category !== 'Road' && <MapPhotoFields photos={mapPhotos(draft.details)} busy={busy}
            onRemove={index => setDraft({ ...draft, details: { ...draft.details, photo: null,
              photos: mapPhotos(draft.details).filter((_, position) => position !== index) } })}
            onAdd={async files => {
              setError(''); setBusy(true);
              try {
                const photos = await appendMapPhotos(mapPhotos(draft.details), files);
                setDraft({ ...draft, details: { ...draft.details, photo: null, photos } });
              } catch (failure) { setError(errorMessage(failure)); }
              finally { setBusy(false); }
            }} />}
          <div className="button-row">
            <button className="primary" disabled={!draft.label.trim()}>Save map item</button>
            <button type="button" onClick={() => { setDraft(undefined); setError(''); }}>Cancel</button>
          </div>
        </fieldset>
      </form>}
      {message && <small role="status">{message}</small>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  </details>;
}
