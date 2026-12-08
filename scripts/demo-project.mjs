import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const rectangle = (x, y, width, height) =>
  [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];

const label = (x, y, text, size = 32, color = '#eaf3fa') =>
  `<text x="${x}" y="${y}" font-family="Segoe UI, sans-serif" font-size="${size}" fill="${color}">${text}</text>`;

async function diagram(title, subtitle, contents) {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000">
    <rect width="1000" height="1000" fill="#122338"/>
    <path d="M40 155H960M40 905H960" stroke="#37536b" stroke-width="2"/>
    ${label(60, 79, title, 46)}
    ${label(62, 124, subtitle, 23, '#a0c4ce')}
    ${contents}
    ${label(60, 946, 'FLATMAP DEMO   ·   FICTIONAL PROJECT', 20, '#a0c4ce')}
  </svg>`);
  return sharp(svg).png().toBuffer();
}

export async function exportJudgeDemo({ json, request, admin, output }) {
  const cookie = admin;
  const project = await json('/projects', { method: 'POST', cookie, expected: 201, data: {
    name: 'Juniper Court Demo',
    towers: [{ name: 'Juniper Tower', floors: [
      { name: 'Level 12', number: 12, flats: 3 },
      { name: 'Level 13', number: 13, flats: 3 },
    ] }],
  } });
  const path = '/projects/' + project.id;
  const { sections } = await json(path, { cookie });
  const site = sections.find(section => section.kind === 'Overview');
  const tower = sections.find(section => section.kind === 'Tower');
  const floors = sections.filter(section => section.parentId === tower.id).sort((a, b) => a.number - b.number);
  const unitsOn = floor => sections.filter(section => section.parentId === floor.id).sort((a, b) => a.number - b.number);
  const scene = section => path + '/sections/' + section.id;
  const upload = async (section, title, subtitle, contents) => json(scene(section) + '/image', {
    method: 'PUT', cookie, data: await diagram(title, subtitle, contents),
    headers: { 'Content-Type': 'image/png', 'X-Upload-Filename': encodeURIComponent(title + '.png') },
  });
  const outline = (owner, target, points) => json(scene(owner) + '/hotspots/' + crypto.randomUUID(), {
    method: 'PUT', cookie, data: { kind: target.kind, label: target.name, targetId: target.id, points },
  });

  await upload(site, 'Juniper Court', 'Site overview', `
    <rect x="90" y="210" width="820" height="650" rx="48" fill="#214355" stroke="#517889" stroke-width="2"/>
    <path d="M150 745H850M210 310V740M790 310V740" stroke="#749497" stroke-width="44"/>
    <rect x="295" y="300" width="410" height="350" rx="30" fill="#266b69" stroke="#65e0c2" stroke-width="4"/>
    ${label(390, 505, 'Juniper Tower')}
    ${label(367, 805, 'GARDEN WALK', 28, '#d5e8e8')}`);
  await outline(site, tower, rectangle(295, 300, 410, 350));

  const location = await json(path + '/sections', { method: 'POST', cookie, expected: 201,
    data: { name: 'Location and connectivity' } });
  await upload(location, 'Location and connectivity', 'Explore the neighborhood', `
    <rect x="70" y="210" width="860" height="650" rx="30" fill="#233b3c"/>
    <path d="M120 650H560L810 365M200 260V715M550 260V820" fill="none" stroke="#71827e" stroke-width="25"/>
    <rect x="680" y="250" width="230" height="210" rx="28" fill="#39665a"/>
    <rect x="120" y="500" width="235" height="135" rx="22" fill="#374d68"/>
    ${label(690, 305, 'JUNIPER COURT', 23)}
    ${label(135, 554, 'METRO STATION', 22)}
    ${label(430, 718, 'JUNIPER ROAD', 21)}`);
  await json(path + '/visitor-intro', { method: 'PUT', cookie, data: {
    city: { sceneId: null, name: null }, area: { sceneId: null, name: null },
    start: 'site', sequence: [location.id, 'site'],
  } });
  const mediaData = async (title, subtitle, contents) =>
    'data:image/png;base64,' + (await diagram(title, subtitle, contents)).toString('base64');
  const stationPhoto = await mediaData('Juniper Metro', 'Fictional neighborhood landmark',
    `<rect x="210" y="325" width="580" height="350" rx="25" fill="#375871"/>
     <path d="M295 670V565H705V670M295 410H705" stroke="#a7bcd1" stroke-width="12" fill="none"/>
     ${label(405, 503, 'METRO', 53)}`);
  const gardenPhoto = await mediaData('Garden Walk', 'Fictional project amenity',
    `<rect x="160" y="240" width="680" height="560" rx="65" fill="#42695c"/>
     <path d="M230 705C400 430 650 680 760 345" fill="none" stroke="#c4c7a2" stroke-width="34"/>
     <circle cx="355" cy="370" r="74" fill="#749a79"/><circle cx="640" cy="700" r="62" fill="#749a79"/>`);
  const approach = { id: crypto.randomUUID(), label: 'Juniper Road', color: '#e9b66a',
    details: { category: 'Road', description: 'Main approach to the property.', animated: true, reverse: false } };
  const station = { id: crypto.randomUUID(), label: 'Juniper Metro', color: '#88c6d9',
    details: { category: 'Transit', description: 'Example transit connection.', photos: [stationPhoto], animated: false, reverse: false } };
  for (const entry of [approach, station]) await json(path + '/map-library', { method: 'PUT', cookie, data: entry });
  const mapHotspot = data => json(scene(location) + '/hotspots/' + crypto.randomUUID(), { method: 'PUT', cookie, data });
  await mapHotspot({ kind: 'Other', label: approach.label, color: approach.color, targetId: null,
    points: [[120, 650], [560, 650], [810, 365]], mapDetails: { ...approach.details, libraryId: approach.id } });
  await mapHotspot({ kind: 'Other', label: station.label, targetId: null,
    points: rectangle(140, 512, 190, 115), mapDetails: { ...station.details, libraryId: station.id,
      markerDisplay: 'gallery', connection: { start: [250, 600], end: [790, 365], mode: 'forward', animated: true } } });
  await mapHotspot({ kind: 'Other', label: project.name, targetId: site.id, points: [],
    mapDetails: { category: 'Landmark', description: '', animated: false, reverse: false,
      projectAnchor: [790, 365], projectCardPlacement: 'bottom', hideInLegend: true } });
  const gallery = crypto.randomUUID();
  await json(path + '/visitor-gallery', { method: 'PUT', cookie, data: {
    hiddenConnectivity: [], hiddenGallery: [], showImageNames: true,
    entries: [{ id: gallery, parentId: null, title: 'Property and neighborhood', kind: 'category' },
      { id: crypto.randomUUID(), parentId: gallery, title: 'Garden Walk', kind: 'image', upload: gardenPhoto },
      { id: crypto.randomUUID(), parentId: gallery, title: 'Juniper Metro', kind: 'image', upload: stationPhoto }],
  } });
  await json(scene(tower) + '/tower-details', { method: 'PUT', cookie, data: {
    configurations: '2 and 3 bedroom apartments', area: 'See individual floor plans',
    description: 'Garden courtyard and a connected neighborhood. This tower is fictional.',
  } });

  await upload(tower, 'Juniper Tower', 'Select a level', `
    <rect x="215" y="228" width="570" height="632" rx="25" fill="#2e4c65" stroke="#88a4b6" stroke-width="3"/>
    ${floors.map((floor, index) => {
      const y = 560 - index * 210;
      return `<rect x="255" y="${y}" width="490" height="155" rx="16" fill="#35637a" stroke="#8fb6c6" stroke-width="2"/>
        ${label(390, y + 95, floor.name, 40)}`;
    }).join('')}`);
  for (const [index, floor] of floors.entries()) {
    await outline(tower, floor, rectangle(255, 560 - index * 210, 490, 155));
    const units = unitsOn(floor);
    await upload(floor, floor.name, 'Three apartments and a shared corridor', `
      <rect x="76" y="290" width="848" height="108" rx="12" fill="#274355"/>
      ${label(342, 351, 'SHARED CORRIDOR', 26, '#bed6e0')}
      ${units.map((unit, slot) => {
        const x = 76 + slot * 285;
        return `<rect x="${x}" y="430" width="278" height="328" fill="#294b62" stroke="#8badb9" stroke-width="3"/>
          <path d="M${x} 560h278M${x + 98} 560v198" stroke="#658498" stroke-width="2"/>
          ${label(x + 78, 515, unit.name, 45)}`;
      }).join('')}`);
    for (const [slot, unit] of units.entries()) {
      await outline(floor, unit, rectangle(76 + slot * 285, 430, 278, 328));
      await upload(unit, 'Apartment ' + unit.name, slot === 1 ? 'Three-bedroom schematic' : 'Two-bedroom schematic',
        `<rect x="150" y="240" width="700" height="580" rx="18" fill="#2b536b" stroke="#9bbfc9" stroke-width="5"/>
         <path d="M480 240v580M150 550h330M480 480h370" stroke="#9bbfc9" stroke-width="5"/>
         ${label(190, 420, 'LIVING', 32)}${label(190, 710, 'KITCHEN', 32)}
         ${label(525, 395, 'BEDROOM', 32)}${label(525, 685, 'BEDROOM', 32)}`);
    }
  }

  const angle = await json(path + '/sections', { method: 'POST', cookie, expected: 201,
    data: { name: 'Garden angle', angleOf: tower.id } });
  await upload(angle, 'Juniper Tower', 'Garden angle', `
    <path d="M260 245L650 190L835 315V795L650 852L260 768Z" fill="#284d56" stroke="#81a5aa" stroke-width="4"/>
    <path d="M650 190V852M260 405L650 350L835 475M260 585L650 530L835 655" fill="none" stroke="#7199a5" stroke-width="6"/>
    ${label(355, 474, 'Level 13')}${label(355, 655, 'Level 12')}`);
  await outline(angle, floors[0], [[268, 590], [644, 535], [644, 710], [268, 761]]);
  await outline(angle, floors[1], [[268, 409], [644, 354], [644, 530], [268, 584]]);

  const [first, held, sold] = unitsOn(floors[0]);
  for (const [unit, status] of [[first, 'Available'], [held, 'Hold'], [sold, 'Sold']]) {
    await json(path + '/inventory', { method: 'PUT', cookie, data: { apartments: [unit.id], status } });
  }

  const response = await request('/api' + path + '/backup', { cookie });
  const backup = Buffer.from(await response.arrayBuffer());
  const restored = await json('/project-backups', {
    method: 'POST', cookie, data: backup, expected: 201, headers: { 'Content-Type': 'application/zip' },
  });
  const restoredPath = '/projects/' + restored.id;
  const reopened = await json(restoredPath, { cookie });
  assert.equal(reopened.published, false);
  await json(restoredPath + '/publish', { method: 'PUT', cookie, data: { published: true } });
  const manifest = await json('/viewer' + restoredPath);
  for (const [name, status] of [['1201', 'Available'], ['1202', 'Hold'], ['1203', 'Sold']]) {
    const unit = manifest.sections.find(section => section.name === name);
    assert.equal(unit.inventoryStatus, status);
    await request('/api/media/' + unit.imageId);
  }
  const restoredLocation = manifest.sections.find(section => section.name === location.name);
  assert.equal(manifest.visitorIntro.sequence[0], restoredLocation.id);
  const map = await json('/viewer' + restoredPath + '/scenes/' + restoredLocation.id);
  assert.ok(map.hotspots.some(hotspot => hotspot.mapDetails?.category === 'Road' && hotspot.mapDetails.animated));
  assert.ok(map.hotspots.some(hotspot => hotspot.mapDetails?.category === 'Transit' && hotspot.mapDetails.markerDisplay === 'gallery'));
  assert.equal(manifest.visitorGallery.entries.filter(item => item.kind === 'image').length, 2);
  assert.ok(manifest.sections.some(section => section.angleOf && section.name === 'Garden angle'));
  const restoredFloor = manifest.sections.find(section => section.name === 'Level 12');
  const outlineData = await json('/viewer' + restoredPath + '/scenes/' + restoredFloor.id);
  assert.equal(outlineData.hotspots.length, 3);
  await writeFile(output, backup, { flag: 'wx' });
  console.log('PASS synthetic judge demo export, restore, publish, media, and status overlays');
}
