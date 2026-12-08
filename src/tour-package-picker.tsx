import { useState } from 'react';
import { api, errorMessage } from './api.ts';

type TourPackage = { id: string; name: string; url: string; filename?: string | null };

export function TourPackagePicker({ path, busy, assignedUrl, onChoose }: {
  path: string; busy: boolean; assignedUrl?: string | null; onChoose(url: string): void;
}) {
  const [selected, setSelected] = useState<{ item: TourPackage; previousUrl?: string | null }>();
  const [uploadName, setUploadName] = useState('');
  const [packages, setPackages] = useState<TourPackage[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const active = selected?.previousUrl === assignedUrl && selected ? selected.item :
    packages.find(item => item.url === assignedUrl);
  const previewUrl = active?.url ?? assignedUrl;

  return <details className="reuse-floor-plan panel" onToggle={async event => {
    if (!event.currentTarget.open) return;
    try { setPackages(await api<TourPackage[]>(path + '/vr-packages')); }
    catch (error) { setError(errorMessage(error)); }
  }}>
    <summary>Upload or choose a VR tour ZIP</summary>
    <p>Use the ZIP from Hashtag Immersive’s Export tour button, then save the selected tour link above.</p>
    <label>VR tour ZIP<input type="file" accept=".zip,application/zip" disabled={busy || pending} onChange={async event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) return;
      setUploadName(file.name);
      setPending(true);
      setError('');
      setNotice('');
      try {
        if (file.size > 512 * 1024 * 1024) throw new Error('The VR ZIP must be 512 MiB or smaller.');
        const item = await api<TourPackage>(path + '/vr-packages', {
          method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file,
        });
        setPackages(items => [...items, item]);
        setSelected({ item, previousUrl: assignedUrl });
        onChoose(item.url);
        setNotice('ZIP uploaded. Click Save tour link to assign it.');
      } catch (error) { setError(errorMessage(error)); }
      finally { setPending(false); }
    }} /></label>
    {packages.length > 0 && <label>Uploaded tours
      <select value={active?.id ?? ''} disabled={busy || pending} onChange={event => {
        const item = packages.find(item => item.id === event.target.value);
        if (item) {
          setSelected({ item, previousUrl: assignedUrl });
          onChoose(item.url);
          setNotice('Tour selected. Click Save tour link to assign it.');
        }
      }}>
        <option value="">Choose a tour</option>
        {packages.map(item => <option key={item.id} value={item.id}>{item.name}{item.filename ? ' · ' + item.filename : ''}</option>)}
      </select>
    </label>}
    {pending && <p role="status">Uploading {uploadName}…</p>}
    {previewUrl && <div className="vr-package-preview">
      <strong>{active?.filename ?? active?.name ?? 'Assigned VR tour'}</strong>
      <a href={previewUrl} target="_blank" rel="noopener noreferrer">Open VR preview ↗</a>
      <small className="media-filename">{previewUrl}</small>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </details>;
}
