import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ApartmentDetailsUpdate, InventoryPalette, PriceUnit, Section, Structure, Status, TowerDetails, NewFloor } from '../shared/model.ts';
import { sceneName, sceneOrder } from './scene-picker.tsx';
import { apartmentPriceLabel, defaultInventoryPalette, inventoryStatusInput, priceToRupees, priceUnits, statuses, structureInput } from '../shared/model.ts';

type TowerDraft = {
  name: string; count: number; first: number; flats: number; existingSectionId: string;
  initialStatus: typeof statuses[number];
  overrides: Record<number, { name?: string; flats?: number; existingSectionId?: string; number?: number; skip?: boolean }>;
};

function defaultTower(index: number): TowerDraft {
  return { name: 'Tower ' + (index + 1), count: 10, first: 1, flats: 4, existingSectionId: '', initialStatus: 'Available', overrides: {} };
}

export function StructureForm({ existing = [], singleTower = false, busy, onSave, onCancel, branding }: {
  existing?: Section[];
  branding?: ReactNode;
  singleTower?: boolean;
  busy: boolean;
  onSave(towers: Structure): void;
  onCancel(): void;
}) {
  const [towers, setTowers] = useState(() => [singleTower ? { ...defaultTower(0), name: '' } : defaultTower(0)]);
  const [error, setError] = useState('');
  const update = (index: number, patch: Partial<TowerDraft>) => setTowers(items =>
    items.map((item, current) => current === index ? { ...item, ...patch } : item));

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = structureInput.safeParse(towers.map(tower => ({
      name: tower.name,
      existingSectionId: tower.existingSectionId || null,
      initialStatus: tower.initialStatus,
      floors: Array.from({ length: tower.count }, (_, index) => {
        const generated = tower.first + index;
        const override = tower.overrides[generated];
        const number = override?.number ?? generated;
        return { number, name: override?.name?.trim() || 'Floor ' + number, flats: override?.flats ?? tower.flats,
          existingSectionId: override?.existingSectionId || null, skip: override?.skip };
      }).filter(floor => !floor.skip).map(({ skip, ...floor }) => floor),
    })));
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    setError('');
    onSave(result.data);
  }

  return <form className="panel structure-form" onSubmit={submit}>
    <div className="project-title"><h2>{singleTower ? 'Add tower' : 'Project structure'}</h2><button type="button" onClick={onCancel} disabled={busy}>Cancel</button></div>
    <p>Set the tower and floor details. The studio creates their scenes and apartment inventory before you upload any renders.</p>
    {branding}
    {!singleTower && <label className="tower-count">Number of towers<select value={towers.length} disabled={busy} onChange={event => {
      const count = Number(event.target.value);
      setTowers(items => Array.from({ length: count }, (_, index) => items[index] ?? defaultTower(index)));
    }}>{Array.from({ length: 20 }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label>}
    {towers.map((tower, index) => <fieldset key={index} disabled={busy}>
      <legend>{singleTower ? 'New tower' : 'Tower ' + (index + 1)}</legend>
      <div className="structure-grid">
        <label>Tower name<input required maxLength={100} value={tower.name} onChange={event => update(index, { name: event.target.value })} /></label>
        <label>Floors to generate<input type="number" required min="1" max="100" value={tower.count || ''} onChange={event => update(index, { count: Math.min(100, Math.max(0, event.target.valueAsNumber || 0)) })} /></label>
        <label>Start numbering at<input type="number" required min="-20" max="200" value={Number.isFinite(tower.first) ? tower.first : ''} onChange={event => update(index, { first: event.target.valueAsNumber })} /></label>
        <label>Starting apartment status<select value={tower.initialStatus} onChange={event => update(index, { initialStatus: event.target.value as typeof statuses[number] })}>
          {statuses.map(status => <option key={status} value={status}>{status === 'Unspecified' ? 'Leave unset' : status}</option>)}
        </select></label>
        <label>Typical apartments per floor<input type="number" required min="0" max="30" value={Number.isFinite(tower.flats) ? tower.flats : ''} onChange={event => update(index, { flats: event.target.valueAsNumber })} /></label>
      </div>
      <p>Use 1 for Floor 1, 0 for ground, or a negative number for basements. The starting number only fills the list below.</p>
      {existing.length > 0 && <label>Reuse an existing tower scene<select value={tower.existingSectionId} onChange={event => update(index, { existingSectionId: event.target.value })}>
        <option value="">Create a new scene</option>
        {existing.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}</select></label>}
      <details><summary>Edit, renumber or skip individual floors</summary>
        <p>Use names such as Lobby, Podium, Refuge, or Penthouse. Enter 0 apartments for a non-residential floor.</p>
        <div className="floor-overrides">
          {Number.isFinite(tower.first) && Array.from({ length: tower.count }, (_, offset) => {
            const number = tower.first + offset;
            const override = tower.overrides[number] ?? {};
            return <div className="structure-grid floor-row" key={number}>
              <label className="check"><input type="checkbox" checked={Boolean(override.skip)} onChange={event =>
                update(index, { overrides: { ...tower.overrides, [number]: { ...override, skip: event.target.checked } } })} /> Skip {number}</label>
              <label>Floor number<input type="number" min="-20" max="200" disabled={override.skip} value={override.number ?? ''}
                placeholder={String(number)} onChange={event => update(index, { overrides: { ...tower.overrides,
                  [number]: { ...override, number: event.target.value === '' ? undefined : event.target.valueAsNumber } } })} /></label>
              <label>Display name<input disabled={override.skip} maxLength={100} value={override.name ?? ''} placeholder={'Floor ' + (override.number ?? number)}
                onChange={event => update(index, { overrides: { ...tower.overrides, [number]: { ...override, name: event.target.value } } })} /></label>
              <label>Apartments<input type="number" min="0" max="30" disabled={override.skip} value={override.flats ?? ''} placeholder={String(tower.flats)}
                onChange={event => update(index, { overrides: { ...tower.overrides, [number]: { ...override, flats: event.target.value === '' ? undefined : event.target.valueAsNumber } } })} /></label>
              {existing.length > 0 && <label>Reuse an existing floor scene<select disabled={override.skip} value={override.existingSectionId ?? ''} onChange={event =>
                update(index, { overrides: { ...tower.overrides, [number]: { ...override, existingSectionId: event.target.value } } })}>
                <option value="">Create a new scene</option>
                {existing.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}</select></label>}
            </div>;
          })}
        </div>
      </details>
    </fieldset>)}
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Generating…' : singleTower ? 'Add tower' : 'Generate project structure'}</button>
  </form>;
}

export function TowerTools({ tower, busy, onDetails }: {
  tower: Section;
  busy: boolean;
  onDetails(details: TowerDetails): void;
}) {
  const [details, setDetails] = useState<TowerDetails>({
    configurations: tower.towerDetails.configurations ?? '',
    area: tower.towerDetails.area ?? '',
    description: tower.towerDetails.description ?? '',
  });
  return <details className="panel tower-tools">
    <summary>Tower settings</summary>
    <form onSubmit={event => { event.preventDefault(); onDetails(details); }}>
      <h2>Shown on site hover</h2>
      <div className="structure-grid">
        {(['configurations', 'area', 'description'] as const).map((field, index) => <label key={field}>
          {['Apartment types', 'Area or range', 'Description'][index]}<input value={details[field]} maxLength={field === 'description' ? 500 : 100}
            onChange={event => setDetails(value => ({ ...value, [field]: event.target.value }))} /></label>)}
      </div>
      <button className="primary" disabled={busy}>Save tower settings</button>
    </form>
  </details>;
}

export function FloorForm({ busy, initialName = '', onAddFloor, submitLabel = 'Add floor', heading }: {
  busy: boolean;
  initialName?: string;
  onAddFloor(floor: NewFloor): Promise<boolean>;
  submitLabel?: string;
  heading?: string;
}) {
  const [number, setNumber] = useState('');
  const [name, setName] = useState(initialName);
  const [flats, setFlats] = useState('0');
  const [initialStatus, setInitialStatus] = useState<typeof statuses[number]>('Available');
  return <form onSubmit={async event => {
      event.preventDefault();
      if (await onAddFloor({ number: Number(number), name: name.trim() || 'Floor ' + number, flats: Number(flats), initialStatus })) {
        setName('');
        setNumber('');
      }
    }}>
      {heading && <h2>{heading}</h2>}
      <div className="structure-grid">
        <label>Floor number<input type="number" required min="-20" max="200" value={number} onChange={event => setNumber(event.target.value)} /></label>
        <label>Display name<input value={name} maxLength={100} placeholder="e.g. Podium" onChange={event => setName(event.target.value)} /></label>
        <label>Apartments<input type="number" required min="0" max="30" value={flats} onChange={event => setFlats(event.target.value)} /></label>
        <label>Starting apartment status<select value={initialStatus} onChange={event => setInitialStatus(event.target.value as typeof statuses[number])}>
          {statuses.map(status => <option key={status}>{status}</option>)}</select></label>
      </div>
      <button disabled={busy}>{submitLabel}</button>
    </form>
}

export function Inventory({ sections, palette, pending, onSavePalette, onStatus, onAssign, onEdit }: {
  sections: Section[];
  palette: InventoryPalette;
  pending: string | null;
  onSavePalette(palette: InventoryPalette): Promise<void>;
  onStatus(ids: string[], status: Status): Promise<boolean>;
  onAssign(ids: string[], details: ApartmentDetailsUpdate): Promise<boolean>;
  onEdit(id: string): void;
}) {
  const towers = sections.filter(section => section.kind === 'Tower').sort(sceneOrder);
  const [tower, setTower] = useState(towers[0]?.id ?? '');
  const [draftPalette, setDraftPalette] = useState(palette);
  const [newStatus, setNewStatus] = useState('');
  const [statusError, setStatusError] = useState('');
  const paletteNames = Object.keys(draftPalette);
  function addStatus() {
    const result = inventoryStatusInput.safeParse(newStatus);
    if (!result.success || paletteNames.some(status => status.toLowerCase() === newStatus.trim().toLowerCase()) || paletteNames.length >= 30) {
      setStatusError('Enter a unique status name of up to 32 characters. You can have up to 30 statuses.');
      return;
    }
    setDraftPalette(current => ({ ...current, [result.data]: '#8aa5ff' }));
    setStatusError('');
    setNewStatus('');
  }
  const [floor, setFloor] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [typeMode, setTypeMode] = useState('');
  const [customType, setCustomType] = useState('');
  const [size, setSize] = useState('');
  const [priceMode, setPriceMode] = useState<'keep' | 'fixed' | 'range' | 'custom' | 'clear'>('keep');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [priceMinUnit, setPriceMinUnit] = useState<PriceUnit>('Lakh');
  const [priceMaxUnit, setPriceMaxUnit] = useState<PriceUnit>('Lakh');
  const [priceText, setPriceText] = useState('');
  const minRupees = priceToRupees(priceMin, priceMinUnit);
  const maxRupees = priceToRupees(priceMax, priceMaxUnit);
  const invalidPriceRange = priceMode === 'range' && minRupees !== null && maxRupees !== null && maxRupees < minRupees;
  const numericPricing = priceMode === 'fixed' || priceMode === 'range';
  const validNumericPricing = minRupees !== null && (priceMode !== 'range' || (maxRupees !== null && !invalidPriceRange));
  const [clearSize, setClearSize] = useState(false);
  const [assignedNotice, setAssignedNotice] = useState('');
  const [nextStatus, setNextStatus] = useState<Status | ''>('');
  const floors = sections.filter(section => section.kind === 'Floor' && section.parentId === tower)
    .sort((a, b) => sceneOrder(b, a));
  const shownFloors = floors.filter(item => !floor || item.id === floor);
  const byFloor = new Map<string, Section[]>();
  for (const apartment of sections) {
    if (apartment.kind !== 'Unit' || !apartment.parentId) continue;
    const list = byFloor.get(apartment.parentId) ?? [];
    list.push(apartment);
    byFloor.set(apartment.parentId, list);
  }
  const selectedApartments = [...byFloor.values()].flat().filter(apartment => selected.has(apartment.id));
  const savedDetails = (apartment: Section) => ({
    Type: apartment.apartmentType || 'Not set',
    Area: apartment.apartmentSizeSqFt == null ? 'Not set' : apartment.apartmentSizeSqFt.toLocaleString('en-IN') + ' sq ft',
    Price: apartmentPriceLabel(apartment.apartmentPrice) || 'Not set',
  });
  const savedRows = selectedApartments.map(apartment => ({ apartment, details: savedDetails(apartment) }));
  const savedSummary = (['Type', 'Area', 'Price'] as const).map(field => {
    const values = new Set(savedRows.map(row => row.details[field]));
    return { field, value: values.size > 1 ? 'Mixed' : [...values][0] };
  });

  function toggle(ids: string[]) {
    setSelected(current => {
      const next = new Set(current);
      const alreadySelected = ids.every(id => current.has(id));
      for (const id of ids) {
        if (alreadySelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  return <section className="panel structure-form inventory-dashboard">
    <h2>Apartment inventory</h2>
    <p>Select apartments or entire floors, then set their status or assign a type and size.</p>
    <details className="panel inventory-color-settings">
      <summary>Inventory colors</summary>
      <form onSubmit={event => { event.preventDefault(); void onSavePalette(draftPalette); }}>
        <div className="inventory-color-swatches">
          {paletteNames.map(status => <label key={status}>
            <input type="color" value={draftPalette[status]} disabled={pending !== null}
              onChange={event => setDraftPalette({ ...draftPalette, [status]: event.target.value })} />
            {status === 'Unspecified' ? 'Not set' : status}
          </label>)}
        </div>
        <div className="button-row inventory-color-actions">
          <input aria-label="Custom status name" placeholder="Custom status name" value={newStatus} maxLength={32} disabled={pending !== null}
            onChange={event => { setNewStatus(event.target.value); setStatusError(''); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addStatus(); } }} />
          <button type="button" disabled={pending !== null || !newStatus.trim()} onClick={addStatus}>Add status</button>
          <button className="primary" disabled={pending !== null || paletteNames.every(status => palette[status] === draftPalette[status])}>Save colors</button>
          <button type="button" disabled={pending !== null} onClick={() => setDraftPalette(current => ({ ...current, ...defaultInventoryPalette }))}>Restore default colors</button>
        </div>
        {statusError && <p role="alert">{statusError}</p>}
      </form>
    </details>
    <nav className="inventory-towers" aria-label="Inventory towers">
      {towers.map(item => <button key={item.id} aria-pressed={item.id === tower} disabled={pending !== null}
        onClick={() => { setTower(item.id); setFloor(''); setSelected(new Set()); }}>{item.name}</button>)}
    </nav>
    <div className="tools">
      <label>Show floors<select value={floor} disabled={pending !== null} onChange={event => {
        setFloor(event.target.value);
      }}>
        <option value="">All floors</option>
        {floors.map(item => <option key={item.id} value={item.id}>{sceneName(item)}</option>)}
      </select></label>
      {floor && <button onClick={() => onEdit(floor)}>Open floor scene</button>}
    </div>
    <div className="inventory-action tools">
      <strong aria-live="polite">{selected.size} selected</strong>
      <label>New status<select value={nextStatus} disabled={pending !== null}
        onChange={event => setNextStatus(event.target.value as Status | '')}>
        <option value="">Choose status</option>
        {Object.keys(palette).map(status => <option key={status} value={status}>{status === 'Unspecified' ? 'Not set' : status}</option>)}</select></label>
      <button className="primary" disabled={pending !== null || !selected.size || !nextStatus} onClick={async () => {
        if (nextStatus && await onStatus([...selected], nextStatus)) setSelected(new Set());
      }}>Apply status</button>
      <button disabled={pending !== null || !selected.size} onClick={() => setSelected(new Set())}>Clear selection</button>
    </div>
    {savedRows.length > 0 && <div className="inventory-saved-details" aria-label="Saved apartment details">
      <strong>{savedRows.length === 1 ? sceneName(savedRows[0].apartment) : 'Selected apartments'}</strong>
      <dl>{savedSummary.map(({ field, value }) => <div key={field}><dt>{field}</dt><dd>{value}</dd></div>)}</dl>
      {savedRows.length > 1 && <details>
        <summary>View details by apartment</summary>
        <ul>{savedRows.map(({ apartment, details }) => <li key={apartment.id}>
          <strong>{sceneName(apartment)}</strong>
          <span>{Object.entries(details).map(([field, value]) => field + ' ' + value).join(' · ')}</span>
        </li>)}</ul>
      </details>}
    </div>}
    <div className="status-legend" aria-label="Availability legend">{Object.keys(palette).map(status =>
      <span key={status}><i className="status-dot" style={{ background: palette[status] }} />
        {status === 'Unspecified' ? 'Not set' : status}</span>)}</div>
    <div className="apartment-map">
      {shownFloors.map(item => {
        const apartments = (byFloor.get(item.id) ?? []).sort(sceneOrder);
        return <div className="apartment-map-row" key={item.id}>
          <button className="inventory-floor" disabled={pending !== null || !apartments.length}
            aria-pressed={apartments.length > 0 && apartments.every(apartment => selected.has(apartment.id))}
            aria-label={'Select all apartments on ' + sceneName(item)}
            onClick={() => toggle(apartments.map(apartment => apartment.id))}>{sceneName(item)}</button>
          <div className="apartment-map-units">{apartments.length ? apartments.map(apartment =>
            <button key={apartment.id} aria-pressed={selected.has(apartment.id)} disabled={pending !== null}
              aria-label={sceneName(apartment) + ', ' + apartment.inventoryStatus}
              title={[sceneName(apartment), apartment.apartmentType, apartment.apartmentSizeSqFt && apartment.apartmentSizeSqFt.toLocaleString() + ' sq ft', apartmentPriceLabel(apartment.apartmentPrice), apartment.inventoryStatus].filter(Boolean).join(' · ')}
              style={{ borderColor: palette[apartment.inventoryStatus] }}
              onClick={() => toggle([apartment.id])}>{apartment.name}</button>) : <p>No apartments</p>}</div>
        </div>;
      })}
    </div>
    {selected.size > 0 && <form className="inventory-action" onSubmit={async event => {
      event.preventDefault();
      const details: ApartmentDetailsUpdate = {};
      if (typeMode === 'custom') details.apartmentType = customType.trim();
      else if (typeMode) details.apartmentType = typeMode === 'clear' ? '' : typeMode;
      if (clearSize) details.apartmentSizeSqFt = null;
      else if (size !== '') details.apartmentSizeSqFt = Number(size);
      if (priceMode === 'custom') {
        if (!priceText.trim()) return;
        details.apartmentPrice = { text: priceText.trim() };
      } else if (priceMode === 'clear') details.apartmentPrice = null;
      else if (priceMode === 'fixed' || priceMode === 'range') {
        if (!validNumericPricing || minRupees === null) return;
        details.apartmentPrice = { min: minRupees, max: priceMode === 'range' ? maxRupees : null,
          ...(priceText.trim() ? { text: priceText.trim() } : {}) };
      }
      setAssignedNotice('');
      if (await onAssign([...selected], details)) {
        setAssignedNotice('Details assigned to ' + selected.size + (selected.size === 1 ? ' apartment.' : ' apartments.'));
        setTypeMode('');
        setCustomType('');
        setSize('');
        setClearSize(false);
        setPriceMode('keep');
        setPriceMin('');
        setPriceMax('');
        setPriceText('');
      }
    }}>
      <h3>Assign apartment details</h3>
      <div className="tools">
        <label>Apartment type<select value={typeMode} disabled={pending !== null}
          onChange={event => setTypeMode(event.target.value)}>
          <option value="">Keep current type</option>
          {['Studio', '1BHK', '2BHK', '2.5BHK', '3BHK', '3.5BHK', '4BHK', '4.5BHK', '5BHK'].map(type =>
            <option key={type}>{type}</option>)}
          <option value="custom">Custom type</option>
          <option value="clear">Clear type</option>
        </select></label>
        {typeMode === 'custom' && <label>Custom type<input value={customType} maxLength={50} required
          disabled={pending !== null} placeholder="e.g. 4BHK Duplex"
          onChange={event => setCustomType(event.target.value)} /></label>}
        <label>Size (sq ft)<input value={size} type="number" min=".01" max="1000000" step="any"
          disabled={pending !== null || clearSize} placeholder="Keep current size"
          onChange={event => setSize(event.target.value)} /></label>
        <label>Pricing (INR)<select value={priceMode} disabled={pending !== null}
          onChange={event => setPriceMode(event.target.value as typeof priceMode)}>
          <option value="keep">Keep current price</option>
          <option value="fixed">Fixed price</option>
          <option value="range">Price range</option>
          <option value="custom">Text only · excluded from price filters</option>
          <option value="clear">Clear price</option>
        </select></label>
        {numericPricing && <>
          <label>{priceMode === 'fixed' ? 'Price' : 'Minimum price'}
            <input inputMode="decimal" maxLength={24} value={priceMin} required placeholder="e.g. 1.5"
              disabled={pending !== null} onChange={event => setPriceMin(event.target.value)} /></label>
          <label>{priceMode === 'fixed' ? 'Price unit' : 'Minimum unit'}<select value={priceMinUnit} disabled={pending !== null}
            onChange={event => setPriceMinUnit(event.target.value as PriceUnit)}>
            {Object.keys(priceUnits).map(unit => <option key={unit}>{unit}</option>)}
          </select></label>
        </>}
        {priceMode === 'range' && <>
          <label>Maximum price<input inputMode="decimal" maxLength={24} value={priceMax} required
            disabled={pending !== null} onChange={event => setPriceMax(event.target.value)} /></label>
          <label>Maximum unit<select value={priceMaxUnit} disabled={pending !== null}
            onChange={event => setPriceMaxUnit(event.target.value as PriceUnit)}>
            {Object.keys(priceUnits).map(unit => <option key={unit}>{unit}</option>)}
          </select></label>
        </>}
        {(numericPricing || priceMode === 'custom') && <label>{priceMode === 'custom' ? 'Price text' : 'Card text (optional)'}
          <input value={priceText} maxLength={120} required={priceMode === 'custom'}
            placeholder="e.g. From ₹1.5 Cr + taxes" disabled={pending !== null}
            onChange={event => setPriceText(event.target.value)} /></label>}
        <button className="primary" disabled={pending !== null || (!typeMode && size === '' && !clearSize && priceMode === 'keep') ||
          (numericPricing && !validNumericPricing) || (priceMode === 'custom' && !priceText.trim()) || (typeMode === 'custom' && !customType.trim())}>Assign</button>
      </div>
      {numericPricing && ((priceMin && minRupees === null) || (priceMode === 'range' && priceMax && maxRupees === null)) &&
        <p role="alert" className="error">Enter a positive amount that converts to whole rupees.</p>}
      {invalidPriceRange && <p role="alert" className="error">Maximum price must be at least the minimum price.</p>}
      <label className="check"><input type="checkbox" checked={clearSize} disabled={pending !== null}
        onChange={event => setClearSize(event.target.checked)} /> Clear saved size</label>
    </form>}
    {assignedNotice && <p role="status">{assignedNotice}</p>}
  </section>;
}
