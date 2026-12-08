import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { ZipFile } from 'yazl';
import pg from 'pg';

process.loadEnvFile();
const schema = 'release_check_' + crypto.randomUUID().replaceAll('-', '');
const temporaryRoot = resolve(tmpdir());
const directory = await mkdtemp(join(temporaryRoot, 'studio-release-check-'));
const database = new pg.Client({ connectionString: process.env.DATABASE_URL });
let server;
let log = '';
let schemaCreated = false;

async function freePort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((done, fail) => listener.close(error => error ? fail(error) : done()));
  return port;
}

async function zipEntries(entries) {
  const zip = new ZipFile();
  for (const [name, content] of Object.entries(entries)) zip.addBuffer(Buffer.from(content), name);
  zip.end();
  const parts = [];
  for await (const part of zip.outputStream) parts.push(part);
  return Buffer.concat(parts);
}

try {
  await database.connect();
  await database.query('CREATE SCHEMA ' + schema);
  schemaCreated = true;
  const connection = new URL(process.env.DATABASE_URL);
  connection.searchParams.set('options', '-c search_path=' + schema);
  const port = await freePort();
  const toursPort = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  server = spawn(process.execPath, [resolve('server/index.ts'), '--serve'], {
    cwd: directory,
    env: { ...process.env, DATABASE_URL: connection.href, STUDIO_PORT: String(port),
      STUDIO_TOUR_PORT: String(toursPort), STUDIO_DIST: resolve('dist'), STUDIO_SECURE_COOKIES: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { log = (log + data).slice(-9000); });
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error('Test server exited.');
    if (await fetch(origin + '/api/health').then(response => response.ok).catch(() => false)) break;
    await new Promise(done => setTimeout(done, 100));
  }

  async function request(path, { method = 'GET', data, cookie, expected = 200, headers = {} } = {}) {
    const encoding = headers['Content-Type'] ?? 'application/json';
    const response = await fetch(origin + path, {
      method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data === undefined ? {} : { 'Content-Type': encoding }), ...headers },
      body: data === undefined ? undefined : encoding === 'application/json' ? JSON.stringify(data) : data,
    });
    if (!(Array.isArray(expected) ? expected : [expected]).includes(response.status)) {
      throw new Error(method + ' ' + path + ' returned ' + response.status + ': ' + (await response.text()).slice(0, 400));
    }
    return response;
  }

  async function json(path, options) {
    return (await request('/api' + path, options)).json();
  }

  async function session(path, data) {
    const response = await request('/api/auth/' + path, { method: 'POST', data });
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    return cookie.split(';')[0];
  }

  const password = crypto.randomUUID();
  const newPassword = crypto.randomUUID();
  const adminLogin = { username: 'admin.test', password };
  const oldAdmin = await session('bootstrap', { ...adminLogin, name: 'Test Admin' });
  await request('/api/auth/bootstrap', { method: 'POST', data: { ...adminLogin, name: 'Test Admin' }, expected: 409 });
  await request('/api/auth/password', { method: 'PUT', cookie: oldAdmin, data: { currentPassword: 'incorrect', newPassword }, expected: 400 });
  await request('/api/auth/password', { method: 'PUT', cookie: oldAdmin, data: { currentPassword: password, newPassword }, expected: 204 });
  const denied = await request('/api/projects', { cookie: oldAdmin, expected: 401 });
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.equal(denied.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  await request('/api/auth/login', { method: 'POST', data: adminLogin, expected: 401 });
  const admin = await session('login', { ...adminLogin, password: newPassword });
  const privateProjects = await request('/api/projects', { cookie: admin });
  assert.equal(privateProjects.headers.get('cache-control'), 'no-store');
  await request('/api/projects', { cookie: admin, headers: { Origin: 'https://example.invalid' }, expected: 403 });

  async function createMember(name, role) {
    const username = role + '.' + name.toLowerCase();
    const user = await json('/admin/users', { method: 'POST', cookie: admin, data: { username, name, role, password } });
    return { user, cookie: await session('login', { username, password }) };
  }
  const editor = await createMember('Editor', 'editor');
  const sales = await createMember('Sales', 'sales');
  const otherSales = await createMember('Other', 'sales');
  await request('/api/admin/users', { cookie: editor.cookie, expected: 403 });
  const filtered = await json('/admin/users?role=sales&q=' + sales.user.username, { cookie: admin });
  assert.equal(filtered.total, 1);
  console.log('PASS account setup, password rotation, revoked sessions, role checks, directory filter');

  const sameTower = name => ({ name, floors: [{ name: 'Floor 1', number: 1, flats: 1 }, { name: 'Floor 2', number: 2, flats: 1 }] });
  const project = await json('/projects', { method: 'POST', cookie: editor.cookie, expected: 201,
    data: { name: 'Release verification', towers: [sameTower('Tower A'), sameTower('Tower B')] } });
  const privateProject = await json('/projects', { method: 'POST', cookie: admin, expected: 201, data: { name: 'Private' } });
  const path = '/projects/' + project.id;
  const publicInventory = '/viewer' + path + '/inventory';
  await request('/api/projects/' + privateProject.id, { cookie: editor.cookie, expected: 404 });
  await request('/api/projects/' + privateProject.id + '/publish', { method: 'PUT', cookie: editor.cookie, data: { published: true }, expected: 404 });
  for (const account of [sales, otherSales]) {
    await json('/admin/users/' + account.user.id + '/projects', { method: 'PUT', cookie: admin, data: { project: project.id, assigned: true } });
  }
  const { sections } = await json(path, { cookie: editor.cookie });
  const overview = sections.find(section => section.kind === 'Overview');
  const tower = sections.find(section => section.name === 'Tower A');
  const targetTower = sections.find(section => section.name === 'Tower B');
  const floor = sections.find(section => section.parentId === tower.id && section.number === 1);
  const otherFloor = sections.find(section => section.parentId === tower.id && section.number === 2);
  const apartment = sections.find(section => section.parentId === floor.id);
  const targetFloor = sections.find(section => section.parentId === targetTower.id && section.number === 1);
  const targetApartment = sections.find(section => section.parentId === targetFloor.id);
  const scene = id => path + '/sections/' + id;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X4wAAAABJRU5ErkJggg==', 'base64');
  async function upload(id, kind, data, type, name) {
    return json(scene(id) + '/' + kind, { method: 'PUT', cookie: editor.cookie, data,
      headers: { 'Content-Type': type, 'X-Upload-Filename': encodeURIComponent(name) } });
  }
  const media = await upload(floor.id, 'image', png, 'image/png', 'Typical floor.png');
  await upload(overview.id, 'image', png, 'image/png', 'Site.png');
  await upload(tower.id, 'image', png, 'image/png', 'Tower A.png');
  await upload(apartment.id, 'image', png, 'image/png', 'Unit.png');
  const sourcePlan = await upload(apartment.id, 'unit-plan', png, 'image/png', '2D plan.png');
  const { id: map } = await json(path + '/sections', { method: 'POST', cookie: editor.cookie, expected: 201, data: { name: 'Location' } });
  const { videoId } = await upload(map, 'video', Buffer.from('00000010667479706d70343200000000', 'hex'), 'video/mp4', 'Opening.mp4');
  await json(scene(map) + '/video-playback', { method: 'PUT', cookie: editor.cookie, data: { videoEnd: 'next' } });
  await json(path + '/visitor-intro', { method: 'PUT', cookie: editor.cookie,
    data: { city: { sceneId: null, name: null }, area: { sceneId: null, name: null }, start: 'site', sequence: [map, 'site'] } });
  const range = await request('/api/media/' + videoId, { headers: { Range: 'bytes=-4' }, cookie: editor.cookie, expected: 206 });
  assert.equal(range.headers.get('content-range'), 'bytes 12-15/16');
  assert.match(range.headers.get('cache-control'), /private/);
  await range.arrayBuffer();
  for (const invalid of ['bytes=100-', 'bytes=-0', 'bytes=-9007199254740992', 'bytes=0-9007199254740992']) {
    const rejected = await request('/api/media/' + videoId, { headers: { Range: invalid }, cookie: editor.cookie, expected: 416 });
    assert.equal(rejected.headers.get('content-range'), 'bytes */16');
  }
  const outlineId = crypto.randomUUID();
  const outline = { kind: 'Unit', label: 'Apartment ' + apartment.name, targetId: apartment.id, points: [[50,50],[950,50],[950,950],[50,950]] };
  const changes = scene(floor.id) + '/hotspots/changes';
  for (const value of [outline, null, outline]) await json(changes, { method: 'PUT', cookie: editor.cookie, data: { changes: [{ id: outlineId, value }] } });
  const saveNorth = (id, northAngle, linked = false) => json(scene(id) + '/north', {
    method: 'PUT', cookie: editor.cookie, data: { northAngle, linked },
  });
  await saveNorth(floor.id, 0);
  await saveNorth(apartment.id, 74);
  await saveNorth(otherFloor.id, 123);
  const applied = await json(scene(floor.id) + '/reuse-floor-plan', { method: 'POST', cookie: editor.cookie, data: { floors: [otherFloor.id], copyOutlines: true, copyRenders: true, copyBlockForms: true } });
  assert.equal(applied.outlineCount, 1);
  assert.equal(applied.floorSizes[0].northAngle, 0);
  assert.equal(applied.apartmentImages[0].northAngle, 74);
  const copiedUnit = sections.find(item => item.kind === 'Unit' && item.parentId === otherFloor.id);
  await saveNorth(copiedUnit.id, 123);
  const apartmentReuse = await json(scene(apartment.id) + '/reuse-apartment-image', {
    method: 'POST', cookie: editor.cookie, data: { apartments: [copiedUnit.id] },
  });
  assert.equal(apartmentReuse.apartmentImages[0].northAngle, 74);
  await saveNorth(copiedUnit.id, 123);
  const syncedNorth = await saveNorth(apartment.id, 80, true);
  assert.equal(syncedNorth.find(item => item.id === copiedUnit.id).northAngle, 80);
  assert.equal(applied.apartmentForms.find(item => item.id === copiedUnit.id).unitPlanId, sourcePlan.imageId);
  const oldPlan = await upload(copiedUnit.id, 'unit-plan', png, 'image/png', 'Existing 2D plan.png');
  await json(scene(copiedUnit.id) + '/block-form', { method: 'PUT', cookie: editor.cookie, data: { imageLayout: 'render' } });
  const reusePlan = replaceUnitPlans => json(scene(floor.id) + '/reuse-floor-plan', { method: 'POST', cookie: editor.cookie,
    data: { floors: [otherFloor.id], copyBlockForms: true, replaceUnitPlans } });
  const kept = (await reusePlan(false)).apartmentForms.find(item => item.id === copiedUnit.id);
  assert.equal(kept.unitPlanId, oldPlan.imageId);
  assert.equal(kept.blockForm.imageLayout, 'render');
  const replaced = (await reusePlan(true)).apartmentForms.find(item => item.id === copiedUnit.id);
  assert.equal(replaced.unitPlanId, sourcePlan.imageId);
  assert.notEqual(replaced.blockForm.imageLayout, 'render');
  const reused = await json(scene(tower.id) + '/reuse-tower-layout', { method: 'POST', cookie: editor.cookie, data: { towers: [targetTower.id] } });
  assert.equal(reused.sections.find(section => section.id === targetFloor.id).imageId, media.imageId);
  assert.equal(reused.sections.find(section => section.id === targetFloor.id).northAngle, 0);
  assert.equal((await json(scene(targetFloor.id) + '/hotspots', { cookie: editor.cookie }))[0].targetId, targetApartment.id);
  const road = { id: crypto.randomUUID(), label: 'Main Road', color: '#ffa011', details: { category: 'Road', description: 'Near site', animated: true, reverse: false } };
  await json(path + '/map-library', { method: 'PUT', cookie: editor.cookie, data: road });
  await json(scene(map) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie,
    data: { kind: 'Other', label: road.label, targetId: null, points: [[10,10],[80,90]], polygons: [[[80,90],[120,90]]],
      mapDetails: { ...road.details, libraryId: road.id } } });
  console.log('PASS visitor sequence, image filenames, range requests, bulk edits, typical floor and tower reuse, linked map roads');

  const vrArchive = await zipEntries({
    'index.html': '<!doctype html><title>Release VR</title>', 'tour-data.js': 'window.tour = {};',
    'tiles/test.json': '{}',
    'tour-build.json': JSON.stringify({ tourName: 'Release VR', entryFile: 'index.html', dataFile: 'tour-data.js' }),
  });
  const vr = await json(path + '/vr-packages', { method: 'POST', expected: 201, cookie: editor.cookie, data: vrArchive,
    headers: { 'Content-Type': 'application/zip', 'X-Upload-Filename': 'virtual-tour.zip' } });
  await json(path + '/tour', { method: 'PUT', cookie: editor.cookie, data: { tourUrl: vr.url } });
  await request('/api/viewer' + path, { expected: 404 });
  await request('/api' + publicInventory, { expected: 404 });
  await request('/api/media/' + media.imageId, { expected: 404 });
  assert.equal((await fetch(vr.url)).status, 404);
  assert.equal((await fetch(vr.url, { headers: { Cookie: editor.cookie } })).status, 200);
  await json('/viewer' + path, { cookie: sales.cookie });
  await request('/api' + path + '/publish', { method: 'PUT', cookie: sales.cookie, data: { published: true }, expected: 403 });
  await json(path + '/publish', { method: 'PUT', cookie: editor.cookie, data: { published: true } });
  await new Promise((done, fail) => {
    get(origin + '/?tour=' + project.id, { headers: {
      'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document',
    } }, response => {
      response.resume();
      if (response.statusCode === 200) done();
      else fail(new Error('Public document navigation returned ' + response.statusCode));
    }).on('error', fail);
  });
  await request('/api' + path, { headers: { 'Sec-Fetch-Site': 'cross-site' }, cookie: editor.cookie, expected: 403 });
  await json('/viewer' + path);
  await request('/api/media/' + media.imageId);
  assert.equal((await fetch(vr.url)).status, 200);
  console.log('PASS restricted media and VR, editor-scoped publishing, cross-site public tour navigation');

  const initialAvailability = await json(publicInventory);
  assert.ok(initialAvailability.length > 0);
  assert.ok(initialAvailability.every(unit => Object.keys(unit).sort().join(',') === 'id,inventoryStatus'));
  const leadPath = '/viewer' + path + '/apartments/' + apartment.id + '/requests';
  const lead = { firstName: 'Test', lastName: 'Customer', email: 'test@example.invalid', phone: '+919000000000', channelPartner: 'Example Partner' };
  await request('/api' + leadPath, { method: 'POST', data: { ...lead, requestBlock: true }, expected: 403 });
  await json(leadPath, { method: 'POST', data: { ...lead, salesReferral: sales.user.referralCode }, expected: 201 });
  const receipt = await json(leadPath, { method: 'POST', data: { ...lead, requestBlock: true }, cookie: sales.cookie, expected: 201 });
  assert.match(receipt.requestId, /^[a-f0-9-]{36}$/);
  const duplicate = await json(leadPath, { method: 'POST', data: { ...lead, requestBlock: true }, cookie: sales.cookie });
  assert.equal(duplicate.requestId, null);
  const matched = await json(path + '/apartment-requests?q=' + receipt.requestId, { cookie: admin });
  assert.deepEqual(matched.map(item => item.id), [receipt.requestId]);
  await json(leadPath, { method: 'POST', data: { ...lead, email: 'other@example.invalid', requestBlock: true }, cookie: otherSales.cookie, expected: 201 });
  const pending = await json(path + '/apartment-requests?reviewStatus=pending&source=partner&q=Example', { cookie: admin });
  assert.equal(pending.length, 2);
  assert.equal((await json(path + '/apartment-requests?reviewStatus=pending', { cookie: sales.cookie })).length, 1);
  const decide = (id, cookie, expected) => request('/api' + path + '/apartment-requests/' + id + '/decision',
    { method: 'PUT', cookie, expected, data: { decision: 'approved' } });
  await decide(pending[0].id, editor.cookie, 403);
  await decide(pending[0].id, sales.cookie, 403);
  await request('/api' + path + '/inventory', { method: 'PUT', cookie: sales.cookie, data: { apartments: [apartment.id], status: 'Blocked' }, expected: 403 });
  const decisions = await Promise.all(pending.map(item => decide(item.id, admin, [200,409])));
  assert.deepEqual(decisions.map(item => item.status).sort(), [200,409]);
  assert.equal((await json(path, { cookie: admin })).sections.find(item => item.id === apartment.id).inventoryStatus, 'Blocked');
  assert.equal((await json(publicInventory)).find(item => item.id === apartment.id).inventoryStatus, 'Blocked');
  const approved = (await json(path + '/apartment-requests?reviewStatus=approved', { cookie: admin }))[0];
  await json(path + '/inventory', { method: 'PUT', cookie: admin, data: { apartments: [apartment.id], status: 'Available' } });
  const requester = approved.salesCode === sales.user.referralCode ? sales : otherSales;
  await json(leadPath, { method: 'POST', data: { ...lead, email: approved.email, requestBlock: true },
    cookie: requester.cookie, expected: 201 });
  console.log('PASS enquiry attribution, sales visibility, approval authority and race, released-unit rebooking');

  const amenities = crypto.randomUUID();
  const exterior = crypto.randomUUID();
  const { default: sharp } = await import('sharp');
  const render = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#8899aa' } }).png().toBuffer();
  const quiet = await json(path + '/sections', { method: 'POST', cookie: editor.cookie, expected: 201, data: { name: 'Quiet map' } });
  const gallery = await json(path + '/visitor-gallery', { method: 'PUT', cookie: editor.cookie, data: {
    hiddenConnectivity: [quiet.id], hiddenGallery: [quiet.id], showImageNames: false,
    openByDefault: { gallery: true, connectivity: true, filters: true, sceneDetails: true, browseFloors: true },
    placement: { [map]: { connectivity: 'right', gallery: 'left' } }, entries: [
      { id: amenities, parentId: null, title: 'Amenities', kind: 'category' },
      { id: exterior, parentId: amenities, title: 'Exterior amenities', kind: 'category' },
      { id: crypto.randomUUID(), parentId: exterior, title: 'Garden render', kind: 'image', upload: 'data:image/png;base64,' + render.toString('base64') },
      { id: crypto.randomUUID(), parentId: exterior, title: 'Terrace render', kind: 'image', upload: 'data:image/png;base64,' + render.toString('base64') },
      { id: crypto.randomUUID(), parentId: null, title: 'Gallery walkthrough', kind: 'video', videoId: 'M7lc1UVf-VE' },
    ],
  } });
  const galleryImage = gallery.entries.find(item => item.kind === 'image');
  await request('/api/media/' + galleryImage.imageId);
  const thumbPath = '/api/media/' + galleryImage.imageId + '/thumbnail';
  const thumb = await request(thumbPath);
  assert.match(thumb.headers.get('content-type'), /^image\/webp/);
  const thumbnail = await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();
  assert.equal(thumbnail.width, 320);
  assert.equal(thumbnail.height, 180);
  await request(thumbPath, { headers: { 'If-None-Match': thumb.headers.get('etag') }, expected: 304 });
  const backup = Buffer.from(await (await request('/api' + path + '/backup', { cookie: admin })).arrayBuffer());
  const restored = await json('/project-backups', { method: 'POST', cookie: admin, data: backup, expected: 201,
    headers: { 'Content-Type': 'application/zip' } });
  const restoredProject = await json('/projects/' + restored.id, { cookie: admin });
  assert.equal(restoredProject.published, false);
  assert.equal(restoredProject.mapLibrary[road.id].label, road.label);
  const restoredRender = restoredProject.visitorGallery.entries.find(item => item.kind === 'image');
  assert.notEqual(restoredRender.imageId, galleryImage.imageId);
  assert.ok(restoredProject.sections.some(item => item.id === restoredProject.visitorGallery.hiddenConnectivity[0]));
  const restoredMap = restoredProject.sections.find(item => item.name === 'Location');
  assert.equal(restoredProject.visitorGallery.placement[restoredMap.id].gallery, 'left');
  assert.equal(restoredProject.visitorGallery.showImageNames, false);
  assert.equal(restoredProject.visitorGallery.openByDefault.gallery, true);
  await request('/api/media/' + restoredRender.imageId, { expected: 404 });
  await request('/api/media/' + restoredRender.imageId + '/thumbnail', { expected: 404 });
  await request('/api/media/' + restoredRender.imageId, { cookie: admin });
  const copiedFloor = restoredProject.sections.find(item => item.kind === 'Floor' && item.name === floor.name);
  assert.equal((await json('/media/' + copiedFloor.imageId + '/info', { cookie: admin })).filename, 'Typical floor.png');
  assert.ok(restoredProject.tourUrl.includes(restored.id));
  assert.equal((await fetch(restoredProject.tourUrl, { headers: { Cookie: admin } })).status, 200);
  if (process.env.STUDIO_AUDIT_BROWSER) {
    await upload(map, 'image', png, 'image/png', 'Location.png');
    await upload(quiet.id, 'image', png, 'image/png', 'Quiet.png');
    await json(scene(map) + '/video', { method: 'PUT', cookie: editor.cookie });
    await json(path + '/visitor-intro', { method: 'PUT', cookie: editor.cookie,
      data: { city: { sceneId: null, name: null }, area: { sceneId: null, name: null }, start: 'site', sequence: [map, quiet.id, 'site'] } });
    const landmark = { id: crypto.randomUUID(), label: 'Test landmark', color: '#80a8ff', details: {
      category: 'Landmark', description: 'A nearby place', distanceFromProject: '3.5 km',
      photos: Array(2).fill('data:image/png;base64,' + png.toString('base64')), animated: false, reverse: false,
    } };
    await json(path + '/map-library', { method: 'PUT', cookie: editor.cookie, data: landmark });
    await json(scene(map) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie, data: {
      kind: 'Other', label: landmark.label, targetId: null, points: [[450,680],[550,680],[550,780],[450,780]],
      mapDetails: { ...landmark.details, distanceFromProject: undefined, libraryId: landmark.id,
        connection: { start: [500, 730], end: [500, 300], color: '#ffcc33', icon: 'double', speed: 125, mode: 'both' } },
    } });
    await json(scene(map) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie, data: {
      kind: 'Other', label: 'Legend-only landmark', targetId: null, points: [[700,680],[800,680],[800,780],[700,780]],
      mapDetails: { ...landmark.details, legendOnly: true },
    } });
    for (const [markerDisplay, x] of [['gallery', 140], ['custom', 830]]) {
      await json(scene(map) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie, data: {
        kind: 'Other', label: markerDisplay + ' marker', targetId: null,
        points: [[x,550],[x + 50,550],[x + 50,600],[x,600]],
        mapDetails: { ...landmark.details, markerDisplay, connection: { mode: markerDisplay === 'custom' ? 'hidden' : 'line' },
          ...(markerDisplay === 'custom' ? { photos: [], markerImage: landmark.details.photos[0] } : {}) },
      } });
    }
    await json(scene(map) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie, data: {
      kind: 'Other', label: project.name, targetId: overview.id, points: [],
      mapDetails: { category: 'Landmark', description: '', animated: false, reverse: false, projectAnchor: [500, 300],
        projectCardPlacement: 'bottom', hideInLegend: true },
    } });
    await json(scene(tower.id) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie: editor.cookie,
      data: { kind: 'Floor', label: floor.name, targetId: floor.id, points: [[50,50],[950,50],[950,950],[50,950]] } });
    const angle = await json(path + '/sections', { method: 'POST', cookie: editor.cookie, expected: 201,
      data: { name: 'Alternate angle', angleOf: tower.id } });
    await upload(angle.id, 'image', render, 'image/png', 'Alternate angle.png');
    const { verifyBrowser } = await import('./audit-browser.mjs');
    await verifyBrowser({
      origin, directory, debugPort: await freePort(), project,
      floor, apartment, tower, angle, adminLogin: { ...adminLogin, password: newPassword },
      salesLogin: { username: sales.user.username, password },
      setAvailability: status => json(path + '/inventory', {
        method: 'PUT', cookie: admin, data: { apartments: [apartment.id], status },
      }),
    });
  }
  await json(path + '/publish', { method: 'PUT', cookie: editor.cookie, data: { published: false } });
  await request('/api/viewer' + path, { expected: 404 });
  await request('/api' + publicInventory, { expected: 404 });
  await request('/api/media/' + videoId, { headers: { Range: 'bytes=0-3' }, expected: 404 });
  assert.equal((await fetch(vr.url)).status, 404);
  console.log('PASS backup restore, unpublished by default, filename and VR preservation, media access after unpublish');
  if (process.env.STUDIO_DEMO_OUTPUT) {
    const { exportJudgeDemo } = await import('./demo-project.mjs');
    await exportJudgeDemo({ json, request, admin, output: resolve(process.env.STUDIO_DEMO_OUTPUT) });
  }
} catch (error) {
  console.error(log.split(/\r?\n/).slice(-6).join("\n"));
  throw error;
} finally {
  if (server && server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  if (schemaCreated) await database.query('DROP SCHEMA ' + schema + ' CASCADE');
  await database.end();
  if (directory.startsWith(temporaryRoot + sep + 'studio-release-check-')) {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  }
}
