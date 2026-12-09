import { initializeStudioTheme, ThemeSwitch } from './studio-theme.tsx';
import { GettingStarted, PlanIllustration } from './getting-started.tsx';
import { SalesDesk, SignIn, StudioBrand, TeamSettings, type StudioUser } from './studio-access.tsx';
import { MediaFilename } from './media-filename.tsx';
import { MapLibrarySettings } from './map-library-settings.tsx';
import { GallerySettings } from './visitor-gallery.tsx';
import { emptyGallery, visitorPanelAttributes, type VisitorGallery } from '../shared/visitor-gallery.ts';
import type { MapLibraryItem } from '../shared/model.ts';
import { NorthSettings, SceneCompass } from './scene-compass.tsx';
import { appearanceColors, ProjectAppearanceSettings } from './project-appearance.tsx';
import { defaultInventoryPalette, defaultProjectAppearance, towerLayoutKey } from '../shared/model.ts';
import { TourPackagePicker } from './tour-package-picker.tsx';
import { apartmentImagePresentation, ApartmentImageSettings, ApartmentVisitor, BlockFormDashboard, FloorNavigator } from './apartment-visitor.tsx';
import { Fragment, lazy, StrictMode, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { ApartmentDetailsUpdate, BlockForm, InventoryPalette, Hotspot, NewFloor, Project, ProjectAppearance, ProjectDetail, Section, Status, Structure, TowerDetails, VisitorIntro } from '../shared/model.ts';
import { FloorForm, Inventory, StructureForm, TowerTools } from './structure.tsx';
import { ScenePicker, sceneName, sceneNameKey, sceneOrder } from './scene-picker.tsx';
import { emptyFilters } from './visitor-filters.ts';
import type { PreparedScene } from './workspace.tsx';
import './style.css';
import './studio.css';

import { api, errorMessage, json } from './api.ts';

initializeStudioTheme();

const Workspace = lazy(() => import('./workspace.tsx').then(module => ({ default: module.Workspace })));

function App() {
  const params = new URLSearchParams(window.location.search);
  const publicId = params.get('tour');
  const referral = params.get('sales');
  if (publicId) return <main className="layout public-tour-layout">
    <ProjectView id={publicId} publicView salesReferral={referral ?? undefined} canLeave={() => true}
      onDraftChange={() => {}} onClose={() => { window.location.href = window.location.pathname; }}
      onRenamed={() => {}} onDeleted={() => {}} />
  </main>;
  return <StudioAccess />;
}

function StudioAccess() {
  const [session, setSession] = useState<{ user: StudioUser | null; setup: boolean }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void api<{ user: StudioUser | null; setup: boolean }>('/auth/session', { signal: controller.signal }).then(setSession)
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    return () => controller.abort();
  }, []);
  if (!session) return <p role="status">{error || 'Loading studio…'}</p>;
  if (!session.user) return <SignIn setup={session.setup} onSignIn={user => setSession({ user, setup: false })} />;
  return <StudioHome user={session.user} onSignOut={async () => {
    await api('/auth/logout', { method: 'POST' });
    setSession({ user: null, setup: false });
  }} />;
}

function StudioHome({ user, onSignOut }: { user: StudioUser; onSignOut(): Promise<void> }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [current, setCurrent] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [team, setTeam] = useState(false);
  const [account, setAccount] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const canLeave = () => !draftOpen || window.confirm('Discard the unsaved hotspot?');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [projectLogo, setProjectLogo] = useState<File>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openingBackup, setOpeningBackup] = useState(false);
  const [guide, setGuide] = useState(false);
  const [openingDemo, setOpeningDemo] = useState(false);
  const [demoError, setDemoError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<Project[]>('/projects', { signal: controller.signal }).then(list => {
      setProjects(list);
      if (user.role === 'sales') setCurrent(current => current || list[0]?.id || '');
    }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    return () => controller.abort();
  }, []);

  async function openBackup(file: File, reportError = setError) {
    if (!canLeave()) return false;
    setOpeningBackup(true);
    setError('');
    try {
      const project = await api<Project>('/project-backups', {
        method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file,
      });
      setProjects(list => [project, ...list]);
      setCreating(false);
      setDraftOpen(false);
      setCurrent(project.id);
      return true;
    } catch (error) { reportError(errorMessage(error)); return false; }
    finally { setOpeningBackup(false); }
  }

  async function openDemo() {
    setOpeningDemo(true);
    setDemoError('');
    try {
      const response = await fetch('/demo/Juniper-Court.tour-project.zip');
      if (!response.ok) throw new Error('The sample project is unavailable.');
      const file = new File([await response.blob()], 'Juniper-Court.tour-project.zip', { type: 'application/zip' });
      if (await openBackup(file, message => { setDemoError(message); setError(message); })) setGuide(false);
    } catch (reason) {
      const message = errorMessage(reason);
      setDemoError(message);
      setError(message);
    } finally { setOpeningDemo(false); }
  }

  async function create(towers: Structure) {
    setBusy(true);
    setError('');
    try {
      if (projectLogo && projectLogo.size > 2 * 1024 * 1024) throw new Error('The logo must be 2 MiB or smaller.');
      const project = await api<Project>('/projects', json('POST', { name, towers }));
      if (projectLogo) {
        try {
          await api('/projects/' + project.id + '/logo', { method: 'PUT', body: projectLogo });
        } catch (error) {
          setError('Project created. Add the logo in Project settings. ' + errorMessage(error));
        }
      }
      setProjectLogo(undefined);
      setProjects(list => [project, ...list]);
      setCurrent(project.id);
      setName('');
      setCreating(false);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const visibleProjects = projects.filter(project => project.name.toLowerCase().includes(projectQuery.trim().toLowerCase()));
  return <div className="studio-shell">
    <header className="header studio-topbar">
      <StudioBrand />
      <div className="button-row studio-account-actions">
        <span className="studio-identity"><strong>{user.name}</strong><small>{user.role === 'admin' ? 'Administrator' : user.role === 'editor' ? 'Editor' : 'Sales'}</small></span>
        <ThemeSwitch />
        <button type="button" onClick={() => { setDemoError(''); setGuide(true); }}>Getting started</button>
        <button aria-pressed={account} onClick={() => {
          if (canLeave()) { setAccount(value => !value); setTeam(false); setCreating(false); }
        }}>Account</button>
        <button onClick={() => { if (canLeave()) void onSignOut().catch(reason => setError(errorMessage(reason))); }}>Sign out</button>
      </div>
    </header>
    <main className="layout studio-layout">
      <aside className="panel sidebar studio-sidebar">
        <div className="studio-sidebar-heading"><h2>Projects</h2><span aria-label={projects.length + ' projects'}>{projects.length}</span></div>
        {projects.length > 4 && <input type="search" aria-label="Search projects" placeholder="Search projects"
          value={projectQuery} onChange={event => setProjectQuery(event.target.value)} />}
        <nav aria-label="Projects" className="studio-project-list">{visibleProjects.map(project => {
          const active = current === project.id && !team && !account && !creating;
          return <button key={project.id} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}
            onClick={() => { if (project.id !== current && !canLeave()) return; setCurrent(project.id); setCreating(false); setTeam(false); setAccount(false); }}>{project.name}</button>;
        })}
          {projectQuery && !visibleProjects.length && <p>No matching projects.</p>}
        </nav>
        {user.role !== 'sales' && <form onSubmit={event => { event.preventDefault(); if (canLeave()) { setTeam(false); setAccount(false); setCreating(true); } }}>
          <label htmlFor="project-name">New project</label>
          <input id="project-name" value={name} disabled={creating} onChange={event => setName(event.target.value)} maxLength={100} required placeholder="e.g. Lakeside Residences" />
          <button className="primary" disabled={busy || !name.trim()}>Set up project</button>
        </form>}
        {user.role === 'admin' && <div className="studio-sidebar-tools">
          <button aria-pressed={team} onClick={() => {
            if (canLeave()) { setTeam(value => !value); setAccount(false); setCreating(false); }
          }}>Team access</button>
          <label className="file-button">
          {openingBackup ? 'Opening backup…' : 'Open project backup'}
          <input type="file" aria-label="Open project backup" accept=".zip,application/zip" disabled={busy || openingBackup}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void openBackup(file);
            }} />
          </label>
        </div>}
        {error && <p role="alert" className="error">{error}</p>}
      </aside>
      {account ? <section className="panel structure-form">
        <h1>Account</h1>
        <form className="inline-form" onSubmit={async event => {
          event.preventDefault();
          const input = Object.fromEntries(new FormData(event.currentTarget));
          setBusy(true); setError('');
          try {
            await api('/auth/password', json('PUT', input));
            await onSignOut();
          } catch (reason) { setError(errorMessage(reason)); }
          finally { setBusy(false); }
        }}>
          <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
          <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
          <button className="primary" disabled={busy}>Change password and sign out</button>
        </form>
      </section> : team ? <TeamSettings projects={projects} currentUser={user} /> : user.role === 'sales' && current ?
        <SalesDesk key={current} projectId={current} user={user} /> : creating ? <StructureForm busy={busy} onSave={create} onCancel={() => { setCreating(false); setProjectLogo(undefined); }}
        branding={<label>Project logo (optional)<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
          onChange={event => setProjectLogo(event.target.files?.[0])} /><small>PNG, JPEG, or WebP up to 2 MiB.</small></label>} /> : current ? <ProjectView key={current} id={current} role={user.role} canLeave={canLeave} onDraftChange={setDraftOpen} onClose={() => setCurrent('')} onRenamed={updated => setProjects(items => items.map(item => item.id === updated.id ? updated : item))} onDeleted={id => {
          setProjects(items => items.filter(item => item.id !== id));
          setCurrent(current => current === id ? '' : current);
        }} /> :
        <section className="panel studio-welcome">
          <div className="welcome-intro">
            <h1>{user.role === 'sales' ? 'Your sales workspace' : 'Build your property tour'}</h1>
            <p>{user.role === 'sales' ? 'Assigned projects will appear in the project list.' :
              'Showcase the location, amenities, and tower views, then guide buyers to available flats and your sales team.'}</p>
            <div className="button-row welcome-actions">
              {user.role === 'admin' && <button type="button" className="primary" disabled={openingDemo || openingBackup}
                onClick={() => void openDemo()}>{openingDemo ? 'Opening sample…' : 'Open sample project'}</button>}
              <button type="button" onClick={() => { setDemoError(''); setGuide(true); }}>Read the guide</button>
            </div>
          </div>
          {user.role !== 'sales' && <PlanIllustration />}
        </section>}
    </main>
    {guide && <GettingStarted role={user.role} onClose={() => setGuide(false)} onDemo={() => void openDemo()}
      demoBusy={openingDemo || openingBackup} error={demoError} />}
  </div>;
}

function FloorPlanSize({ floor, busy, save }: {
  floor: Section; busy: boolean; save(size: number): void;
}) {
  const [size, setSize] = useState(floor.floorPlanSize ?? 100);
  return <details className="panel reuse-floor-plan">
    <summary>Floor plan size · {floor.floorPlanSize ?? 100}%</summary>
    <form onSubmit={event => { event.preventDefault(); save(size); }}>
      <label>Visitor image size · {size}%
        <input type="range" min="50" max="100" value={size} disabled={busy}
          onChange={event => setSize(event.target.valueAsNumber)} />
      </label>
      <div className="floor-size-preview">
        <img src={'/api/media/' + floor.imageId} alt="Floor plan size preview" style={{ width: size + '%' }} />
      </div>
      <div className="button-row">
        <button className="primary" disabled={busy || size === (floor.floorPlanSize ?? 100)}>Save floor plan size</button>
        <button type="button" disabled={busy || size === 100} onClick={() => setSize(100)}>Fit to screen</button>
      </div>
    </form>
  </details>;
}

function ReuseTowerLayout({ source, towers, sections, busy, apply }: {
  source: Section; towers: Section[]; sections: Section[]; busy: boolean;
  apply(ids: string[], replaceExisting: boolean): Promise<boolean>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const sourceLayout = towerLayoutKey(sections, source.id);
  const candidates = towers.filter(tower => tower.id !== source.id);
  const eligible = candidates.filter(tower => sourceLayout && towerLayoutKey(sections, tower.id) === sourceLayout);
  const targets = eligible.filter(tower => selected.includes(tower.id));
  return <details className="panel reuse-floor-plan">
    <summary>Apply typical tower</summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!targets.length || busy) return;
      if (replaceExisting && !window.confirm('Replace images and 2D plans from ' + source.name +
        ' on the selected towers? Apartment outlines are updated on floors receiving a different plan.')) return;
      if (await apply(targets.map(tower => tower.id), replaceExisting)) setSelected([]);
    }}>
      <p>Copy floor plans and apartment layouts from {source.name}. Destination towers must have the same floor numbers and apartment slots.</p>
      {!eligible.length && <p>No other towers match this layout.</p>}
      <div className="reuse-floor-options">
        {eligible.map(tower => <label className="check" key={tower.id}>
          <input type="checkbox" checked={selected.includes(tower.id)} disabled={busy} onChange={event => {
            const checked = event.target.checked;
            setSelected(items => checked ? [...items, tower.id] : items.filter(id => id !== tower.id));
          }} />{tower.name}
        </label>)}
      </div>
      {eligible.length > 0 && <label className="check">
        <input type="checkbox" checked={replaceExisting} disabled={busy}
          onChange={event => setReplaceExisting(event.target.checked)} />Replace existing plans and apartment images
      </label>}
      <button className="primary" disabled={busy || !targets.length}>
        {targets.length ? 'Apply to ' + targets.length + (targets.length === 1 ? ' tower' : ' towers') : 'Apply tower layout'}
      </button>
    </form>
  </details>;
}

function ReuseFloorPlan({ source, floors, sections, busy, onApply }: {
  source: Section; floors: Section[]; sections: Section[]; busy: boolean;
  onApply(ids: string[], copyLayout: boolean, refreshImages: boolean, replaceExisting: boolean, replaceUnitPlans: boolean): Promise<boolean>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [copyLayout, setCopyLayout] = useState(true);
  const [refreshImages, setRefreshImages] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [replaceUnitPlans, setReplaceUnitPlans] = useState(true);
  const slots = new Map<string, number[]>();
  for (const item of sections) {
    if (item.kind !== 'Unit' || !item.parentId || item.number == null) continue;
    const numbers = slots.get(item.parentId) ?? [];
    numbers.push(item.number);
    slots.set(item.parentId, numbers);
  }
  const signature = (floor: Section) => (slots.get(floor.id) ?? []).toSorted((a, b) => a - b).join(',');
  const sourceSlots = signature(source);
  const eligible = floors.filter(floor => (!copyLayout || signature(floor) === sourceSlots) &&
    (replaceExisting || !floor.imageId || (copyLayout && floor.imageId === source.imageId)));
  const targets = eligible.filter(floor => selected.includes(floor.id));
  const sourceUnitPlans = new Map(sections.filter(item => item.kind === 'Unit' && item.parentId === source.id && item.unitPlanId)
    .map(item => [item.number, item.unitPlanId]));
  return <details className="panel reuse-floor-plan">
    <summary>Apply typical or refuge floor plan</summary>
    <form onSubmit={async event => {
      event.preventDefault();
      const replacing = targets.filter(floor => floor.imageId && floor.imageId !== source.imageId).length;
      if (replacing && !window.confirm('Replace the plan on ' + replacing + ' selected floor(s)? ' +
        (copyLayout ? 'Apartment outlines on those floors will be replaced with outlines from the source.' :
          'Existing outlines will stay in place and may need realignment.'))) return;
      const targetIds = targets.map(floor => floor.id);
      const replacingUnitPlans = copyLayout && replaceUnitPlans && sections.filter(unit => {
        const sourcePlan = sourceUnitPlans.get(unit.number);
        return unit.kind === 'Unit' && targetIds.includes(unit.parentId ?? '') && unit.unitPlanId && sourcePlan && sourcePlan !== unit.unitPlanId;
      }).length;
      if (replacingUnitPlans && !window.confirm('Replace ' + replacingUnitPlans + ' existing 2D unit plan image(s) on the selected floors?')) return;
      if (targets.length && await onApply(targetIds, copyLayout, copyLayout && refreshImages, replaceExisting, copyLayout && replaceUnitPlans)) setSelected([]);
    }}>
      <p>Use this floor as the source for a typical, refuge, or other repeated layout.</p>
      <label className="check"><input type="checkbox" checked={copyLayout} disabled={busy} onChange={event => {
        setCopyLayout(event.target.checked);
        setSelected([]);
      }} />Include apartment outlines, images, VR tours, image layouts, and Block Now forms</label>
      <p>{copyLayout
        ? 'Applies the floor plan and fills in missing apartment outlines, renders, 2D plans, image layouts, VR tours, and Block Now settings.'
        : 'Copies the plan image. Apartment slots can differ in plan-only mode.'}</p>
      <label className="check"><input type="checkbox" checked={replaceExisting} disabled={busy}
        onChange={event => setReplaceExisting(event.target.checked)} />Allow replacing existing floor plan images</label>
      {copyLayout && <label className="check"><input type="checkbox" checked={refreshImages} disabled={busy}
        onChange={event => setRefreshImages(event.target.checked)} />
        Update floor plan size and replace existing apartment renders
      </label>}
      {copyLayout && <label className="check"><input type="checkbox" checked={replaceUnitPlans} disabled={busy || !sourceUnitPlans.size}
        onChange={event => setReplaceUnitPlans(event.target.checked)} />
        Replace existing 2D unit plans and match source display settings{sourceUnitPlans.size ? ' (' + sourceUnitPlans.size + ' source plans)' : ' (no source plans)'}
      </label>}
      {!eligible.length && <p>No eligible floors. {copyLayout ? 'Choose floors with matching apartment slots. Enable replacement to include different plans.' : 'Enable replacement to include floors with existing images.'}</p>}
      <div className="reuse-floor-actions">
        <button type="button" disabled={busy || !eligible.length} onClick={() => setSelected(eligible.map(floor => floor.id))}>Select all</button>
        <button type="button" disabled={busy || !targets.length} onClick={() => setSelected([])}>Clear</button>
      </div>
      <div className="reuse-floor-options">
        {eligible.map(floor => <label key={floor.id} className="check">
          <input type="checkbox" checked={selected.includes(floor.id)} disabled={busy} onChange={event => {
            const checked = event.target.checked;
            setSelected(ids => checked ? [...ids, floor.id] : ids.filter(id => id !== floor.id));
          }} />{floor.name}{floor.imageId && floor.imageId !== source.imageId ? ' · Replaces plan' : ''}
        </label>)}
      </div>
      <button className="primary" disabled={busy || !targets.length}>{copyLayout ? 'Apply typical floor to' : 'Apply plan to'} {targets.length} {targets.length === 1 ? 'floor' : 'floors'}</button>
    </form>
  </details>;
}

function ReuseApartmentImage({ options, source, busy, apply }: {
  options: { apartment: Section; floor: Section }[]; source: Section; busy: boolean; apply(ids: string[], replaceExisting: boolean): Promise<boolean>;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '');
  const shown = options.filter(({ apartment, floor }) =>
    [apartment.name, apartment.apartmentType, floor.name].some(value => normalize(value).includes(normalize(query))));
  const targets = options.filter(({ apartment }) => selection.includes(apartment.id));
  return <details className="panel reuse-floor-plan">
    <summary>Reuse this apartment image</summary>
    <form onSubmit={async event => {
      event.preventDefault();
      const replacing = targets.filter(({ apartment }) => apartment.imageId && apartment.imageId !== source.imageId).length;
      if (replacing && !window.confirm('Replace the existing image on ' + replacing +
        (replacing === 1 ? ' selected apartment?' : ' selected apartments?'))) return;
      if (targets.length && await apply(targets.map(({ apartment }) => apartment.id), replacing > 0)) setSelection([]);
    }}>
      <p>Select apartments to use the image from Unit {source.name}.</p>
      <label>Find by apartment, floor, or type<input type="search" value={query} disabled={busy}
        onChange={event => setQuery(event.target.value)} /></label>
      {!shown.length && <p>{options.length ? 'No apartments match your search.' : 'This tower has no other apartments.'}</p>}
      {options.length > 0 && <div className="reuse-floor-actions">
        <button type="button" disabled={busy || !shown.length || shown.every(({ apartment }) => selection.includes(apartment.id))}
          onClick={() => setSelection(ids => [...new Set([...ids, ...shown.map(({ apartment }) => apartment.id)])])}>Select all shown</button>
        <button type="button" disabled={busy || !targets.length} onClick={() => setSelection([])}>Clear</button>
      </div>}
      <div className="reuse-floor-options">
        {shown.map(({ apartment, floor }) => <label key={apartment.id} className="check">
          <input type="checkbox" checked={selection.includes(apartment.id)} disabled={busy} onChange={event => {
            const checked = event.target.checked;
            setSelection(ids => checked ? [...ids, apartment.id] : ids.filter(id => id !== apartment.id));
          }} />{floor.name} · {apartment.name}{apartment.apartmentType ? ' · ' + apartment.apartmentType : ''}
          {apartment.imageId === source.imageId ? ' · Same image' : apartment.imageId ? ' · Replaces image' : ''}
        </label>)}
      </div>
      <button className="primary" disabled={busy || !targets.length}>Apply image{targets.length ? ' to ' + targets.length + (targets.length === 1 ? ' apartment' : ' apartments') : ''}</button>
    </form>
  </details>;
}

function defaultVisitorSequence(intro?: VisitorIntro): string[] {
  if (intro?.sequence) return intro.sequence;
  const locations = [intro?.cityId ? 'city' : '', intro?.areaId ? 'area' : ''].filter(Boolean);
  if (intro?.start === 'city') return [...locations, 'site'];
  if (intro?.start === 'area') return ['area', 'site', ...locations.filter(stage => stage !== 'area')];
  return ['site', ...locations];
}

function VisitorIntroSettings({ intro, sections, busy, save, edit, rename, upload, uploadVideo, setVideoEnd }: {
  intro: VisitorIntro; sections: Section[]; busy: boolean;
  save(input: { city: { sceneId: string | null; name: string | null }; area: { sceneId: string | null; name: string | null };
    start: VisitorIntro['start']; sequence: string[]; openings: { id: string; name: string }[] }): Promise<boolean>;
  edit(id: string): void;
  rename(id: string, name: string): Promise<boolean>;
  upload(id: string, file: File): void;
  uploadVideo(id: string, file: File): void;
  setVideoEnd(id: string, value: NonNullable<Section['videoEnd']>): Promise<void>;
}) {
  const city = sections.find(scene => scene.id === intro.cityId);
  const area = sections.find(scene => scene.id === intro.areaId);
  const [cityName, setCityName] = useState(city?.name ?? '');
  const [areaName, setAreaName] = useState(area?.name ?? '');
  const [openingName, setOpeningName] = useState('');
  const [openings, setOpenings] = useState<{ id: string; name: string }[]>([]);
  const [renaming, setRenaming] = useState<{ stage: string; name: string }>();
  const [sequence, setSequence] = useState(() => defaultVisitorSequence(intro));
  const custom = sections.filter(scene => scene.kind === 'Custom' && !scene.angleOf &&
    scene.id !== intro.cityId && scene.id !== intro.areaId).sort(sceneOrder);
  const names = new Map([['site', 'Project site overview'], ['city', cityName.trim()], ['area', areaName.trim()],
    ...[...custom, ...openings].map(scene => [scene.id, scene.name] as const)]);
  const stages = sequence.filter(stage => names.get(stage));
  const nameExists = Boolean(openingName.trim()) && [...names.values()].some(name =>
    sceneNameKey(name) === sceneNameKey(openingName)) ||
    Boolean(openingName.trim()) && [city, area].some(scene => scene && sceneNameKey(scene.name) === sceneNameKey(openingName));
  function changeMapName(stage: 'city' | 'area', value: string) {
    if (stage === 'city') setCityName(value);
    else setAreaName(value);
    if (value.trim()) setSequence(items => items.includes(stage) ? items : [...items, stage]);
  }
  function move(stage: string, step: number) {
    const next = [...stages];
    const index = next.indexOf(stage);
    [next[index], next[index + step]] = [next[index + step], next[index]];
    setSequence(next);
  }
  return <details className="panel reuse-floor-plan">
    <summary>Visitor starting view</summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (await save({
        city: { sceneId: intro.cityId, name: cityName.trim() || null },
        area: { sceneId: intro.areaId, name: areaName.trim() || null },
        start: stages[0] === 'city' || stages[0] === 'area' ? stages[0] : 'site',
        sequence: stages, openings: openings.filter(item => stages.includes(item.id)),
      })) setOpenings([]);
    }}>
      <div className="inline-form">
        <label>New opening view<input maxLength={100} placeholder="e.g. Welcome to the project" value={openingName}
          disabled={busy} onChange={event => setOpeningName(event.target.value)} /></label>
        <button type="button" disabled={busy || !openingName.trim() || nameExists || stages.length >= 30} onClick={() => {
          const opening = { id: crypto.randomUUID(), name: openingName.trim() };
          setOpenings(items => [...items, opening]);
          setSequence(items => [opening.id, ...items]);
          setOpeningName('');
        }}>Add draft view</button>
      </div>
      {nameExists && <small>That view name already exists. Choose it under Add an existing scene if it is outside the sequence.</small>}
      <p>Save the visitor sequence to create draft views. Then upload an image or video.</p>
      <div className="structure-grid">
        <label>City name<input maxLength={100} placeholder="e.g. Pune" value={cityName}
          onChange={event => changeMapName('city', event.target.value)} /></label>
        <label>Area or road name<input maxLength={100} placeholder="e.g. Baner Road" value={areaName}
          onChange={event => changeMapName('area', event.target.value)} /></label>
      </div>
      {custom.some(scene => !stages.includes(scene.id)) && <details className="extra-scene">
        <summary>Add an existing scene</summary>
        <label>Existing scene<select value="" disabled={busy || stages.length >= 30} onChange={event => {
          const id = event.target.value;
          if (id) setSequence(items => [id, ...items]);
        }}>
          <option value="">Choose an existing scene</option>
          {custom.filter(scene => !stages.includes(scene.id)).map(scene =>
            <option key={scene.id} value={scene.id}>{scene.name}</option>)}
        </select></label>
      </details>}
      <ol className="visitor-sequence-list">{stages.map((stage, index) => {
        const scene = stage === 'city' ? city : stage === 'area' ? area :
          stage === 'site' ? sections.find(item => item.kind === 'Overview') : custom.find(item => item.id === stage);
        async function saveName() {
          const name = renaming?.name.trim();
          if (!scene || !name || busy) return;
          if (await rename(scene.id, name)) {
            if (stage === 'city' || stage === 'area') changeMapName(stage, name);
            setRenaming(undefined);
          }
        }
        return <li key={stage}>
          <div className="visitor-sequence-row">
            <div className="visitor-sequence-name"><strong>{names.get(stage)}</strong>
              <small>{index === 0 ? 'First in sequence · ' : ''}{scene?.videoId ? 'Video uploaded' : scene?.imageId ? 'Image uploaded' : scene ? 'Image or video needed' : 'Save to create this view'}</small>
            </div>
            <div className="button-row">
              <button type="button" disabled={busy || !index} aria-label={'Move ' + names.get(stage) + ' earlier'}
                onClick={() => move(stage, -1)}>↑</button>
              <button type="button" disabled={busy || index === stages.length - 1} aria-label={'Move ' + names.get(stage) + ' later'}
                onClick={() => move(stage, 1)}>↓</button>
              {scene && <>
                {scene.kind === 'Custom' && renaming?.stage !== stage && <button type="button" disabled={busy}
                  onClick={() => setRenaming({ stage, name: names.get(stage) ?? scene.name })}>Rename</button>}
                <label className="file-button">{scene.imageId ? 'Replace image' : 'Upload image'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) upload(scene.id, file);
                  }} />
                </label>
                <label className="file-button">{scene.videoId ? 'Replace video' : 'Upload video'}
                  <input type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={busy} onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) uploadVideo(scene.id, file);
                  }} />
                </label>
                <button type="button" disabled={busy} onClick={() => edit(scene.id)}>{stage === 'city' || stage === 'area' ? 'Edit map' : 'Edit view'}</button>
              </>}
              {stage !== 'site' && stage !== 'city' && stage !== 'area' &&
                <button type="button" disabled={busy} onClick={() => setSequence(items => items.filter(item => item !== stage))}>Remove</button>}
            </div>
          </div>
          {(scene?.imageId || scene?.videoId) && <div className="media-file-list">
            <MediaFilename id={scene.imageId} fallback="Image uploaded" />
            <MediaFilename id={scene.videoId} fallback="Video uploaded" />
          </div>}
          {scene?.videoId && <label className="visitor-stage-video-end">When this video ends
            <select value={scene.videoEnd ?? 'loop'} disabled={busy}
              onChange={event => void setVideoEnd(scene.id, event.target.value as NonNullable<Section['videoEnd']>)}>
              <option value="loop">Loop</option>
              <option value="stop">Stay on this view</option>
              <option value="next">Open next view</option>
            </select>
          </label>}
          {renaming?.stage === stage && <div className="inline-form visitor-stage-rename">
            <label>View name<input value={renaming.name} maxLength={100} autoFocus disabled={busy}
              onChange={event => setRenaming({ stage, name: event.currentTarget.value })}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); void saveName(); }
                if (event.key === 'Escape') setRenaming(undefined);
              }} /></label>
            <button type="button" disabled={busy || !renaming.name.trim()} onClick={() => void saveName()}>Save name</button>
            <button type="button" disabled={busy} onClick={() => setRenaming(undefined)}>Cancel</button>
          </div>}
        </li>;
      })}</ol>
      <button className="primary" disabled={busy}>Save visitor sequence</button>
    </form>
  </details>;
}

function ProjectView({ id, canLeave, onDraftChange, onClose, onRenamed, onDeleted, role, publicView = false, salesReferral }: {
  id: string;
  canLeave(): boolean;
  onDraftChange(open: boolean): void;
  onClose(): void;
  onDeleted(id: string): void;
  onRenamed(project: Project): void;
  role?: StudioUser['role'];
  publicView?: boolean;
  salesReferral?: string;
}) {
  const [project, setProject] = useState<ProjectDetail>();
  const [projectSettings, setProjectSettings] = useState<'project' | 'tour' | false>(false);
  const [placeMapHighlight, setPlaceMapHighlight] = useState<string>();
  const [pendingLogoName, setPendingLogoName] = useState('');
  const [uploadedLogo, setUploadedLogo] = useState<{ id: string; name: string }>();
  const [addingTower, setAddingTower] = useState(false);
  const [towerNotice, setTowerNotice] = useState('');
  const [addingFloor, setAddingFloor] = useState(false);
  const [newFloorTower, setNewFloorTower] = useState('');
  const [settingUp, setSettingUp] = useState(false);
  const [inventory, setInventory] = useState(false);
  const [blockForms, setBlockForms] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [preview, setPreview] = useState(publicView);
  const [projectTourChoice, setProjectTourChoice] = useState<{ url: string; revision: number }>();
  const [sceneTourChoice, setSceneTourChoice] = useState<{ id: string; url: string; revision: number }>();
  const [visitorFilters, setVisitorFilters] = useState(emptyFilters);
  const [visitorChrome, setVisitorChrome] = useState(true);
  const [breadcrumbsCollapsed, setBreadcrumbsCollapsed] = useState(false);
  const [visitorMarkings, setVisitorMarkings] = useState<'auto' | 'all' | 'hidden'>('all');
  const [visitorExpanded, setVisitorExpanded] = useState(false);
  const sceneRequests = useRef(new Map<string, Promise<PreparedScene>>());
  const navigation = useRef(0);
  const angleIntent = useRef<string | undefined>(undefined);
  const [preparedScene, setPreparedScene] = useState<PreparedScene>();
  const [visitorFrame, setVisitorFrame] = useState<{ imageId: string; ratio: number }>();
  useEffect(() => {
    if (!visitorExpanded) return;
    function exitExpanded(event: KeyboardEvent) {
      if (event.key === 'Escape') setVisitorExpanded(false);
    }
    window.addEventListener('keydown', exitExpanded);
    return () => window.removeEventListener('keydown', exitExpanded);
  }, [visitorExpanded]);

  const [viewer, setViewer] = useState<ProjectDetail>();
  const [newSection, setNewSection] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = '/projects/' + id;

  useEffect(() => {
    const controller = new AbortController();
    api<ProjectDetail>((publicView ? '/viewer' : '') + path, { signal: controller.signal }).then(project => {
      if (publicView) setViewer(project);
      setProject(project);
      setSectionId(project.sections[0]?.id ?? '');
    }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    return () => controller.abort();
  }, [path, publicView]);

  useEffect(() => {
    if (!publicView) return;
    const controller = new AbortController();
    let checking = false;
    async function refreshAvailability() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch('/api/viewer' + path + '/inventory', { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          setViewer(undefined);
          setError('This tour is no longer available.');
          return;
        }
        if (!response.ok) return;
        const units: Pick<Section, 'id' | 'inventoryStatus'>[] = await response.json();
        if (controller.signal.aborted) return;
        const statuses = new Map(units.map(unit => [unit.id, unit.inventoryStatus]));
        setViewer(current => {
          if (!current) return current;
          const sections = current.sections.map(section => {
            const inventoryStatus = statuses.get(section.id);
            return inventoryStatus && inventoryStatus !== section.inventoryStatus ? { ...section, inventoryStatus } : section;
          });
          return sections.some((section, index) => section !== current.sections[index]) ? { ...current, sections } : current;
        });
      } catch {
        // Keep the last status during a connection interruption. The API still checks availability.
      } finally { checking = false; }
    }
    const interval = window.setInterval(() => void refreshAvailability(), 15_000);
    window.addEventListener('focus', refreshAvailability);
    document.addEventListener('visibilitychange', refreshAvailability);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshAvailability);
      document.removeEventListener('visibilitychange', refreshAvailability);
    };
  }, [path, publicView]);

  async function deleteProject() {
    if (!project || busy || pending !== null) return;
    if (!window.confirm('Permanently delete "' + project.name + '"? Its scenes, outlines, inventory, and uploaded images will be removed. This cannot be undone.')) return;
    setBusy(true);
    setError('');
    try {
      await api<void>(path, { method: 'DELETE' });
      onDeleted(id);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function addSection(event: FormEvent) {
    event.preventDefault();
    if (!canLeave()) return;
    setBusy(true);
    setError('');
    try {
      const section = await api<Section>(path + '/sections', json('POST', { name: newSection }));
      setProject(project => project && { ...project, sections: [...project.sections, section] });
      setSectionId(section.id);
      setNewSection('');

    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function addAngles(files: File[], base: Section) {
    if (!files.length || !canLeave()) return;
    setError('');
    setUploadMessage('');
    if (files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)) {
      setError('Choose PNG, JPEG, or WebP angle renders up to 20 MiB each.');
      return;
    }
    setBusy(true);
    let uploaded = 0;
    try {
      for (const file of files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
        const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || 'Alternate angle';
        const angle = await api<Section>(path + '/sections', json('POST', { name, angleOf: base.id }));
        setProject(current => current && { ...current, sections: [...current.sections, angle] });
        setSectionId(angle.id);
        const { imageId } = await api<{ imageId: string }>(path + '/sections/' + angle.id + '/image', { method: 'PUT', body: file });
        setProject(current => current && { ...current, sections: current.sections.map(item =>
          item.id === angle.id ? { ...item, imageId } : item) });
        uploaded += 1;
      }
      setUploadMessage(uploaded + (uploaded === 1 ? ' angle uploaded.' : ' angles uploaded in filename order.'));
    } catch (error) {
      setError(uploaded + ' angle(s) uploaded. ' + errorMessage(error) + ' Select the empty angle to retry its image.');
    } finally { setBusy(false); }
  }

  async function setup(towers: Structure) {
    setBusy(true);
    setError('');
    try {
      const { sections } = await api<{ sections: Section[] }>(path + '/structure', json('POST', { towers }));
      setProject(project => project && { ...project, sections });
      setSettingUp(false);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function addTower([tower]: Structure) {
    setBusy(true);
    setError('');
    setTowerNotice('');
    try {
      const { sections } = await api<{ sections: Section[] }>(path + '/towers', json('POST', tower));
      setProject(current => current && { ...current, sections });
      setAddingTower(false);
      setTowerNotice(tower.name + ' added.');
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function removeTower(tower: Section) {
    if (busy || pending !== null) return;
    if (!window.confirm('Remove "' + tower.name + '"? This permanently deletes its floors, apartments, render angles, images, and linked outlines.')) return;
    setBusy(true);
    setError('');
    setTowerNotice('');
    try {
      const { removed } = await api<{ removed: string[] }>(path + '/towers/' + tower.id, { method: 'DELETE' });
      const deleted = new Set(removed);
      setProject(current => current && { ...current, sections: current.sections.filter(scene => !deleted.has(scene.id)) });
      setSectionId(current => deleted.has(current) ? (overview?.id ?? '') : current);
      setTowerNotice(tower.name + ' removed.');
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  function syncInventory(records: Section[]) {
    const statuses = new Map(records.map(item => [item.id, item.inventoryStatus]));
    setProject(project => project && { ...project, sections: project.sections.map(item => {
      const inventoryStatus = statuses.get(item.id);
      return inventoryStatus ? { ...item, inventoryStatus } : item;
    }) });
  }

  async function changeStatuses(ids: string[], status: Status) {
    setPending('inventory');
    setError('');
    try {
      syncInventory(await api<Section[]>(path + '/inventory', json('PUT', { apartments: ids, status })));
      return true;
    } catch (error) { setError(errorMessage(error)); return false; }
    finally { setPending(null); }
  }

  async function assignApartmentDetails(ids: string[], details: ApartmentDetailsUpdate) {
    setPending('inventory');
    setError('');
    try {
      const records = await api<Section[]>(path + '/inventory', json('PUT', { apartments: ids, ...details }));
      const byId = new Map(records.map(record => [record.id, record]));
      setProject(project => project && { ...project, sections: project.sections.map(item => {
        const saved = byId.get(item.id);
        return saved ? { ...item, apartmentType: saved.apartmentType, apartmentSizeSqFt: saved.apartmentSizeSqFt, apartmentPrice: saved.apartmentPrice } : item;
      }) });
      return true;
    } catch (error) { setError(errorMessage(error)); return false; }
    finally { setPending(null); }
  }

  async function saveTowerDetails(tower: Section, details: TowerDetails) {
    setBusy(true);
    setError('');
    try {
      const saved = await api<Section>(path + '/sections/' + tower.id + '/tower-details', json('PUT', details));
      setProject(project => project && { ...project, sections: project.sections.map(item =>
        item.id === saved.id ? { ...item, towerDetails: saved.towerDetails } : item) });
      setUploadMessage('Tower details saved.');
      return true;
    } catch (error) { setError(errorMessage(error)); return false; }
    finally { setBusy(false); }
  }

  async function addFloor(tower: Section, floor: NewFloor) {
    setBusy(true);
    setError('');
    try {
      const created = await api<Section[]>(path + '/sections/' + tower.id + '/floors', json('POST', floor));
      setProject(project => project && { ...project, sections: [...project.sections, ...created] });
      setUploadMessage('Floor added. Select it under Floor plan to upload its image.');
      return created.find(item => item.kind === 'Floor');
    } catch (error) { setError(errorMessage(error)); return undefined; }
    finally { setBusy(false); }
  }

  const sections = (preview ? viewer : project)?.sections ?? [];
  const byId = new Map(sections.map(item => [item.id, item]));
  const towers = sections.filter(item => item.kind === 'Tower').sort(sceneOrder);
  const structured = towers.length > 0;
  const overview = sections.find(item => item.kind === 'Overview') ?? sections[0];
  const siteStart = overview && !overview.imageId && !overview.videoId && towers.length === 1 ? towers[0] : overview;
  const appearance = { ...defaultProjectAppearance, ...(preview ? viewer : project)?.appearance };
  const palette = { ...defaultInventoryPalette, ...(preview ? viewer : project)?.inventoryPalette };
  const intro = (preview ? viewer : project)?.visitorIntro;
  const gallery = (preview ? viewer : project)?.visitorGallery ?? emptyGallery;
  const cityMap = intro?.cityId ? byId.get(intro.cityId) : undefined;
  const areaMap = intro?.areaId ? byId.get(intro.areaId) : undefined;
  const entryStages = [...new Map(defaultVisitorSequence(intro).flatMap(stage => {
    const scene = stage === 'site' ? siteStart : stage === 'city' ? cityMap : stage === 'area' ? areaMap : byId.get(stage);
    return scene && (stage === 'site' || scene.imageId || scene.videoId) ? [[scene.id, scene] as const] : [];
  })).values()];
  const previewStart = entryStages[0] ?? siteStart;
  const section = byId.get(preview ? (trail.at(-1) ?? previewStart?.id ?? '') : sectionId);
  const base = byId.get(section?.angleOf ?? '') ?? section;
  const apartmentPlanId = preview && base?.kind === 'Unit' && base.unitPlanId &&
    (base.blockForm?.imageLayout !== 'render' || !section?.imageId) ? base.unitPlanId : undefined;
  const showApartmentRender = Boolean(apartmentPlanId && section?.imageId && base?.blockForm?.imageLayout !== 'plan');
  const compass = preview && visitorChrome && (section?.imageId || apartmentPlanId) &&
    section?.northAngle != null ? <SceneCompass angle={section.northAngle} size={appearance.compassSize} /> : null;
  const compassAtTop = compass && appearance.compassPlacement.startsWith('top-');
  const unitImagePresentation = preview && base?.kind === 'Unit'
    ? apartmentImagePresentation(base.blockForm?.imageStyle, base.blockForm?.renderShare) : undefined;
  const mapStage = base?.id === cityMap?.id && cityMap ? 'city' :
    base?.id === areaMap?.id && areaMap ? 'area' :
    base?.kind === 'Custom' && defaultVisitorSequence(intro).includes(base.id) ? 'custom' : undefined;
  const entryIndex = entryStages.findIndex(scene => scene.id === base?.id);
  const showTowerPicker = !mapStage && base?.kind !== 'Overview';
  async function saveMapLibraryItem(item: MapLibraryItem) {
    const { mapLibrary } = await api<Pick<ProjectDetail, 'mapLibrary'>>(path + '/map-library', json('PUT', item));
    setProject(current => current && { ...current, mapLibrary });
  }
  const nextEntry = entryIndex >= 0 ? entryStages[entryIndex + 1] : undefined;
  const sceneTourUrl = section?.tourUrl || base?.tourUrl;
  const parent = base?.parentId ? byId.get(base.parentId) : undefined;
  const currentTower = base?.kind === 'Tower' ? base : parent?.kind === 'Tower' ? parent :
    parent?.parentId ? byId.get(parent.parentId) : undefined;
  const floorTower = towers.find(item => item.id === newFloorTower) ?? currentTower ?? towers[0];
  const angles = base ? [base, ...sections.filter(item => item.angleOf === base.id)] : [];
  const playableAngles = angles.filter(item => item.imageId || item.id === section?.id);
  const angleIndex = playableAngles.findIndex(item => item.id === section?.id);
  const editorTitle = base && section && (base.id === section.id ? sceneName(base) : sceneName(base) + ' / ' + section.name);
  function selectScene(id: string) {
    if (id !== sectionId && canLeave()) {
      setUploadMessage('');
      setAddingFloor(false);
      setNewFloorTower('');
      setSectionId(id);
    }
  }

  function prepareScene(target: Section, sceneIndex: Map<string, Section>) {
    const cached = sceneRequests.current.get(target.id);
    if (cached) return cached;
    const record = sceneIndex.get(target.angleOf ?? '') ?? target;
    const planId = record.kind === 'Unit' && record.unitPlanId &&
      (record.blockForm?.imageLayout !== 'render' || !target.imageId) ? record.unitPlanId : null;
    const renderId = planId && (!target.imageId || record.blockForm?.imageLayout === 'plan')
      ? null : target.videoId ?? target.imageId;
    async function decodeImage(imageId: string) {
      const image = new Image();
      image.src = '/api/media/' + imageId;
      let timeout: number | undefined;
      try {
        await Promise.race([
          image.decode(),
          new Promise<never>((_, reject) => {
            timeout = window.setTimeout(() => {
              image.removeAttribute('src');
              reject(new Error('The next scene image took too long to load. Try opening the view again.'));
            }, 20_000);
          }),
        ]);
        return image;
      } finally { window.clearTimeout(timeout); }
    }
    function prepareVideo(videoId: string) {
      return new Promise<{ imageId: string; width: number; height: number; poster: string }>((resolve, reject) => {
        const video = document.createElement('video');
        function release() {
          window.clearTimeout(timeout);
          video.onloadeddata = video.onerror = null;
          video.removeAttribute('src');
          video.load();
        }
        function fail() { release(); reject(new Error('The next scene video could not be loaded.')); }
        const timeout = window.setTimeout(fail, 20000);
        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.onerror = fail;
        video.onloadeddata = () => {
          try {
            const { videoWidth: width, videoHeight: height } = video;
            const frame = document.createElement('canvas');
            frame.width = Math.min(width, 1280);
            frame.height = Math.max(1, Math.round(height * frame.width / width));
            const context = frame.getContext('2d');
            if (!context || !width || !height) { fail(); return; }
            context.drawImage(video, 0, 0, frame.width, frame.height);
            const poster = frame.toDataURL('image/jpeg', .85);
            release();
            resolve({ imageId: videoId, width, height, poster });
          } catch { fail(); }
        };
        video.src = '/api/media/' + videoId;
      });
    }
    async function prepareImage(imageId: string) {
      const image = await decodeImage(imageId);
      return { imageId, width: image.naturalWidth, height: image.naturalHeight, image };
    }
    const render = !renderId ? undefined : renderId === target.videoId
      ? prepareVideo(renderId).catch(error => {
        if (!target.imageId) throw error;
        return prepareImage(target.imageId);
      }) : prepareImage(renderId);
    const pending = Promise.all([
      render,
      planId ? decodeImage(planId) : undefined,
      api<{ hotspots: Hotspot[] }>('/viewer' + path + '/scenes/' + target.id),
    ]).then(([media, plan, { hotspots }]) => ({ id: target.id, media, plan, hotspots }));
    sceneRequests.current.set(target.id, pending);
    void pending.catch(() => {
      if (sceneRequests.current.get(target.id) === pending) sceneRequests.current.delete(target.id);
    });
    return pending;
  }

  function showPreparedScene(frame: PreparedScene) {
    setPreparedScene(frame);
    const { media } = frame;
    setVisitorFrame(media ? { imageId: media.imageId, ratio: media.width / media.height } : undefined);
  }

  async function navigateTrail(next: React.SetStateAction<string[]>, rotating = false) {
    if (!rotating) angleIntent.current = undefined;
    const request = ++navigation.current;
    const branch = typeof next === 'function' ? next(trail) : next;
    const target = byId.get(branch.at(-1) ?? previewStart?.id ?? '');
    if (!target || target.id === section?.id) return;
    setError('');
    try {
      const frame = await prepareScene(target, byId);
      if (navigation.current !== request) return;
      angleIntent.current = undefined;
      showPreparedScene(frame);
      setTrail(branch);
    } catch (error) {
      if (navigation.current !== request) return;
      angleIntent.current = undefined;
      setError(errorMessage(error));
    }
  }

  useEffect(() => {
    if (!preview || !section) return;
    const count = playableAngles.length;
    const nearby = [
      ...(count > 1 && angleIndex >= 0 ? [playableAngles[(angleIndex + 1) % count], playableAngles[(angleIndex + count - 1) % count]] : []),
      ...(entryIndex >= 0 ? [entryStages[entryIndex + 1], entryStages[entryIndex - 1]] : []),
      byId.get(trail.at(-2) ?? ''),
    ].filter((scene): scene is Section => Boolean(scene && scene.id !== section.id));
    const keep = new Set([section.id, ...nearby.map(scene => scene.id)]);
    for (const key of sceneRequests.current.keys()) if (!keep.has(key)) sceneRequests.current.delete(key);
    for (const scene of nearby) void prepareScene(scene, byId).catch(() => {});
  }, [preview, section?.id]);

  function stepAngle(step: number) {
    if (playableAngles.length < 2 || angleIndex < 0) return;
    const index = angleIntent.current ? playableAngles.findIndex(angle => angle.id === angleIntent.current) : angleIndex;
    const next = playableAngles[((index < 0 ? angleIndex : index) + step + playableAngles.length) % playableAngles.length];
    if (!next.imageId) return;
    angleIntent.current = next.id === section?.id ? undefined : next.id;
    void navigateTrail(items => {
      const parent = items.slice(0, -1);
      return !parent.length && next.id === previewStart?.id ? [] : [...parent, next.id];
    }, true);
  }
  const breadcrumbs: { id: string; label: string }[] = [];
  if (preview && section && base) {
    if (entryIndex >= 0) {
      for (const scene of entryStages.slice(0, entryIndex + 1)) {
        breadcrumbs.push({ id: scene.id === base.id ? section.id : scene.id, label: sceneName(scene) });
      }
    } else {
      for (let scene: Section | undefined = base; scene; scene = scene.parentId ? byId.get(scene.parentId) : undefined) {
        if (scene.kind === 'Overview' && scene.id !== siteStart?.id && scene.id !== base.id) break;
        const shownId = scene.id === base.id ? section.id :
          trail.findLast(id => (byId.get(id)?.angleOf ?? id) === scene?.id) ?? scene.id;
        breadcrumbs.unshift({ id: shownId, label: sceneName(scene) });
      }
      const siteIndex = entryStages.findIndex(scene => scene.id === siteStart?.id);
      breadcrumbs.unshift(...entryStages.slice(0, Math.max(0, siteIndex))
        .map(scene => ({ id: scene.id, label: sceneName(scene) })));
      if (siteStart && base.kind === 'Custom') breadcrumbs.splice(Math.max(0, siteIndex), 0,
        { id: siteStart.id, label: sceneName(siteStart) });
    }
  }
  const returnScene = entryIndex >= 0 ? entryStages[entryIndex - 1] :
    base?.kind === 'Tower' ? overview :
    base?.kind === 'Floor' || base?.kind === 'Unit' ? parent : undefined;
  const returnLabel = returnScene?.kind === 'Floor' ? 'Return to floor plan' :
    returnScene?.kind === 'Tower' ? 'Return to tower' :
    returnScene?.kind === 'Overview' ? 'Return to site overview' :
    'Return to ' + (returnScene?.name ?? 'previous view');

  function goToVisitorScene(target: string) {
    const branch: string[] = [];
    let scene = byId.get(target);
    while (scene && scene.id !== previewStart?.id && (scene.kind !== 'Overview' || !branch.length)) {
      branch.unshift(scene.id);
      scene = scene.parentId ? byId.get(scene.parentId) : undefined;
    }
    navigateTrail(branch);
  }

  function returnToParent() {
    if (!returnScene) return;
    const previous = trail.slice(0, -1).findLastIndex(id => {
      const scene = byId.get(id);
      return id === returnScene.id || scene?.angleOf === returnScene.id;
    });
    if (previous >= 0) navigateTrail(trail.slice(0, previous + 1));
    else goToVisitorScene(returnScene.id);
  }


  async function saveTour(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get('tourUrl') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const { tourUrl } = await api<{ tourUrl: string | null }>(path + '/tour', json('PUT', { tourUrl: url || null }));
      setProject(value => value && { ...value, tourUrl });
      setProjectTourChoice(undefined);
      setTowerNotice('Amenities tour link saved.');
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  function openVisitorScene(id: string) {
    if (id === section?.id) return;
    navigateTrail(id === previewStart?.id ? [] : [id]);
  }

  useEffect(() => {
    if (!preview) return;
    function keyboardNavigation(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (document.querySelector('dialog[open]') || event.target instanceof Element &&
        event.target.closest('input, select, textarea, video, [contenteditable], [role="combobox"], [role="listbox"]')) return;
      const forward = event.key === 'ArrowRight';
      const action = playableAngles.length > 1 ? () => stepAngle(forward ? 1 : -1) :
        forward && nextEntry ? () => openVisitorScene(nextEntry.id) :
        !forward && returnScene && returnScene.id !== base?.id ? returnToParent : undefined;
      if (!action) return;
      event.preventDefault();
      if (!event.repeat) action();
    }
    window.addEventListener('keydown', keyboardNavigation);
    return () => window.removeEventListener('keydown', keyboardNavigation);
  });

  async function changeVideoEnd(scene: string, videoEnd: NonNullable<Section['videoEnd']>) {
    setBusy(true);
    setError('');
    try {
      const saved = await api<Pick<Section, 'videoEnd'>>(path + '/sections/' + scene + '/video-playback', json('PUT', { videoEnd }));
      setProject(current => current && { ...current, sections: current.sections.map(item =>
        item.id === scene ? { ...item, videoEnd: saved.videoEnd } : item) });
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function changeSceneVideo(scene: string, file?: File) {
    setBusy(true);
    setError('');
    try {
      if (file && file.size > 100 * 1024 * 1024) throw new Error('Videos must be 100 MiB or smaller.');
      const { videoId } = await api<{ videoId: string | null }>(path + '/sections/' + scene + '/video', {
        method: 'PUT', ...(file ? {
          body: file, headers: { 'Content-Type': file.type || (/\.webm$/i.test(file.name) ? 'video/webm' : 'video/mp4') },
        } : {}),
      });
      setProject(current => current && { ...current, sections: current.sections.map(item =>
        item.id === scene ? { ...item, videoId } : item) });
      const message = videoId ? 'Video saved: ' + (file?.name ?? 'scene video') : 'View video removed.';
      setTowerNotice(message);
      setUploadMessage(message);
      return true;
    } catch (error) { setError(errorMessage(error)); return false; }
    finally { setBusy(false); }
  }

  async function togglePreview(currentScene = false) {
    if (!canLeave() || !section || busy) return;
    if (preview) {
      navigation.current++;
      angleIntent.current = undefined;
      sceneRequests.current.clear();
      setPreparedScene(undefined);
      setVisitorExpanded(false);
      setSectionId(section.id);
      setPreview(false);
      setViewer(undefined);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const manifest = await api<ProjectDetail>('/viewer' + path);
      const manifestScenes = new Map(manifest.sections.map(scene => [scene.id, scene]));
      const manifestOverview = manifest.sections.find(scene => scene.kind === 'Overview') ?? manifest.sections[0];
      const manifestTowers = manifest.sections.filter(scene => scene.kind === 'Tower');
      const manifestSite = manifestOverview && !manifestOverview.imageId && !manifestOverview.videoId && manifestTowers.length === 1
        ? manifestTowers[0] : manifestOverview;
      const manifestStart = defaultVisitorSequence(manifest.visitorIntro).map(stage => stage === 'site' ? manifestSite :
        manifestScenes.get((stage === 'city' ? manifest.visitorIntro.cityId : stage === 'area' ? manifest.visitorIntro.areaId : stage) ?? ''))
        .find(scene => scene && (scene.id === manifestSite?.id || scene.imageId || scene.videoId)) ?? manifestSite;
      const first = currentScene ? manifestScenes.get(section.id) : manifestStart;
      if (first) showPreparedScene(await prepareScene(first, manifestScenes));
      const showCurrent = currentScene && section.id !== manifestStart?.id;
      setVisitorFilters(emptyFilters);
      setVisitorMarkings('all');
      setVisitorChrome(true);
      setBreadcrumbsCollapsed(false);
      setViewer(manifest);
      setTrail(showCurrent ? [section.id] : []);
      setInventory(false);
      setBlockForms(false);
      setPreview(true);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className={'project' + (preview ? ' visitor-shell' : '') +
    (preview && (base?.kind === 'Unit' || base?.kind === 'Floor') ? ' visitor-plan-view' : '') +
    (apartmentPlanId ? ' visitor-unit-images' : '') +
    (preview && mapStage ? ' visitor-map-view' : '') + (preview && !visitorChrome ? ' visitor-clean' : '') +
    (preview && visitorExpanded ? ' visitor-expanded' : '')}
    data-panel-style={preview ? appearance.style : undefined}
    data-view-image={preview && !apartmentPlanId && visitorFrame && (visitorFrame.imageId === section?.imageId || visitorFrame.imageId === section?.videoId) ? true : undefined}
    data-image-placement={unitImagePresentation?.['data-image-placement']}
    data-image-alignment={unitImagePresentation?.['data-image-alignment']}
    data-image-tour-alignment={preview && base?.kind === 'Unit' ? base.blockForm?.imageTourButtonAlignment : undefined}
    style={preview ? {
      ...appearanceColors(appearance),
      ...unitImagePresentation?.style,
      ...(visitorFrame && (visitorFrame.imageId === section?.imageId || visitorFrame.imageId === section?.videoId) ? { '--visitor-frame-ratio': visitorFrame.ratio } : {}),
    } as React.CSSProperties : undefined}>
    {error && <p role="alert" className="error">{error}</p>}
    {!project || !section ? <div className="project-title"><p>{error ? 'Project unavailable.' : 'Loading project…'}</p><button onClick={onClose}>Close project</button></div> : <>
      {!preview && <header className="panel studio-project-header">
        <div className="studio-project-heading">
          <div className="studio-project-name">
            <h1>{project.name}</h1>
            <span className="studio-publication" data-published={Boolean(project.published)}>{project.published ? 'Published' : 'Draft'}</span>
          </div>
          <div className="button-row studio-project-commands">
            {!settingUp && <button className="primary" disabled={busy} onClick={() => void togglePreview()}>Preview project</button>}
            <details className="studio-project-menu">
              <summary>Project actions</summary>
              <div className="studio-project-menu-items">
                {!settingUp && !projectSettings && !inventory && !blockForms && section.id !== previewStart?.id &&
                  <button disabled={busy} onClick={() => void togglePreview(true)}>Preview this scene</button>}
                {role === 'admin' && <a className="file-button project-backup-link" href={'/api' + path + '/backup'} download>Save project backup</a>}
                <button disabled={busy || pending !== null} onClick={() => { if (canLeave()) onClose(); }}>Close project</button>
                {role === 'admin' && !settingUp && <button className="danger" disabled={busy || pending !== null}
                  onClick={() => void deleteProject()}>Delete project</button>}
              </div>
            </details>
          </div>
        </div>
        {!settingUp && <nav className="studio-project-nav" aria-label="Project workspace">
          {([
            ['editor', 'Scene editor'],
            ['tour', 'Tour setup'],
            ...(structured ? [['inventory', 'Apartment inventory']] : []),
            ['block', 'Block Now forms'],
            ['settings', 'Project settings'],
          ]).map(([view, label]) => {
            const active = view === (projectSettings === 'tour' ? 'tour' : projectSettings ? 'settings' : inventory ? 'inventory' : blockForms ? 'block' : 'editor');
            return <button key={view} aria-current={active ? 'page' : undefined} disabled={busy || pending !== null}
              onClick={() => {
                if (active || !canLeave()) return;
                setInventory(view === 'inventory');
                setBlockForms(view === 'block');
                setProjectSettings(view === 'tour' ? 'tour' : view === 'settings' ? 'project' : false);
                setAddingTower(false);
                setError('');
              }}>{label}</button>;
          })}
          {!structured && !projectSettings && !blockForms &&
            <button onClick={() => { if (canLeave()) setSettingUp(true); }}>Set up towers, floors and apartments</button>}
        </nav>}
      </header>}
      {!preview && projectSettings ? addingTower ?
        <StructureForm singleTower existing={project.sections.filter(item => item.kind === 'Custom' && !item.angleOf)}
          busy={busy} onSave={addTower} onCancel={() => setAddingTower(false)} /> :
        <section className="panel structure-form" aria-labelledby={projectSettings === 'tour' ? 'tour-setup' : 'project-towers'}>
          {projectSettings === 'project' && <>
          <div className="project-title"><h2 id="project-towers">Towers</h2>
            <button className="primary" disabled={busy} onClick={() => { setTowerNotice(''); setAddingTower(true); }}>Add tower</button></div>
          {(role === 'admin' || role === 'editor') && <div className="button-row">
            <button disabled={busy} onClick={async () => {
              setBusy(true); setError('');
              try {
                const { published } = await api<{ published: boolean }>(path + '/publish', json('PUT', { published: !project.published }));
                setProject(current => current && { ...current, published });
                setTowerNotice(published ? 'Tour published.' : 'Tour taken offline.');
              } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
            }}>{project.published ? 'Unpublish tour' : 'Publish tour'}</button>
            {project.published && <a href={'?tour=' + project.id} target="_blank" rel="noopener noreferrer">Open public tour ↗</a>}
          </div>}
          <form className="inline-form" key={project.name} onSubmit={async event => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
            if (!name || name === project.name || busy) return;
            setBusy(true);
            setError('');
            try {
              const updated = await api<Project>(path + '/name', json('PUT', { name }));
              setProject(current => current && { ...current, name: updated.name });
              onRenamed(updated);
              setTowerNotice('Project name saved.');
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }}>
            <label>Project name<input name="name" required maxLength={100} defaultValue={project.name} disabled={busy} /></label>
            <button disabled={busy}>Save name</button>
          </form>
          <div className="project-logo-setting">
            <strong>Project logo</strong>
            {project.logoId && <img src={'/api/media/' + project.logoId} alt="Current project logo" />}
            {uploadedLogo && uploadedLogo.id === project.logoId
              ? <small className="media-filename">{uploadedLogo.name}</small>
              : <MediaFilename id={project.logoId} fallback="Logo uploaded" />}
            <label className="file-button">
              {project.logoId ? 'Replace logo' : 'Upload logo'}
              <input type="file" aria-label={project.logoId ? 'Replace project logo' : 'Upload project logo'}
                accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async event => {
              const logo = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!logo) return;
              setPendingLogoName(logo.name);
              setBusy(true);
              setError('');
              try {
                if (logo.size > 2 * 1024 * 1024) throw new Error('The logo must be 2 MiB or smaller.');
                const { logoId } = await api<{ logoId: string }>(path + '/logo', { method: 'PUT', body: logo });
                setUploadedLogo({ id: logoId, name: logo.name });
                setProject(current => current && { ...current, logoId });
                setTowerNotice('Project logo saved.');
              } catch (error) { setError(errorMessage(error)); }
              finally { setPendingLogoName(''); setBusy(false); }
            }} />
            </label>
            {pendingLogoName && <small className="media-filename" role="status">Uploading {pendingLogoName}…</small>}
          </div>
          <form className="inline-form" onSubmit={saveTour} key={projectTourChoice?.revision ?? 0}>

            <label>Amenities or VR tour URL<input name="tourUrl" type="url" maxLength={2048}
              defaultValue={projectTourChoice?.url ?? project.tourUrl ?? ''} placeholder="https://…" /></label>
            <button disabled={busy}>Save tour link</button>
          </form>
          <TourPackagePicker path={path} busy={busy} assignedUrl={project.tourUrl} onChoose={url => setProjectTourChoice(previous => ({ url, revision: (previous?.revision ?? 0) + 1 }))} />
          </>}
          {projectSettings === 'tour' && <>
          <div className="tour-setup-heading">
            <h2 id="tour-setup">Plan the visitor journey</h2>
            <p>Start with the location or an opening video, show what makes the property stand out, then lead buyers to the towers and flats.</p>
          </div>
          <VisitorIntroSettings intro={project.visitorIntro} sections={sections} busy={busy}
            rename={async (scene, name) => {
              setBusy(true);
              setError('');
              try {
                const updated = await api<Section>(path + '/sections/' + scene + '/name', json('PUT', { name }));
                setProject(current => current && { ...current, sections: current.sections.map(item => item.id === scene ? updated : item) });
                return true;
              } catch (error) { setError(errorMessage(error)); return false; }
              finally { setBusy(false); }
            }}
            setVideoEnd={changeVideoEnd}
            edit={scene => {
            setProjectSettings(false);
            setSectionId(scene);
          }} upload={async (scene, file) => {
            setBusy(true);
            setError('');
            try {
              if (file.size > 20 * 1024 * 1024) throw new Error('Images must be 20 MiB or smaller.');
              const { imageId } = await api<{ imageId: string }>(path + '/sections/' + scene + '/image', { method: 'PUT', body: file });
              setProject(current => current && { ...current, sections: current.sections.map(item =>
                item.id === scene ? { ...item, imageId } : item) });
              setTowerNotice('Image saved: ' + file.name);
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }} uploadVideo={changeSceneVideo} save={async input => {
            setBusy(true);
            setError('');
            try {
              const result = await api<{ visitorIntro: VisitorIntro; scenes: Section[] }>(path + '/visitor-intro', json('PUT', input));
              const changed = new Set(result.scenes.map(scene => scene.id));
              setProject(current => current && { ...current, visitorIntro: result.visitorIntro,
                sections: [...current.sections.filter(scene => !changed.has(scene.id)), ...result.scenes] });
              setTowerNotice('Starting view saved. Upload images or videos to make starting views available to visitors.');
              return true;
            } catch (error) { setError(errorMessage(error)); return false; }
            finally { setBusy(false); }
          }} />
          <MapLibrarySettings library={project.mapLibrary}
            presentation={gallery.mapPresentation}
            scenes={entryStages.filter(scene => scene.id !== siteStart?.id)}
            onSave={saveMapLibraryItem} onPlace={scene => {
              setPlaceMapHighlight(scene);
              setSectionId(scene);
              setProjectSettings(false);
            }} />
          <GallerySettings key={project.id} gallery={gallery}
            path={path} library={project.mapLibrary} projectTarget={siteStart?.id} overview={overview?.id}
            scenes={entryStages.filter(scene => scene.id !== siteStart?.id)}
            save={async value => {
              const visitorGallery = await api<VisitorGallery>(path + '/visitor-gallery', json('PUT', value));
              setProject(current => current && { ...current, visitorGallery });
              return visitorGallery;
            }} />
          <ProjectAppearanceSettings appearance={appearance} busy={busy} save={async value => {
            setBusy(true);
            setError('');
            try {
              const { appearance } = await api<{ appearance: ProjectAppearance }>(path + '/appearance', json('PUT', value));
              setProject(current => current && { ...current, appearance });
              setTowerNotice('Tour appearance saved.');
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }} />
          </>}
          {towerNotice && <p role="status">{towerNotice}</p>}
          {projectSettings === 'project' && (towers.length ? <ul className="project-tower-list">{towers.map(tower => {
            const floors = sections.filter(scene => scene.kind === 'Floor' && scene.parentId === tower.id);
            const floorIds = new Set(floors.map(floor => floor.id));
            const apartments = sections.filter(scene => scene.kind === 'Unit' && scene.parentId && floorIds.has(scene.parentId)).length;
            return <li key={tower.id}>
              <div><strong>{tower.name}</strong><p>{floors.length} floors · {apartments} apartments</p></div>
              <button className="danger" disabled={busy} onClick={() => void removeTower(tower)}
                aria-label={'Remove ' + tower.name}>Remove</button>
            </li>;
          })}</ul> : <p>There are no towers in this project.</p>)}
        </section> : !preview && settingUp ? <StructureForm existing={project.sections.filter(item => item.kind === 'Custom' && !item.angleOf)}
        busy={busy} onSave={setup} onCancel={() => setSettingUp(false)} /> : !preview && blockForms ?
        <BlockFormDashboard key={project.id} path={path} project={project} initial={section} canSeeRequests={role === 'admin'}
          update={change => setProject(current => current && change(current))} /> : !preview && inventory ?
        <Inventory sections={project.sections} palette={palette} pending={pending} onSavePalette={async next => {
          setPending('inventory-palette');
          setError('');
          try {
            const inventoryPalette = await api<InventoryPalette>(path + '/inventory-palette', json('PUT', next));
            setProject(current => current && { ...current, inventoryPalette });
          } catch (error) { setError(errorMessage(error)); }
          finally { setPending(null); }
        }} onStatus={changeStatuses} onAssign={assignApartmentDetails}
          onEdit={id => { setSectionId(id); setInventory(false); }} /> : <>
      {preview ? <div className="visitor-header">
      <header className="visitor-bar" data-collapsed={breadcrumbsCollapsed || undefined}>
        <div className="visitor-location">
          <button className="visitor-brand" onClick={() => previewStart && openVisitorScene(previewStart.id)}
            aria-label={project.name + ' · project home'}>
            {viewer?.logoId ? <img src={'/api/media/' + viewer.logoId} alt="" /> : <span aria-hidden="true">#</span>}
            {!breadcrumbsCollapsed && <strong>{project.name}</strong>}
          </button>
          {!breadcrumbsCollapsed && returnScene && returnScene.id !== base?.id && <button className="visitor-icon-button visitor-location-up" onClick={returnToParent}
            aria-label={returnLabel} title={returnLabel}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l-5 5 5 5M4 10h10a5 5 0 0 1 5 5v2" /></svg>
          </button>}
          <div className="visitor-location-trail">
          <nav id="visitor-breadcrumbs" className="visitor-breadcrumbs" aria-label="You are here" hidden={breadcrumbsCollapsed} ref={nav => {
            if (nav && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = nav.scrollWidth;
          }}>
            {breadcrumbs.map(({ id, label }, index) => <span className="visitor-location-step" key={id}>
              {index > 0 && <span className="visitor-location-chevron" aria-hidden="true" />}
              <button aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}
              onClick={() => {
                if (index === breadcrumbs.length - 1) return;
                const target = trail.lastIndexOf(id);
                if (target >= 0) navigateTrail(trail.slice(0, target + 1));
                else goToVisitorScene(id);
              }}>{label}</button></span>)}
          </nav>
          {visitorChrome && <button className="visitor-icon-button visitor-location-toggle" type="button"
            aria-controls="visitor-breadcrumbs" aria-expanded={!breadcrumbsCollapsed}
            aria-label={breadcrumbsCollapsed ? 'Expand tour navigation' : 'Collapse tour navigation'}
            title={breadcrumbsCollapsed ? 'Expand tour navigation' : 'Collapse tour navigation'}
            onClick={() => setBreadcrumbsCollapsed(value => !value)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={breadcrumbsCollapsed ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} />
            </svg>
          </button>}
          </div>
        </div>
        <div className="visitor-nav-actions">
          {!breadcrumbsCollapsed && <button className="visitor-icon-button" onClick={() => setVisitorChrome(value => !value)}
            aria-label={visitorChrome ? 'Hide controls' : 'Show controls'}
            title={visitorChrome ? 'Hide controls' : 'Show controls'}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" />
              <circle cx="12" cy="12" r="2.5" />
              {visitorChrome && <path d="m3 3 18 18" />}
            </svg>
          </button>}
          {!breadcrumbsCollapsed && !publicView && <button className="visitor-editor-return" onClick={() => void togglePreview()}>Back to editor</button>}
        </div>
      </header>
      {!breadcrumbsCollapsed && compassAtTop && <div className="visitor-compass-top" data-placement={appearance.compassPlacement}>{compass}</div>}
      </div> : <Fragment key="scene-author-controls">
        <ScenePicker sections={sections} selected={section} visitorSceneIds={entryStages.map(scene => scene.id)} onSelect={selectScene} />
        <div className="scene-heading">
          <div><h2>{editorTitle}</h2><p>{({
            Overview: 'Upload the site render and draw one outline per tower.',
            Tower: 'Upload the main render and five angles for a six-view rotation. Add floor outlines on each view.',
            Floor: 'Upload the floor plan and outline its apartments.',
            Unit: 'Add a plan or render for this apartment if needed.',
            Custom: mapStage ? 'Upload a map render and draw hotspots to mark places or open the next view.' : section.angleOf ? 'Add floor outlines on this angle to link them to floor plans.' : 'Upload an image for this scene.',
          })[section.kind]}</p></div>
          {base && (base.kind === 'Tower' || base.kind === 'Custom') &&
            <label className="file-button" title="Upload five additional renders for a six-view rotation. Angles are sorted by filename.">Upload render angles
              <input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy || !base.imageId}
                onChange={event => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  void addAngles(files, base);
                }} /></label>}
        </div>
        {!section.angleOf && (section.kind === 'Overview' || mapStage) && <details className="panel reuse-floor-plan" key={'video-' + section.id}
          open={section.videoId ? true : undefined}>
          <summary>Visitor video</summary>
          {section.videoId ? <video className="editor-scene-video" src={'/api/media/' + section.videoId}
            poster={section.imageId ? '/api/media/' + section.imageId : undefined}
            controls muted playsInline preload="metadata" aria-label={'Preview video for ' + section.name} /> :
            <p>Upload an MP4 or WebM up to 100 MiB.</p>}
          <div className="button-row">
            <label className="file-button">{section.videoId ? 'Replace video' : 'Upload video'}
              <input type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={busy} onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void changeSceneVideo(section.id, file);
              }} />
            </label>
            {section.videoId && <button type="button" disabled={busy} onClick={() => void changeSceneVideo(section.id)}>Remove video</button>}
          </div>
          {section.videoId && <fieldset className="appearance-fieldset" disabled={busy}>
            <legend>When this video ends</legend>
            <div className="button-row">
              {([['loop', 'Loop'], ['stop', 'Stay on this view'], ['next', 'Open next view']] as const).map(([videoEnd, label]) =>
                <button type="button" key={videoEnd} aria-pressed={(section.videoEnd ?? 'loop') === videoEnd}
                  className={(section.videoEnd ?? 'loop') === videoEnd ? 'active' : undefined}
                  onClick={async () => {
                    if ((section.videoEnd ?? 'loop') === videoEnd) return;
                    await changeVideoEnd(section.id, videoEnd);
                  }}>{label}</button>)}
            </div>
            {section.videoEnd === 'next' && !nextEntry && <small>This is the last available starting view. The video will stop here.</small>}
          </fieldset>}
        </details>}
        {section.kind === 'Floor' && section.imageId && <FloorPlanSize key={'floor-size-' + section.id} floor={section} busy={busy}
          save={async floorPlanSize => {
            setBusy(true);
            setError('');
            try {
              const updated = await api<{ floorPlanSize: number }>(path + '/sections/' + section.id + '/floor-plan-size',
                json('PUT', { floorPlanSize }));
              setProject(current => current && { ...current, sections: current.sections.map(item =>
                item.id === section.id ? { ...item, floorPlanSize: updated.floorPlanSize } : item) });
              setUploadMessage('Floor plan size saved.');
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }} />}
        {section.kind === 'Floor' && section.imageId && <ReuseFloorPlan key={'reuse-floor-' + section.id} source={section} sections={sections} busy={busy}
          floors={sections.filter(item => item.kind === 'Floor' && item.id !== section.id &&
            item.parentId === section.parentId).sort(sceneOrder)}
          onApply={async (floors, copyLayout, refreshImages, replaceExisting, replaceUnitPlans) => {
            if (!canLeave()) return false;
            setBusy(true);
            setError('');
            try {
              const result = await api<{ imageId: string; floors: string[]; floorSizes: Pick<Section, 'id' | 'floorPlanSize' | 'northAngle'>[]; outlineCount: number; apartmentImages: { id: string; imageId: string; northAngle: number | null }[]; apartmentTours: { id: string; tourUrl: string }[]; apartmentForms: Pick<Section, 'id' | 'blockForm' | 'unitPlanId'>[] }>(
                path + '/sections/' + section.id + '/reuse-floor-plan', json('POST', { floors, copyOutlines: copyLayout, copyRenders: copyLayout, copyTours: copyLayout, copyBlockForms: copyLayout, refreshImages, replaceExisting, replaceUnitPlans }));
              const images = new Map(result.floors.map(floor => [floor, result.imageId]));
              for (const item of result.apartmentImages) images.set(item.id, item.imageId);
              const northAngles = new Map(result.floorSizes.map(floor => [floor.id, floor.northAngle]));
              for (const item of result.apartmentImages) northAngles.set(item.id, item.northAngle);
              const tours = new Map(result.apartmentTours.map(item => [item.id, item.tourUrl]));
              const forms = new Map(result.apartmentForms.map(item => [item.id, item]));
              const floorSizes = new Map(result.floorSizes.map(item => [item.id, item]));
              setProject(current => current && { ...current, sections: current.sections.map(item =>
                ({ ...item, ...forms.get(item.id), ...floorSizes.get(item.id), northAngle: northAngles.has(item.id) ? northAngles.get(item.id) : item.northAngle, imageId: images.get(item.id) ?? item.imageId, tourUrl: tours.get(item.id) ?? item.tourUrl })) });
              const details = copyLayout ? ' Added ' + result.outlineCount + ' outlines, ' +
                result.apartmentImages.length + ' renders, and ' + result.apartmentTours.length + ' VR tour links, and applied 2D plans, image layouts, or Block Now settings to ' + result.apartmentForms.length + ' apartments.' : '';
              setUploadMessage('Floor plan applied to ' + result.floors.length +
                (result.floors.length === 1 ? ' floor.' : ' floors.') + details);
              return true;
            } catch (error) {
              setError(errorMessage(error));
              return false;
            } finally { setBusy(false); }
          }} />}
        {section.kind === 'Unit' && <ApartmentImageSettings key={'unit-images-' + section.id} path={path} apartment={section}
          update={(blockForm, unitPlanId) => setProject(current => current && { ...current, sections: current.sections.map(item =>
            item.id !== section.id ? item : { ...item, ...(blockForm ? { blockForm } : {}),
              ...(unitPlanId !== undefined ? { unitPlanId } : {}) }) })} />}
        <details className="panel reuse-floor-plan" key={'tour-' + section.id}>
          <summary>{section.kind === 'Unit' ? 'Apartment VR tour' : 'Scene VR tour'}</summary>
          <p>Link a tour to {sceneName(section)}.</p>
          <form key={sceneTourChoice?.id === section.id ? sceneTourChoice.revision : 0} className="inline-form" onSubmit={async event => {
            event.preventDefault();
            const tourUrl = String(new FormData(event.currentTarget).get('tourUrl') ?? '').trim() || null;
            setBusy(true);
            setError('');
            try {
              const updated = await api<Section>(path + '/sections/' + section.id + '/tour', json('PUT', { tourUrl }));
              syncInventory([updated]);
              setSceneTourChoice(undefined);
              setUploadMessage(tourUrl ? 'VR tour link saved.' : 'VR tour link cleared.');
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }}>
            <label>VR tour URL<input type="url" name="tourUrl" defaultValue={(sceneTourChoice?.id === section.id ? sceneTourChoice.url : section.tourUrl) ?? ''} placeholder="https://…" maxLength={2048} /></label>
            <button disabled={busy}>Save tour link</button>
          </form>
          <TourPackagePicker key={section.id} path={path} busy={busy} assignedUrl={section.tourUrl}
            onChoose={url => setSceneTourChoice(previous => ({ id: section.id, url, revision: (previous?.revision ?? 0) + 1 }))} />
        </details>
        {section.kind === 'Unit' && section.imageId && currentTower && <ReuseApartmentImage key={'reuse-unit-' + section.id} source={section} busy={busy}
          options={sections.filter(item => item.kind === 'Floor' && item.parentId === currentTower.id).sort(sceneOrder)
            .flatMap(floor => sections.filter(item => item.kind === 'Unit' && item.parentId === floor.id && item.id !== section.id)
              .sort(sceneOrder).map(apartment => ({ apartment, floor })))}
          apply={async (apartments, replaceExisting) => {
            if (!canLeave()) return false;
            setBusy(true);
            setError('');
            try {
              const result = await api<{ imageId: string; apartmentImages: Pick<Section, 'id' | 'northAngle'>[] }>(
                path + '/sections/' + section.id + '/reuse-apartment-image', json('POST', { apartments, replaceExisting }));
              const updated = new Map(result.apartmentImages.map(item => [item.id, item.northAngle]));
              setProject(current => current && { ...current, sections: current.sections.map(item =>
                updated.has(item.id) ? { ...item, imageId: result.imageId, northAngle: updated.get(item.id) } : item) });
              setUploadMessage('Apartment image applied to ' + updated.size + (updated.size === 1 ? ' apartment.' : ' apartments.'));
              return true;
            } catch (error) {
              setError(errorMessage(error));
              return false;
            } finally { setBusy(false); }
          }} />}
        {uploadMessage && <p className="notice" role="status">{uploadMessage}</p>}
        {towers.length > 0 && <div className="tools">
          <button disabled={busy} aria-expanded={addingFloor}
            onClick={() => { setNewFloorTower(currentTower?.id ?? ''); setAddingFloor(value => !value); }}>
            {addingFloor ? 'Close add floor' : 'Add floor'}</button>
        </div>}
        {addingFloor && floorTower && <div className="panel structure-form">
          <label>Which tower?<select value={floorTower.id} disabled={busy} onChange={event => setNewFloorTower(event.target.value)}>
            {towers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <FloorForm key={floorTower.id} busy={busy} onAddFloor={async floor => {
            const added = await addFloor(floorTower, floor);
            if (added) setAddingFloor(false);
            return Boolean(added);
          }} />
        </div>}
        <NorthSettings key={'north-' + section.id} scene={section} busy={busy}
          angleCount={section.kind === 'Tower' && section.imageId ? playableAngles.length : 1}
          save={async (northAngle, step, linked) => {
            setBusy(true);
            setError('');
            try {
              const changed = await api<{ id: string; northAngle: number | null }[]>(path + '/sections/' + section.id + '/north',
                json('PUT', { northAngle, step, linked }));
              const byScene = new Map(changed.map(item => [item.id, item]));
              setProject(current => current && { ...current, sections: current.sections.map(item => ({ ...item, ...byScene.get(item.id) })) });
              setUploadMessage(northAngle === null ? 'North direction cleared.' :
                'North direction saved for ' + changed.length + (changed.length === 1 ? ' view.' : ' views.'));
            } catch (error) { setError(errorMessage(error)); }
            finally { setBusy(false); }
          }} />
        {base?.kind === 'Tower' && towers.length > 1 && <ReuseTowerLayout key={'reuse-tower-' + base.id}
          source={base} towers={towers} sections={sections} busy={busy} apply={async (destinations, replaceExisting) => {
            if (!canLeave()) return false;
            setBusy(true);
            setError('');
            try {
              const result = await api<{ sections: Section[]; skippedFloors: number; outlineCount: number }>(
                path + '/sections/' + base.id + '/reuse-tower-layout', json('POST', { towers: destinations, replaceExisting }));
              const updated = new Map(result.sections.map(item => [item.id, item]));
              setProject(current => current && { ...current, sections: current.sections.map(item => updated.get(item.id) ?? item) });
              const floors = result.sections.filter(item => item.kind === 'Floor').length;
              setUploadMessage('Processed ' + floors + (floors === 1 ? ' floor' : ' floors') + ' and copied ' +
                result.outlineCount + (result.outlineCount === 1 ? ' apartment outline.' : ' apartment outlines.') +
                (result.skippedFloors ? ' Skipped ' + result.skippedFloors + ' with different existing plans.' : ''));
              return true;
            } catch (error) { setError(errorMessage(error)); return false; }
            finally { setBusy(false); }
          }} />}
        {base?.kind === 'Tower' && <TowerTools key={'tower-settings-' + base.id} tower={base} busy={busy}
          onDetails={details => void saveTowerDetails(base, { ...details, outlineFillOpacity: base.towerDetails.outlineFillOpacity })} />}
        <details className="extra-scene"><summary>Scene settings</summary>
          <form onSubmit={addSection} className="inline-form">
            <label>Custom scene name<input value={newSection} onChange={event => setNewSection(event.target.value)} required maxLength={100} /></label>
            <button disabled={busy || !newSection.trim()}>Add scene</button>
          </form>
        </details>
      </Fragment>}
      <Suspense fallback={<p role="status">Loading scene…</p>}>
      <Workspace key={section.id + preview} section={section} appearance={appearance} palette={palette} sections={sections} onVisitorFrame={setVisitorFrame} path={path + '/sections/' + section.id}
        preparedScene={preview && preparedScene?.id === section.id ? preparedScene : undefined}
        towerSettingsBusy={busy}
        onTowerOpacity={(tower, outlineFillOpacity) => saveTowerDetails(tower, { configurations: '', area: '', description: '', ...tower.towerDetails, outlineFillOpacity })}
        mapLibrary={(preview ? viewer : project)?.mapLibrary}
        showConnectivity={!section || !gallery.hiddenConnectivity.includes(section.angleOf ?? section.id)}
        connectivitySide={gallery.placement?.[base?.id ?? '']?.connectivity}
        defaultMapCategories={gallery.placement?.[base?.id ?? '']?.defaultCategories}
        mapPresentation={gallery.mapPresentation}
        galleryEntries={preview && mapStage && gallery.entries.some(item => item.kind !== 'category') &&
          !gallery.hiddenGallery.includes(base?.id ?? '') ? gallery.entries : undefined}
        gallerySide={gallery.placement?.[base?.id ?? '']?.gallery}
        showGalleryImageNames={gallery.showImageNames}
        panelDefaults={gallery.openByDefault}
        onSaveMapItem={saveMapLibraryItem}
        onPlaceMapHighlight={!preview && placeMapHighlight === section.id ? () => setPlaceMapHighlight(undefined) : undefined}
        onVideoUpload={!preview && !section.angleOf && (section.kind === 'Overview' || mapStage)
          ? file => changeSceneVideo(section.id, file) : undefined}
        onVideoEnd={section.videoEnd === 'next' && nextEntry ? () => openVisitorScene(nextEntry.id) : undefined}
        apartmentImages={apartmentPlanId ? { planId: apartmentPlanId, showRender: showApartmentRender } : undefined}
        apartmentTourUrl={preview && visitorChrome && base?.kind === 'Unit' && base.blockForm?.showImageTourButton !== false
          ? sceneTourUrl : undefined}
        apartmentTools={preview && base?.kind === 'Unit' ? <ApartmentVisitor key={base.id} apartment={base} browseFloorsOpen={gallery.openByDefault?.browseFloors}
          sections={sections} palette={palette} projectPath={path} salesReferral={salesReferral} settings={viewer?.blockForm} tourUrl={sceneTourUrl || viewer?.tourUrl} navigate={goToVisitorScene} /> : undefined}
        mapProject={mapStage && siteStart ? {
          targetId: siteStart.id, overviewId: overview?.id, name: project.name,
          logoId: (preview ? viewer : project)?.logoId,
        } : undefined}
        mapTargets={mapStage ? [...new Map([cityMap, areaMap, ...entryStages, siteStart].filter((scene): scene is Section =>
          Boolean(scene && scene.id !== base?.id)).map(scene => [scene.id, scene])).values()] : undefined}
        floorNavigator={preview && base?.kind === 'Floor'
          ? <FloorNavigator floor={base} palette={palette} sections={sections} navigate={goToVisitorScene} defaultOpen={gallery.openByDefault?.browseFloors} /> : undefined}
        preview={preview} visitorFilters={visitorFilters} onVisitorFilters={setVisitorFilters}
        visitorMarkings={visitorMarkings} onVisitorMarkings={setVisitorMarkings}
        onCreateFloor={(towerId, floor) => {
          const tower = byId.get(towerId);
          return tower?.kind === 'Tower' ? addFloor(tower, floor) : Promise.resolve(undefined);
        }} onDraftChange={onDraftChange} onRotate={preview && playableAngles.length > 1 ? stepAngle : undefined} onNavigate={target => navigateTrail(items => [...items, target])}
        onImage={imageId => setProject(project => project && { ...project, sections: project.sections.map(item =>
          item.id === section.id ? { ...item, imageId } : item) })} />
      </Suspense>
      {preview && <footer className="visitor-actions">
        {appearance.compassPlacement === 'bottom-left' && compass && <div className="visitor-compass-left">{compass}</div>}
        {showTowerPicker && (towers.length > 5 ? <details key={base?.id} className="visitor-tower-picker" {...visitorPanelAttributes(gallery.openByDefault?.exploreTowers)}>
          <summary className="visitor-accent">Explore towers <span aria-hidden="true">⌃</span></summary>
          <nav className="visitor-surface visitor-tower-menu" aria-label="Explore towers">
            {towers.map(tower => <button key={tower.id} type="button" aria-current={currentTower?.id === tower.id ? 'page' : undefined}
              onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                openVisitorScene(tower.id);
              }}>{tower.name}</button>)}
          </nav>
        </details> : towers.length > 0 && <nav className="visitor-towers" aria-label="Explore towers">
          <span>Explore towers</span>
          {towers.map(tower => <button key={tower.id} aria-pressed={currentTower?.id === tower.id}
            onClick={() => openVisitorScene(tower.id)}>{tower.name}</button>)}
        </nav>)}
        <div className="visitor-view-navigation">
        {playableAngles.length > 1 && <span className="visitor-angle-label" aria-live="polite">
          View {angleIndex + 1} of {playableAngles.length}
        </span>}
        {(nextEntry || returnScene && returnScene.id !== base?.id) && <div className="visitor-step-buttons" role="group" aria-label="Scene navigation">
          {returnScene && returnScene.id !== base?.id && <button className="visitor-return" onClick={returnToParent}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l-5 5 5 5M4 10h10a5 5 0 0 1 5 5v2" /></svg>
            {returnLabel}
          </button>}
          {nextEntry && <button className="visitor-return" onClick={() => openVisitorScene(nextEntry.id)}>
            {nextEntry.id === siteStart?.id ? 'Open ' + project.name : 'Explore ' + nextEntry.name} →
          </button>}
        </div>}
        </div>
        <div className="visitor-utilities">
          {appearance.compassPlacement === 'bottom-right' && compass && <div className="visitor-compass-above-vr">{compass}</div>}
          <div className="visitor-utility-buttons">
          {base?.kind !== 'Unit' && sceneTourUrl &&
            <a className="visitor-accent scene-vr-link" href={sceneTourUrl} target="_blank" rel="noopener noreferrer">VR tour ↗</a>}
          {viewer?.tourUrl && viewer.tourUrl !== sceneTourUrl &&
            <a className="visitor-accent amenities-vr-link" href={viewer.tourUrl} target="_blank" rel="noopener noreferrer">Amenities · VR tour ↗</a>}
          <button className="visitor-icon-button" onClick={() => setVisitorExpanded(value => !value)}
            aria-label={visitorExpanded ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={visitorExpanded ? 'Exit fullscreen' : 'Enter fullscreen'}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={visitorExpanded
                ? 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5'
                : 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5'} />
            </svg>
          </button>
          </div>
        </div>
      </footer>}
      </>}
    </>}
  </section>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

