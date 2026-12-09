import { useEffect, useRef, useState } from 'react';
import { ThemeSwitch } from './studio-theme.tsx';
import { PlanIllustration } from './getting-started.tsx';
import { api, errorMessage, json } from './api.ts';
import type { Project, ProjectDetail, Section } from '../shared/model.ts';
import { defaultInventoryPalette } from '../shared/model.ts';
import { sceneOrder } from './scene-picker.tsx';
import { ApartmentRequests, ApartmentVisitor } from './apartment-visitor.tsx';

export type StudioUser = {
  id: string; username: string; name: string; role: 'admin' | 'editor' | 'sales'; referralCode: string; enabled: boolean;
};

export function StudioBrand() {
  return <div className="brand studio-brand">
    <img src="/brand/flatmap.png" alt="" width="40" height="40" />
    <div className="studio-brand-text"><strong>FlatMap</strong><small>By Prashant Nighojakar</small></div>
  </div>;
}

export function SignIn({ setup, onSignIn }: { setup: boolean; onSignIn(user: StudioUser): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <main className="studio-auth">
    <div className="studio-auth-grid">
      <section className="auth-intro" aria-labelledby="auth-intro-heading">
        <div className="auth-brand-row"><StudioBrand /><ThemeSwitch /></div>
        <div className="auth-intro-copy">
          <h1 id="auth-intro-heading">Show the property.<br />Guide the sale.</h1>
          <p>Create a property tour with location maps, galleries, and rotating tower views. Take buyers from the first impression to a flat enquiry and follow each sales request in the studio.</p>
        </div>
        <PlanIllustration />
      </section>
      <section className="panel structure-form account-panel" aria-labelledby="account-heading">
        <div className="account-panel-heading">
          <h2 id="account-heading">{setup ? 'Create your admin account' : 'Sign in to FlatMap'}</h2>
          <p>{setup ? 'This account manages your local studio, projects, and team.' : 'Open your projects and continue where you left off.'}</p>
        </div>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true); setError('');
      try {
        const values = Object.fromEntries(new FormData(event.currentTarget));
        const { user } = await api<{ user: StudioUser }>(setup ? '/auth/bootstrap' : '/auth/login', json('POST', values));
        onSignIn(user);
      } catch (reason) { setError(errorMessage(reason)); }
      finally { setBusy(false); }
    }}>
      {setup && <label>Display name<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>Username<input name="username" autoComplete="username" required maxLength={100} /></label>
      <label>Password<input type="password" name="password" autoComplete={setup ? 'new-password' : 'current-password'}
        {...(setup ? { minLength: 12 } : {})} maxLength={128} required /></label>
      {setup && <p className="password-hint">Use at least 12 characters for your password.</p>}
      <button className="primary" disabled={busy}>{setup ? 'Create administrator' : 'Sign in'}</button>
    </form>
    {error && <p role="alert" className="auth-error">{error}</p>}
      </section>
    </div>
  </main>;
}

type Member = StudioUser & { projects: string[] };
type Directory = { members: Member[]; total: number; pageSize: number };
const emptyFilters = { q: '', role: '', status: '', project: '' };
const roleNames = { admin: 'Admin', editor: 'Editor', sales: 'Sales' };

export function TeamSettings({ projects, currentUser }: { projects: Project[]; currentUser: StudioUser }) {
  const [directory, setDirectory] = useState<Directory>({ members: [], total: 0, pageSize: 20 });
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [member, setMember] = useState<Member>();
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const detailPanel = useRef<HTMLElement>(null);
  const selectedId = member?.id;
  const pageCount = Math.max(1, Math.ceil(directory.total / directory.pageSize));

  useEffect(() => {
    if (selectedId && window.matchMedia('(max-width: 1149px)').matches) {
      detailPanel.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(filters)) if (value.trim()) params.set(key, value.trim());
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<Directory>('/admin/users?' + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (page > last) setPage(last);
        else setDirectory(result);
      } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [filters, page, revision]);

  function filter(key: keyof typeof filters, value: string) {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
    setError('');
  }

  async function change(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <section className="panel structure-form team-directory">
    <header className="team-directory-header">
      <div><h1>Team access</h1><p>Manage studio accounts and project assignments.</p></div>
      <button className="primary" type="button" aria-expanded={creating}
        onClick={() => setCreating(value => !value)}>{creating ? 'Close account form' : 'Create account'}</button>
    </header>
    {creating && <form className="team-create-form" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void change(async () => {
        const created = await api<Member>('/admin/users', json('POST', values));
        setMember(created); setCreating(false); setRevision(value => value + 1);
        setNotice('Account created. Share the password privately with the team member.');
      });
    }}>
      <label>Display name<input name="name" required maxLength={100} /></label>
      <label>Username<input name="username" required minLength={3} maxLength={100} autoComplete="off" /></label>
      <label>Password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
      <label>Role<select name="role" defaultValue="editor"><option value="editor">Editor</option><option value="sales">Sales</option><option value="admin">Admin</option></select></label>
      <button className="primary" disabled={busy}>Save account</button>
    </form>}
    <div className="team-search" role="group" aria-label="Filter accounts">
      <label>Search accounts<input type="search" placeholder="Name, username, or sales ID" value={filters.q} maxLength={100}
        onChange={event => filter('q', event.target.value)} /></label>
      <label>Role<select value={filters.role} onChange={event => filter('role', event.target.value)}><option value="">All roles</option>
        {Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Status<select value={filters.status} onChange={event => filter('status', event.target.value)}>
        <option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option>
      </select></label>
      <label>Assigned project<select value={filters.project} onChange={event => filter('project', event.target.value)}>
        <option value="">All projects</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <button type="button" disabled={!Object.values(filters).some(Boolean)}
        onClick={() => { setFilters(emptyFilters); setPage(1); setError(''); }}>Clear filters</button>
    </div>
    <div className="team-directory-body" data-selected={Boolean(member)}>
      <div className="team-results" aria-busy={loading}>
        <p role="status">{loading ? 'Loading accounts…' : directory.total + (directory.total === 1 ? ' account' : ' accounts')}</p>
        {!loading && !directory.members.length && <p>No accounts match these filters.</p>}
        {directory.members.length > 0 && <ul className="team-members" aria-label="Team accounts">
          {directory.members.map(item => <li key={item.id}>
            <button type="button" aria-pressed={member?.id === item.id} disabled={busy || loading}
              onClick={() => { setMember(item); setNotice(''); setError(''); }}>
              <span className="team-member-name"><strong>{item.name}{item.id === currentUser.id ? ' (you)' : ''}</strong><small>{item.username}</small></span>
              <span className="team-badge">{roleNames[item.role]}</span>
              <span className="team-badge" data-active={item.enabled}>{item.enabled ? 'Active' : 'Disabled'}</span>
              <small className="team-project-count">{item.role === 'admin' ? 'Full access' : item.projects.length + (item.projects.length === 1 ? ' project' : ' projects')}</small>
            </button>
          </li>)}
        </ul>}
        {pageCount > 1 && <nav className="team-pager" aria-label="Account pages">
          <button disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
          <span>Page {page} of {pageCount}</span>
          <button disabled={loading || page >= pageCount} onClick={() => setPage(value => value + 1)}>Next</button>
        </nav>}
      </div>
      {member && <section ref={detailPanel} className="team-member-detail" aria-label="Account settings">
        <header className="team-directory-header">
          <div><h2>{member.name}</h2><p>{member.username} · {roleNames[member.role]}</p></div>
          <button type="button" disabled={busy} onClick={() => setMember(undefined)}>Close</button>
        </header>
        {member.role === 'admin' ? <p>Administrators have access to all projects.</p> :
          <fieldset className="appearance-fieldset team-assignment" disabled={busy}><legend>Assigned projects</legend>
            {projects.length ? projects.map(project => <label className="check" key={project.id}>
              <input type="checkbox" checked={member.projects.includes(project.id)} onChange={event => {
                const assigned = event.target.checked;
                void change(async () => {
                  await api('/admin/users/' + member.id + '/projects', json('PUT', { project: project.id, assigned }));
                  setMember({ ...member, projects: assigned ? [...member.projects, project.id] : member.projects.filter(id => id !== project.id) });
                  setRevision(value => value + 1);
                });
              }} />{project.name}
            </label>) : <p>No projects available.</p>}
          </fieldset>}
        {member.role === 'sales' && <small className="media-filename">Sales ID · {member.referralCode}</small>}
        {member.id !== currentUser.id && <>
          <div className="button-row"><button disabled={busy} onClick={() => void change(async () => {
            await api('/admin/users/' + member.id + '/enabled', json('PUT', { enabled: !member.enabled }));
            setMember({ ...member, enabled: !member.enabled }); setRevision(value => value + 1);
            setNotice(member.enabled ? 'Account disabled.' : 'Account enabled.');
          })}>{member.enabled ? 'Disable account' : 'Enable account'}</button></div>
          <details key={member.id}><summary>Reset password</summary>
            <form className="inline-form" onSubmit={event => {
              event.preventDefault();
              const form = event.currentTarget;
              const password = new FormData(form).get('password');
              void change(async () => {
                await api('/admin/users/' + member.id + '/password', json('PUT', { password }));
                form.reset(); setNotice('Password reset and existing sessions signed out.');
              });
            }}>
              <label>New password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
              <button disabled={busy}>Reset password</button>
            </form>
          </details>
        </>}
      </section>}
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function SalesDesk({ projectId, user }: { projectId: string; user: StudioUser }) {
  const [project, setProject] = useState<ProjectDetail>();
  const [unitId, setUnitId] = useState('');
  const [towerId, setTowerId] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [requestRevision, setRequestRevision] = useState(0);
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const unitDetail = useRef<HTMLDivElement>(null);
  const path = '/projects/' + projectId;
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const latest = await api<ProjectDetail>(path, { signal: controller.signal });
        if (!controller.signal.aborted) { setProject(latest); setError(''); }
      } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)); }
    }
    void refresh();
    const refreshOnFocus = () => { void refresh(); setRequestRevision(value => value + 1); };
    window.addEventListener('focus', refreshOnFocus);
    return () => { controller.abort(); window.removeEventListener('focus', refreshOnFocus); };
  }, [path, inventoryRevision]);
  useEffect(() => {
    if (unitId) unitDetail.current?.scrollIntoView({ block: 'nearest' });
  }, [unitId]);
  if (!project) return <section className="panel structure-form"><p role="status">{error || 'Loading inventory…'}</p></section>;
  const sections = project.sections;
  const towers = sections.filter(section => section.kind === 'Tower').sort(sceneOrder);
  const tower = towers.find(item => item.id === towerId) ?? towers[0];
  const byFloor = new Map<string, Section[]>();
  for (const unit of sections) {
    if (unit.kind !== 'Unit' || !unit.parentId) continue;
    const units = byFloor.get(unit.parentId) ?? [];
    units.push(unit);
    byFloor.set(unit.parentId, units);
  }
  const rows = sections.filter(section => section.kind === 'Floor' && section.parentId === tower?.id)
    .sort((a, b) => sceneOrder(b, a)).map(floor => ({
      floor, units: (byFloor.get(floor.id) ?? []).filter(unit =>
        (!status || unit.inventoryStatus === status) &&
        [unit.name, unit.apartmentType, floor.name].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
        .sort(sceneOrder),
    })).filter(row => row.units.length);
  const apartment = rows.flatMap(row => row.units).find(unit => unit.id === unitId);

  const palette = { ...defaultInventoryPalette, ...project.inventoryPalette };
  const link = new URL(window.location.origin);
  link.searchParams.set('tour', project.id);
  link.searchParams.set('sales', user.referralCode);
  return <section className="panel structure-form sales-desk">
    <header className="team-directory-header">
      <div><h1>{project.name}</h1><p>{project.published ? 'Published walkthrough' : 'Private walkthrough for assigned staff'}</p></div>
      <a className="file-button primary" href={link.href} target="_blank" rel="noopener noreferrer">Open project tour ↗</a>
    </header>
    {project.published ? <label>Shareable sales tour link<input readOnly value={link.href} onFocus={event => event.target.select()} /></label>
      : <p>Clients can use your referral link once an admin or assigned editor publishes the tour.</p>}
    <div className="sales-inventory">
      <h2>Apartment inventory</h2>
      <nav className="inventory-towers" aria-label="Inventory towers">
        {towers.map(item => <button key={item.id} aria-pressed={item.id === tower?.id}
          onClick={() => { setTowerId(item.id); setUnitId(''); }}>{item.name}</button>)}
      </nav>
      <div className="inline-form sales-grid-filters">
        <label>Find apartment<input type="search" value={query} placeholder="Apartment, floor, or type"
          onChange={event => setQuery(event.target.value)} /></label>
        <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          {Object.keys(palette).map(value => <option key={value} value={value}>{value === 'Unspecified' ? 'Not set' : value}</option>)}
        </select></label>
        <button type="button" onClick={() => {
          setInventoryRevision(value => value + 1);
          setRequestRevision(value => value + 1);
        }}>Refresh inventory</button>
      </div>
      <div className="status-legend" aria-label="Availability legend">
        {Object.entries(palette).map(([value, color]) => <span key={value}>
          <i className="status-dot" style={{ background: color }} />{value === 'Unspecified' ? 'Not set' : value}
        </span>)}
      </div>
      {apartment && <div ref={unitDetail}><ApartmentVisitor key={apartment.id} apartment={apartment} sections={sections} palette={palette}
        projectPath={path} settings={project.blockForm} navigate={setUnitId} salesDesk
        onRequestSaved={() => setRequestRevision(value => value + 1)} /></div>}
      {!rows.length && <p>No apartments match this view.</p>}
      <div className="apartment-map sales-unit-grid">
        {rows.map(({ floor, units }) => <section className="apartment-map-row" key={floor.id} aria-label={floor.name}>
          <strong>{floor.name}</strong>
          <div className="apartment-map-units">
            {units.map(unit => <button key={unit.id} aria-pressed={unit.id === unitId}
              aria-label={'Apartment ' + unit.name + ', ' + unit.inventoryStatus}
              style={{ borderColor: palette[unit.inventoryStatus] }}
              onClick={() => setUnitId(current => current === unit.id ? '' : unit.id)}>
              <strong>{unit.name}</strong><small>{unit.inventoryStatus === 'Unspecified' ? 'Not set' : unit.inventoryStatus}</small>
            </button>)}
          </div>
        </section>)}
      </div>
    </div>
    <ApartmentRequests path={path} initiallyOpen revision={requestRevision} />
    {error && <p role="alert">{error}</p>}
  </section>;
}

