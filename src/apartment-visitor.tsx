import { MediaFilename } from './media-filename.tsx';
import { visitorPanelAttributes } from '../shared/visitor-gallery.ts';
import type { BlockForm, InventoryPalette, ProjectDetail } from '../shared/model.ts';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { apartmentPriceLabel } from '../shared/model.ts';
import type { Section } from '../shared/model.ts';
import { api, errorMessage, json } from './api.ts';
import { sceneName, sceneOrder } from './scene-picker.tsx';

export function FloorNavigator({ floor, apartment, sections, palette, navigate, defaultOpen }: {
  floor: Section; apartment?: Section; sections: Section[]; palette: InventoryPalette; navigate(id: string): void; defaultOpen?: boolean;
}) {
  const [towerId, setTowerId] = useState(floor.parentId ?? '');
  const [search, setSearch] = useState('');
  const panel = useRef<HTMLDetailsElement>(null);
  const towers = sections.filter(item => item.kind === 'Tower').sort(sceneOrder);
  const query = search.trim().toLowerCase();
  const floors = sections.filter(item => item.kind === 'Floor' && item.parentId === towerId).sort(sceneOrder)
    .filter(item => !query || item.name.toLowerCase().includes(query) || String(item.number) === query);
  const units = apartment && towerId === floor.parentId
    ? sections.filter(item => item.kind === 'Unit' && item.parentId === floor.id).sort(sceneOrder)
    : [];
  function visit(id: string) {
    if (panel.current) panel.current.open = false;
    navigate(id);
  }
  return <details ref={panel} className="visitor-surface apartment-jump" {...visitorPanelAttributes(defaultOpen)}>
    <summary>Browse floors</summary>
    <div className="apartment-jump-body">
      {towers.length > 4 && <label>Tower<select value={towerId} onChange={event => {
        setTowerId(event.target.value);
        setSearch('');
      }}>{towers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <form onSubmit={event => {
        event.preventDefault();
        const exact = floors.find(item => String(item.number) === query || item.name.toLowerCase() === query);
        if (query && (exact || floors.length === 1)) visit((exact ?? floors[0]).id);
      }}>
        <label>Find a floor<input type="search" value={search} placeholder="Enter floor number or name"
          onChange={event => setSearch(event.target.value)} /></label>
      </form>
      {towers.length <= 4 && <div className="floor-navigator-towers" role="group" aria-label="Choose tower">{towers.map(item =>
        <button key={item.id} aria-pressed={towerId === item.id} onClick={() => {
          setTowerId(item.id);
          setSearch('');
        }}>{item.name}</button>)}</div>}
      <h3>Floors</h3>
      {floors.length ? <div className="floor-number-list" role="group" aria-label="Open a floor plan">{floors.map(item =>
        <button key={item.id} aria-current={!apartment && item.id === floor.id ? 'page' : undefined}
          title={item.name} aria-label={item.name} onClick={() => visit(item.id)}>{item.number ?? item.name}</button>)}</div> : <p>No matching floors.</p>}
      {units.length > 0 && <>
        <h3>Apartments on {floor.name}</h3>
        <div className="apartment-jump-grid" role="group" aria-label="Apartments">{units.map(unit =>
          <button key={unit.id} aria-current={unit.id === apartment?.id ? 'page' : undefined} onClick={() => visit(unit.id)}
            title={'Apartment ' + unit.name + ' · ' + unit.inventoryStatus}>
            {unit.inventoryStatus !== 'Unspecified' && <i className="status-dot" style={{ background: palette[unit.inventoryStatus] }} />}{unit.name}
          </button>)}</div>
      </>}
    </div>
  </details>;
}

export function ApartmentVisitor({ apartment, sections, palette, projectPath, settings, tourUrl, navigate, salesReferral, salesDesk, onRequestSaved, browseFloorsOpen }: {
  apartment: Section; sections: Section[]; palette: InventoryPalette; projectPath: string; settings?: BlockForm; tourUrl?: string | null; navigate(id: string): void; salesReferral?: string; salesDesk?: boolean;
  onRequestSaved?(): void; browseFloorsOpen?: boolean;
}) {
  const currentFloor = sections.find(item => item.id === apartment.parentId);
  const tower = sections.find(item => item.id === currentFloor?.parentId);
  const config = { ...settings, ...apartment.blockForm };
  const status = apartment.inventoryStatus === 'Unspecified' ? 'Not set' : apartment.inventoryStatus;
  const size = apartment.apartmentSizeSqFt != null ? apartment.apartmentSizeSqFt.toLocaleString('en-IN') + ' sq ft' : 'Not set';
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<{ requestId: string | null }>();
  const [error, setError] = useState('');
  const apartmentTour = tourUrl;
  const price = apartmentPriceLabel(apartment.apartmentPrice);
  const canBlock = apartment.inventoryStatus === 'Available';

  return <aside className="visitor-apartment-tools" aria-label="Apartment tools">
    {!salesDesk && currentFloor && <FloorNavigator floor={currentFloor} apartment={apartment} sections={sections} palette={palette} navigate={navigate} defaultOpen={browseFloorsOpen} />}
    <section className="visitor-surface apartment-detail-card">
      <h2>Apartment {apartment.name}</h2>
      <dl>
        <div><dt>Status</dt><dd><i className="status-dot" style={{ background: palette[apartment.inventoryStatus] }} />{apartment.inventoryStatus === 'Unspecified' ? 'Not set' : apartment.inventoryStatus}</dd></div>
        {apartment.apartmentType && <div><dt>Type</dt><dd>{apartment.apartmentType}</dd></div>}
        {apartment.apartmentSizeSqFt != null && <div><dt>Area</dt><dd>{apartment.apartmentSizeSqFt.toLocaleString('en-IN')} sq ft</dd></div>}
        {price && <div><dt>Price</dt><dd>{price}</dd></div>}
      </dl>
      <div className="apartment-card-actions">
        <button type="button" disabled={!canBlock} aria-describedby={!canBlock ? 'block-availability-note' : undefined}
          onClick={() => {
            setReceipt(undefined);
            setError('');
            dialog.current?.showModal();
          }}>{salesDesk ? 'Block now' : 'Enquire about this flat'}</button>
        {apartmentTour
          ? <a className="visitor-accent" href={apartmentTour} target="_blank" rel="noopener noreferrer">VR tour ↗</a>
          : <button type="button" disabled title="No VR tour link has been added">VR tour</button>}
      </div>
      {!canBlock && <p className="block-availability-note" id="block-availability-note">
        {salesDesk ? 'Block requests are open for available apartments.' : 'This apartment is currently unavailable.'}</p>}
    </section>
    <dialog ref={dialog} onCancel={event => { if (pending) event.preventDefault(); }} className={'apartment-request-dialog' + (apartment.unitPlanId ? ' has-unit-plan' : '')} aria-labelledby="apartment-request-title">
      <div className="apartment-request-header"><div>
        <h2 id="apartment-request-title">Unit {apartment.name} <span className="block-unit-status"><i className="status-dot" style={{ background: palette[apartment.inventoryStatus] }} />{status}</span></h2>
        <p>{[tower?.name, currentFloor && sceneName(currentFloor)].filter(Boolean).join(' · ')}</p>
      </div>
        <button aria-label="Close request form" disabled={pending} onClick={() => dialog.current?.close()}>✕</button></div>
      {receipt ? <div className="request-receipt" role="status">
        <p>{salesDesk ? 'Block request sent to the admin for approval.' : 'Enquiry received. The sales team can review it.'}</p>
        {receipt.requestId && <p>Request ID <code>{receipt.requestId}</code></p>}
      </div> :
        <div className="block-form-layout">
          {apartment.unitPlanId && <img className="block-unit-plan" src={'/api/media/' + apartment.unitPlanId} alt={'2D plan for unit ' + apartment.name} />}
          <form onSubmit={async event => {
          event.preventDefault();
          setPending(true);
          setError('');
          const form = new FormData(event.currentTarget);
          if (salesReferral && /^[a-f0-9-]{36}$/i.test(salesReferral)) form.set('salesReferral', salesReferral);
          try {
            const receipt = await api<{ requestId: string | null }>('/viewer' + projectPath + '/apartments/' + apartment.id + '/requests',
              json('POST', { ...Object.fromEntries(form), ...(salesDesk ? { requestBlock: true } : {}) }));
            setReceipt(receipt);
            onRequestSaved?.();
          } catch (error) { setError(errorMessage(error)); }
          finally { setPending(false); }
        }}>
          <dl className="block-unit-facts">
            <div><dt>Configuration</dt><dd>{apartment.apartmentType || 'Not set'}</dd></div>
            <div><dt>Size</dt><dd>{size}</dd></div>
            <div><dt>Floor</dt><dd>{currentFloor ? sceneName(currentFloor) : 'Not set'}</dd></div>
            {config.facing && <div><dt>Facing</dt><dd>{config.facing}</dd></div>}
            <div className="block-unit-price"><dt>Indicative price</dt><dd>{price || 'On request'}</dd></div>
          </dl>
          {config.heading && <h3>{config.heading}</h3>}
          <div className="apartment-request-fields">
            <label>First name<input name="firstName" autoComplete="given-name" maxLength={100} required /></label>
            <label>Last name<input name="lastName" autoComplete="family-name" maxLength={100} required /></label>
            <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
            <label>Phone with country code<input name="phone" type="tel" autoComplete="tel" maxLength={24} placeholder="+91 …" required /></label>
          </div>
          <label>Channel partner (optional)<input name="channelPartner" maxLength={100} /></label>
          <label>Message (optional)<textarea name="message" maxLength={1000} rows={2}
            defaultValue={`I'm interested in apartment ${apartment.name}${tower ? ' in ' + tower.name : ''}. Please send me more details.`} /></label>
          {config.note && <p>{config.note}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="visitor-accent" disabled={pending}>{pending ? 'Sending…' : salesDesk ? 'Send for approval' : 'Send enquiry'}</button>
          {(config.salesPhone || config.salesEmail) && <div className="block-sales-contact">
            {config.salesPhone && <a href={'tel:' + config.salesPhone.replace(/[^+\d]/g, '')}>
              <span aria-hidden="true">☎</span><span><small>Call sales</small>{config.salesPhone}</span>
            </a>}
            {config.salesEmail && <a href={'mailto:' + config.salesEmail}>
              <span aria-hidden="true">✉</span><span><small>Email sales</small>{config.salesEmail}</span>
            </a>}
          </div>}
        </form></div>}
    </dialog>
  </aside>;
}

function BlockFormSettings({ path, apartment, settings, update }: {
  path: string; apartment?: Section; settings?: BlockForm;
  update(settings?: BlockForm, unitPlanId?: string | null): void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const endpoint = apartment ? path + '/sections/' + apartment.id : path;

  async function change(action: () => Promise<void>, success: string) {
    setBusy(true);
    setNotice('');
    setFailure('');
    try { await action(); setNotice(success); }
    catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="panel reuse-floor-plan block-author-settings">
    <h3>{apartment ? 'Unit ' + apartment.name : 'Form defaults'}</h3>
    <p>{apartment ? 'Leave blank to use project defaults. Apply typical floor to reuse these settings for matching apartment slots.' :
      'These settings apply to every apartment unless you customize its form.'}</p>
    <form onSubmit={async event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const form = Object.fromEntries([...values].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value));
      await change(async () => update(await api<BlockForm>(endpoint + '/block-form', json('PUT', {
        ...form, ...(apartment ? {
          imageLayout: settings?.imageLayout, renderShare: settings?.renderShare,
          imageStyle: settings?.imageStyle, showImageTourButton: settings?.showImageTourButton,
          imageTourButtonAlignment: settings?.imageTourButtonAlignment,
        } : {}),
      }))), 'Block Now settings saved.');
    }}>
      <div className="structure-grid">
        <label>Form heading<input name="heading" maxLength={100} defaultValue={settings?.heading} /></label>
        <label>Sales email<input name="salesEmail" type="email" maxLength={254} defaultValue={settings?.salesEmail} /></label>
        <label>Sales phone<input name="salesPhone" type="tel" maxLength={24} defaultValue={settings?.salesPhone} /></label>
        {apartment && <label>Facing<input name="facing" maxLength={100} defaultValue={settings?.facing} placeholder="e.g. Central Park" /></label>}
      </div>
      <label>Note to visitors<textarea name="note" rows={2} maxLength={500} defaultValue={settings?.note} /></label>
      <div className="button-row"><button className="primary" disabled={busy}>Save form settings</button></div>
    </form>
    {notice && <p role="status">{notice}</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
  </section>;
}

type ImageStyle = NonNullable<BlockForm['imageStyle']>;
const defaultImageStyle: ImageStyle = { radius: 12, strokeWidth: 1, strokeColor: null, placement: 'render-left', alignment: 'center' };

export function apartmentImagePresentation(style = defaultImageStyle, share = 50) {
  return {
    'data-image-placement': style.placement,
    'data-image-alignment': style.alignment,
    style: {
      '--image-frame-radius': style.radius + 'px',
      '--image-frame-stroke': style.strokeWidth + 'px',
      '--image-frame-color': style.strokeColor ?? 'var(--visitor-line, #6e7888)',
      '--image-render-share': share + 'fr',
      '--image-plan-share': (100 - share) + 'fr',
    } as CSSProperties,
  };
}

export function ApartmentImageSettings({ path, apartment, update }: {
  path: string; apartment: Section; update(settings?: BlockForm, unitPlanId?: string | null): void;
}) {
  const settings = apartment.blockForm;
  const endpoint = path + '/sections/' + apartment.id;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [imageLayout, setImageLayout] = useState(settings?.imageLayout ?? 'both');
  const [renderShare, setRenderShare] = useState(settings?.renderShare ?? 50);
  const [imageStyle, setImageStyle] = useState(settings?.imageStyle ?? defaultImageStyle);
  const [showImageTourButton, setShowImageTourButton] = useState(settings?.showImageTourButton ?? true);
  const [imageTourButtonAlignment, setImageTourButtonAlignment] = useState(settings?.imageTourButtonAlignment ?? 'right');
  async function change(action: () => Promise<void>, success: string) {
    setBusy(true);
    setNotice('');
    setFailure('');
    try { await action(); setNotice(success); }
    catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function changePlan(file?: File) {
    await change(async () => {
      const result = await api<{ imageId: string | null }>(endpoint + '/unit-plan', {
        method: 'PUT', ...(file ? { headers: { 'Content-Type': file.type }, body: file } : {}),
      });
      update(undefined, result.imageId);
    }, file ? '2D unit plan saved.' : '2D unit plan removed.');
  }

  return <details className="panel reuse-floor-plan block-author-settings">
    <summary>2D plan and image layout</summary>
    <div className="block-plan-settings">
      <strong>2D unit plan</strong>
      {apartment.unitPlanId && <img src={'/api/media/' + apartment.unitPlanId} alt="Current 2D unit plan" />}
      <MediaFilename id={apartment.unitPlanId} fallback="2D plan uploaded" />
      <div className="button-row">
        <label className="file-button">{apartment.unitPlanId ? 'Replace plan image' : 'Upload plan image'}
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void changePlan(file);
          }} />
        </label>
        {apartment.unitPlanId && <button type="button" disabled={busy} onClick={() => void changePlan()}>Remove plan image</button>}
      </div>
      <form onSubmit={event => {
        event.preventDefault();
        void change(async () => update(await api<BlockForm>(endpoint + '/block-form',
          json('PUT', { ...settings, imageLayout, renderShare, imageStyle, showImageTourButton, imageTourButtonAlignment }))), 'Apartment image layout saved.');
      }}>
        <label>Visitor image layout<select value={imageLayout} disabled={busy}
          onChange={event => setImageLayout(event.target.value as typeof imageLayout)}>
          <option value="both">Render and 2D plan</option>
          <option value="render">Render only</option>
          <option value="plan">2D plan only</option>
        </select></label>
        {imageLayout === 'both' && <label>Image split · Render {renderShare}% / Plan {100 - renderShare}%
          <input type="range" min="25" max="75" value={renderShare} disabled={busy}
            onChange={event => setRenderShare(event.target.valueAsNumber)} />
        </label>}
        <div className="structure-grid">
          {imageLayout === 'both' && <label>Image placement<select value={imageStyle.placement}
            onChange={event => setImageStyle({ ...imageStyle, placement: event.target.value as ImageStyle['placement'] })}>
            <option value="render-left">Render left, plan right</option>
            <option value="plan-left">Plan left, render right</option>
            <option value="render-top">Render above plan</option>
            <option value="plan-top">Plan above render</option>
          </select></label>}
          <label>Vertical alignment<select value={imageStyle.alignment}
            onChange={event => setImageStyle({ ...imageStyle, alignment: event.target.value as ImageStyle['alignment'] })}>
            <option value="start">Top</option><option value="center">Center</option><option value="end">Bottom</option>
          </select></label>
          <label>Rounded corners · {imageStyle.radius}px<input type="range" min="0" max="40" value={imageStyle.radius}
            onChange={event => setImageStyle({ ...imageStyle, radius: event.target.valueAsNumber })} /></label>
          <label>Border width · {imageStyle.strokeWidth}px<input type="range" min="0" max="6" value={imageStyle.strokeWidth}
            onChange={event => setImageStyle({ ...imageStyle, strokeWidth: event.target.valueAsNumber })} /></label>
          <label>Border color<input type="color" value={imageStyle.strokeColor ?? '#6e7888'}
            onChange={event => setImageStyle({ ...imageStyle, strokeColor: event.target.value })} /></label>
          <div className="button-row"><button type="button" disabled={imageStyle.strokeColor == null}
            onClick={() => setImageStyle({ ...imageStyle, strokeColor: null })}>Use theme border color</button></div>
        </div>
        <label className="check"><input type="checkbox" checked={showImageTourButton} disabled={busy}
          onChange={event => setShowImageTourButton(event.target.checked)} />
          Show VR tour button on the image
        </label>
        {showImageTourButton && <label>VR tour button alignment
          <select value={imageTourButtonAlignment} disabled={busy}
            onChange={event => setImageTourButtonAlignment(event.target.value as typeof imageTourButtonAlignment)}>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>}
        <div className={'unit-image-layout-sample' + (imageLayout === 'both' ? ' apartment-image-pair' : '')}
          aria-label="Apartment image layout preview" {...apartmentImagePresentation(imageStyle, renderShare)}>
          {imageLayout !== 'plan' && <div className="apartment-render-pane">{apartment.imageId && <img src={'/api/media/' + apartment.imageId} alt="" />}<span>Render</span></div>}
          {imageLayout !== 'render' && <div className="visitor-unit-plan">{apartment.unitPlanId && <img src={'/api/media/' + apartment.unitPlanId} alt="" />}<span>2D plan</span></div>}
        </div>
        <button className="primary" disabled={busy}>Save image layout</button>
      </form>
    </div>
    {notice && <p role="status">{notice}</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
  </details>;
}

export function BlockFormDashboard({ path, project, initial, update, canSeeRequests = true }: {
  canSeeRequests?: boolean;
  path: string; project: ProjectDetail; initial: Section;
  update(change: (project: ProjectDetail) => ProjectDetail): void;
}) {
  const towers = project.sections.filter(item => item.kind === 'Tower').sort(sceneOrder);
  const initialFloor = initial.kind === 'Unit' ? project.sections.find(item => item.id === initial.parentId) :
    initial.kind === 'Floor' ? initial : undefined;
  const [towerId, setTowerId] = useState(initialFloor?.parentId ?? (initial.kind === 'Tower' ? initial.id : towers[0]?.id));
  const [floorId, setFloorId] = useState(initialFloor?.id);
  const [unitId, setUnitId] = useState(initial.kind === 'Unit' ? initial.id : undefined);
  const [tab, setTab] = useState(initial.kind === 'Unit' ? 'units' : 'defaults');
  const floors = project.sections.filter(item => item.kind === 'Floor' && item.parentId === towerId).sort(sceneOrder);
  const floor = floors.find(item => item.id === floorId) ?? floors[0];
  const units = project.sections.filter(item => item.kind === 'Unit' && floor && item.parentId === floor.id).sort(sceneOrder);
  const unit = units.find(item => item.id === unitId) ?? units[0];
  return <section className="panel structure-form">
    <h2>Block Now forms</h2>
    <div className="button-row" aria-label="Block Now settings">
      {[['defaults', 'Form defaults'], ['units', 'Unit forms'], ['requests', 'Enquiries']].filter(([id]) => id !== 'requests' || canSeeRequests).map(([id, name]) =>
        <button key={id} className={tab === id ? 'active' : ''} aria-pressed={tab === id}
          onClick={() => setTab(id)}>{name}</button>)}
    </div>
    {tab === 'defaults' && <BlockFormSettings path={path} settings={project.blockForm}
      update={blockForm => update(current => ({ ...current, blockForm }))} />}
    {tab === 'requests' && <ApartmentRequests path={path} initiallyOpen showSourceFilters
      onBlockApproved={id => update(current => ({ ...current, sections: current.sections.map(section =>
        section.id === id ? { ...section, inventoryStatus: 'Blocked' } : section) }))} />}
    {tab === 'units' && <>
      <div className="structure-grid">
        <label>Tower<select value={towerId ?? ''} onChange={event => {
          setTowerId(event.target.value); setFloorId(undefined); setUnitId(undefined);
        }}>
          {!towers.length && <option value="">No towers</option>}
          {towers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Floor<select value={floor?.id ?? ''} onChange={event => { setFloorId(event.target.value); setUnitId(undefined); }}>
          {!floors.length && <option value="">No floors</option>}
          {floors.map(item => <option key={item.id} value={item.id}>{sceneName(item)}</option>)}
        </select></label>
        <label>Apartment<select value={unit?.id ?? ''} onChange={event => setUnitId(event.target.value)}>
          {!units.length && <option value="">No apartments</option>}
          {units.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      {unit && <BlockFormSettings key={unit.id} path={path} apartment={unit} settings={unit.blockForm}
        update={(blockForm, unitPlanId) => update(current => ({ ...current, sections: current.sections.map(item =>
          item.id !== unit.id ? item : { ...item, ...(blockForm ? { blockForm } : {}), ...(unitPlanId !== undefined ? { unitPlanId } : {}) }) }))} />}
    </>}
  </section>;
}

type ApartmentRequest = { id: string; createdAt: string; apartment: string; floor: string; tower: string;
  firstName: string; lastName: string; email: string; phone: string; channelPartner: string; message?: string; salesCode?: string | null; salesName?: string | null;
  reviewStatus: 'enquiry' | 'pending' | 'approved' | 'rejected'; reviewedAt?: string | null; reviewedBy?: string | null;
};
const requestState = { enquiry: 'Enquiry', pending: 'Pending approval', approved: 'Approved', rejected: 'Rejected' };

export function ApartmentRequests({ path, initiallyOpen = false, revision = 0, showSourceFilters = false, onBlockApproved }: {
  path: string; initiallyOpen?: boolean; revision?: number; showSourceFilters?: boolean;
  onBlockApproved?(id: string): void;
}) {
  const [requests, setRequests] = useState<ApartmentRequest[]>();
  const [error, setError] = useState('');
  const [open, setOpen] = useState(initiallyOpen);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [review, setReview] = useState('');
  const [decisionPending, setDecisionPending] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionRevision, setDecisionRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (source) params.set('source', source);
    if (review) params.set('reviewStatus', review);
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      void api<ApartmentRequest[]>(path + '/apartment-requests?' + params, { signal: controller.signal })
        .then(items => { if (!controller.signal.aborted) setRequests(items); })
        .catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 160);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, path, revision, query, source, review, decisionRevision]);

  async function decide(request: ApartmentRequest, decision: 'approved' | 'rejected') {
    if (decision === 'approved' && !window.confirm('Block apartment ' + request.apartment +
      ' for this customer? Other pending requests for this apartment will be rejected.')) return;
    setDecisionPending(true);
    setDecisionError('');
    try {
      const { apartmentId } = await api<{ apartmentId: string }>(
        path + '/apartment-requests/' + request.id + '/decision', json('PUT', { decision }));
      if (decision === 'approved') onBlockApproved?.(apartmentId);
      setDecisionRevision(value => value + 1);
    } catch (error) { setDecisionError(errorMessage(error)); }
    finally { setDecisionPending(false); }
  }
  return <details className="panel reuse-floor-plan" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Apartment block requests</summary>
    {decisionError && <p role="alert">{decisionError}</p>}
    {showSourceFilters && <div className="inline-form enquiry-source-filters">
      <label>Lead source<select value={source} onChange={event => setSource(event.target.value)}>
        <option value="">All sources</option><option value="sales">Salesperson</option>
        <option value="partner">Channel partner</option><option value="direct">Direct enquiry</option>
      </select></label>
      <label>Request status<select value={review} onChange={event => setReview(event.target.value)}>
        <option value="">All requests</option>
        {Object.entries(requestState).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Search requests<input type="search" placeholder="Request ID, sales name, or partner"
        value={query} maxLength={100} onChange={event => setQuery(event.target.value)} /></label>
    </div>}
    {error ? <p role="alert">{error}</p> : loading || !requests ? <p role="status">Loading requests…</p> :
      requests.length ? <ul className="apartment-request-list">{requests.map(request => <li key={request.id}>
        <div className="button-row">
          <strong>{request.tower} · {request.floor} · Apartment {request.apartment}</strong>
          <span className="team-badge" data-request-status={request.reviewStatus}>{requestState[request.reviewStatus]}</span>
        </div>
        <p>{request.firstName} {request.lastName} · {request.email} · {request.phone}</p>
        {request.message && <p>{request.message}</p>}
        <dl className="enquiry-attribution">
          <div><dt>Request ID</dt><dd><code>{request.id}</code></dd></div>
          <div><dt>Salesperson</dt><dd>{request.salesCode ? <>{request.salesName || 'Sales referral'} <small>{request.salesCode}</small></> : 'Unassigned'}</dd></div>
          <div><dt>Channel partner</dt><dd>{request.channelPartner || 'Unspecified'}</dd></div>
        </dl>
        <small>{new Date(request.createdAt).toLocaleString()}{request.reviewedBy && ' · Reviewed by ' + request.reviewedBy}</small>
        {showSourceFilters && request.reviewStatus === 'pending' && <div className="button-row">
          <button type="button" className="primary" disabled={decisionPending} onClick={() => void decide(request, 'approved')}>Approve block</button>
          <button type="button" disabled={decisionPending} onClick={() => void decide(request, 'rejected')}>Reject</button>
        </div>}
      </li>)}</ul> : <p>{query || source || review ? 'No block requests match these filters.' : 'No block requests yet.'}</p>}
  </details>;
}
