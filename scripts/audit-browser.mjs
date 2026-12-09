import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function verifyBrowser({ origin, directory, debugPort, project, tower, angle, floor, apartment, adminLogin, salesLogin, setAvailability }) {
  const browser = spawn(process.env.STUDIO_AUDIT_BROWSER, [
    '--headless', '--no-first-run', '--disable-gpu', '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + join(directory, 'browser-check'), 'about:blank',
  ], { stdio: 'ignore' });
  let socket;
  try {
    let tab;
    for (let attempt = 0; attempt < 70 && !tab; attempt++) {
      tab = await fetch('http://127.0.0.1:' + debugPort + '/json').then(response => response.json())
        .then(tabs => tabs.find(item => item.type === 'page')).catch(() => undefined);
      if (!tab) await wait(100);
    }
    assert.ok(tab, 'Headless browser ready');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const calls = new Map();
    let sequence = 0;
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      const call = calls.get(message.id);
      if (!call) return;
      calls.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    };
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++sequence;
      calls.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const run = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    async function until(expression) {
      for (let attempt = 0; attempt < 80; attempt++) {
        if (await run(expression)) return;
        await wait(85);
      }
      throw new Error('Browser did not reach expected state: ' + expression);
    }
    const selector = css => 'document.querySelector(' + JSON.stringify(css) + ')';
    async function click(expression, svg = false) {
      await until('!!(' + expression + ')');
      await run('(' + expression + ')' + (svg ? '.dispatchEvent(new MouseEvent("click",{bubbles:true}))' : '.click()'));
    }
    async function pointerClick(css, touch = false) {
      const element = selector(css);
      await until(`!!${element}`);
      const { x, y, hit } = await run(`(() => {
        const node = ${element};
        const rect = node.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return { x, y, hit: node.contains(document.elementFromPoint(x, y)) };
      })()`);
      assert.ok(hit, 'Pointer cannot reach ' + css);
      if (touch) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      }
    }
    const button = name => '[...document.querySelectorAll("button")].find(node=>node.textContent.trim()===' + JSON.stringify(name) + ')';
    const ready = name => {
      const sceneImage = selector('.visitor-shell .stage[data-media-ready] img');
      return until(`${sceneImage}?.alt === ${JSON.stringify(name)} && ${sceneImage}.naturalWidth > 0`);
    };
    async function widths(view) {
      for (const [width, height] of [[320,640], [360,800], [390,844], [768,1024], [844,390], [1024,768], [1440,900]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 || height < 500 });
        await wait(125);
        assert.equal(await run('innerWidth'), width, view + ' viewport widened beyond its target');
        assert.ok(await run('document.documentElement.scrollWidth<=innerWidth+1'), view + ' overflow at ' + width + '×' + height);
      }
    }
    async function savePreview(filename) {
      const output = process.env.STUDIO_AUDIT_SCREENSHOTS;
      if (!output) return;
      await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
      const image = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(output, filename), Buffer.from(image.data, 'base64'));
    }
    async function signIn({ username, password }) {
      await until('!!' + selector('input[name=username]'));
      await until(selector('.studio-brand img') + '?.naturalWidth>0');
      assert.equal(await run('document.title'), 'FlatMap');
      await run(selector('input[name=username]') + '.value=' + JSON.stringify(username) + '; ' +
        selector('input[name=password]') + '.value=' + JSON.stringify(password));
      await click(button('Sign in'));
      await until('!!' + selector('.header'));
    }

    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await send('Page.navigate', { url: origin + '/?tour=' + project.id });
    await ready('Location');
    await until(`document.querySelector('.map-category-all')?.getAttribute('aria-pressed') === 'false'`);
    await until(`!!document.querySelector('svg g[aria-label="Main Road"]')`);
    assert.equal(await run(`!!document.querySelector('svg g[aria-label="Test landmark"]')`), false);
    assert.equal(await run(`${button('Roads')}.getAttribute('aria-pressed')`), 'true');
    assert.equal(await run(`!!document.querySelector('.map-project-badge-frame')`), true);
    await pointerClick('.map-category-all');
    await until(`!!document.querySelector('svg g[aria-label="Main Road"]')`);
    assert.equal(await run("getComputedStyle(document.querySelector('.visitor-location')).backdropFilter"), 'none');
    await widths('Public starting map');
    const galleryCard = selector('.visitor-gallery-card');
    await until(`${galleryCard}?.open && document.querySelector('.map-legend')?.open`);
    await click(selector('.visitor-gallery-card > summary'));
    await until(`!${galleryCard}.querySelector('img')`);
    assert.equal(await run(`!!${galleryCard}.querySelector('img')`), false, 'closed gallery should not mount render images');
    const locationCard = selector('.map-legend');
    assert.equal(await run(`${galleryCard}.dataset.side`), 'left');
    assert.equal(await run(`${locationCard}.dataset.side`), 'right');
    assert.ok(await run(`${galleryCard}.getBoundingClientRect().left < ${locationCard}.getBoundingClientRect().left`));
    await click(selector('.visitor-gallery-card > summary'));
    await click(selector('.visitor-gallery-card .gallery-category > summary'));
    await click(selector('.visitor-gallery-card .gallery-category .gallery-category > summary'));
    await until(`document.querySelector('.visitor-gallery-card .gallery-category .gallery-category button img')?.naturalWidth > 0`);
    assert.equal(await run(`!!document.querySelector('.visitor-gallery-card .gallery-category .gallery-category .gallery-tile-title')`), false);
    assert.ok(await run(`document.querySelector('.visitor-gallery-card .gallery-category .gallery-category button img').src.endsWith('/thumbnail')`));
    await click(selector('.visitor-gallery-card .gallery-category .gallery-category button'));
    await until(`!!document.querySelector('.visitor-gallery-dialog[open] img')?.naturalWidth`);
    assert.equal(await run(`document.querySelector('#visitor-gallery-title')?.textContent`), 'Gallery');
    await until(`!!document.querySelector('.visitor-map-panels[data-gallery-open]')`);
    const backgroundArrow = selector('svg g[aria-label="Main Road"] .map-road-arrow');
    await widths('Project gallery viewer');
    const pausedTransform = await run(`${backgroundArrow}.parentElement.getAttribute('transform')`);
    await wait(150);
    assert.equal(await run(`${backgroundArrow}.parentElement.getAttribute('transform')`), pausedTransform);
    await pointerClick('.visitor-gallery-dialog button[aria-label="Next gallery item"]');
    await until(`document.querySelector('.visitor-gallery-dialog .map-photo-count')?.textContent === '2 / 2'`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
    await pointerClick('.visitor-gallery-dialog .map-photo-strip button:first-child', true);
    await until(`document.querySelector('.visitor-gallery-dialog .map-photo-count')?.textContent === '1 / 2'`);
    await pointerClick('.visitor-gallery-dialog button[aria-label="Full screen"]');
    await until(`document.querySelector('.visitor-gallery-dialog')?.classList.contains('gallery-fullscreen')`);
    await pointerClick('.visitor-gallery-dialog .map-gallery-stage button[aria-label="Exit full screen"]');
    await until(`!document.querySelector('.visitor-gallery-dialog')?.classList.contains('gallery-fullscreen')`);
    await pointerClick('.visitor-gallery-dialog button[aria-label="Close gallery"]');
    await until(`!document.querySelector('.visitor-gallery-dialog .map-gallery-stage')`);
    await until(`!document.querySelector('.visitor-map-panels[data-gallery-open]')`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await click(selector('.visitor-gallery-card button:has(.gallery-tile-image span)'));
    await until(`document.querySelector('.visitor-gallery-dialog[open] iframe')?.src.includes('youtube-nocookie.com/embed/M7lc1UVf-VE')`);
    await click(selector('.visitor-gallery-dialog button[aria-label="Close gallery"]'));
    await run(galleryCard + '.open=false');
    const roadArrow = selector('svg g[aria-label="Main Road"] .map-road-arrow');
    await until(`!!${roadArrow}?.parentElement.getAttribute('transform')`);
    const roadTransform = await run(`${roadArrow}.parentElement.getAttribute('transform')`);
    await until(`${roadArrow}.parentElement.getAttribute('transform') !== ${JSON.stringify(roadTransform)}`);
    await until(`document.querySelector('.map-legend summary')?.textContent === 'Location & Connectivity'`);
    await click(button('Roads'));
    assert.ok(await run(`!!${button('Roads')}.querySelector('svg')`));
    await until(`!!document.querySelector('.map-legend-list button') &&
      !document.querySelector('svg g[aria-label="Test landmark"]')`);
    assert.deepEqual(await run(`[...document.querySelectorAll('.map-legend-list button')].map(item => item.textContent.trim())`), ['Main Road']);
    assert.equal(await run(`!!document.querySelector('.map-project-badge-frame')`), true);
    await click(button('Landmarks'));
    await until(`document.querySelectorAll('.map-category-filters button[aria-pressed="true"]').length === 2 &&
      !!document.querySelector('svg g[aria-label="Test landmark"]') && !!document.querySelector('svg g[aria-label="Main Road"]')`);
    await click(button('Show all'));
    await until(`document.querySelector('.map-category-all')?.getAttribute('aria-pressed') === 'true'`);
    await until(`!!document.querySelector('svg g[aria-label="Test landmark"] .map-default-pin')`);
    assert.equal(await run('!!' + selector('svg g[aria-label="Test landmark"] image')), false);
    for (const mode of ['gallery', 'custom']) {
      const markerImage = selector('svg g[aria-label="' + mode + ' marker"] .map-image-pin img');
      await until(markerImage + '?.naturalWidth > 0');
      assert.ok(await run(`Math.abs(${markerImage}.getBoundingClientRect().width - ${markerImage}.getBoundingClientRect().height) < 1`));
    }
    await until(`Number(document.querySelector('.map-project-badge-frame')?.getAttribute('y')) > 300`);
    await click(selector('svg g[aria-label="Test landmark"]'), true);
    await until(`!!document.querySelector('.map-project-connection .map-road-arrow') && document.querySelector('.map-legend').open`);
    assert.equal(await run(`document.querySelectorAll('.map-project-connection .map-road-arrow').length`), 2);
    assert.equal(await run(`[...document.querySelectorAll('.map-legend-list button')].some(item => item.textContent.trim() === ${JSON.stringify(project.name)})`), false);
    await until(`document.querySelector('.map-description')?.textContent.includes('3.5 km from project')`);
    const curve = await run(`document.querySelector('.map-project-connection path').getAttribute('d')`);
    assert.notEqual(Number(curve.split(' ')[4]), 500, 'a vertically aligned landmark must still draw a curve');
    assert.ok(Number(curve.split(' ')[5]) < (Number(curve.split(' ')[2]) + 300) / 2, 'the connection must bow upward');
    assert.match(curve, /^M 500 730 Q .* 500 300$/);
    const arrow = selector('.map-project-connection .map-road-arrow');
    assert.equal(await run(`getComputedStyle(${arrow}).stroke`), 'rgb(255, 204, 51)');
    const arrowTransform = await run(`${arrow}.parentElement.getAttribute('transform')`);
    await until(`${arrow}.parentElement.getAttribute('transform') !== ${JSON.stringify(arrowTransform)}`);
    await click(selector('.map-landmark-photo'));
    await until(`!!document.querySelector('.map-photo-dialog[open] img')`);
    await click(selector('.map-photo-strip button:last-child'));
    await until(`document.querySelector('.map-photo-strip button:last-child')?.getAttribute('aria-current') === 'true' &&
      document.querySelector('.map-photo-count')?.textContent === '2 / 2'`);
    await click(selector('.map-gallery-prev'));
    await until(`document.querySelector('.map-photo-count')?.textContent === '1 / 2'`);
    await click(selector('.map-photo-dialog button'));
    const landmark = selector('svg g[aria-label="Test landmark"]');
    await click(button('Test landmark'));
    await click(button('Test landmark'));
    await until(`${landmark}?.hasAttribute('data-map-highlight') && getComputedStyle(${landmark}.querySelector('.map-default-pin')).animationName === 'map-item-breathe'`);
    assert.equal(await run('!!' + selector('svg g[aria-label="Legend-only landmark"]')), false);
    await click(button('Legend-only landmark'));
    await until(`document.querySelector('.map-description strong')?.textContent === 'Legend-only landmark' &&
      !!document.querySelector('.map-landmark-photo img') && !document.querySelector('.map-project-connection')`);
    await click(button('custom marker'));
    await until(`document.querySelector('.map-description strong')?.textContent === 'custom marker' &&
      !document.querySelector('.map-project-connection')`);
    await click(button('gallery marker'));
    await until(`!!document.querySelector('.map-project-connection .map-connection-line') &&
      !document.querySelector('.map-project-connection .map-road-arrow')`);
    await click(button('Explore Quiet map →'));
    await ready('Quiet map');
    assert.equal(await run('!!' + selector('.map-legend, .visitor-gallery-card')), false);
    await click(button('Open ' + project.name + ' →'));
    await ready('Site overview');
    assert.equal(await run('!!' + selector('.tower-status-key')), false);
    assert.equal(await run('!!' + selector('.visitor-filters')), false);
    await until(`document.querySelector('.visitor-site-towers summary')?.textContent === 'Towers'`);
    assert.equal(await run(`document.querySelector('.visitor-site-towers').open`), false);
    assert.equal(await run(`!!document.querySelector('.visitor-site-towers .visitor-navigation-body h2')`), false);
    assert.equal(await run('!!(' + button('Back to editor') + ')'), false);
    await widths('Public overview');
    await run(`window.sawEmptyStage = false;
      function watchSceneFrame() {
        if (!document.querySelector('.stage[data-media-ready] > img')?.naturalWidth) sawEmptyStage = true;
        window.stageMonitor = requestAnimationFrame(watchSceneFrame);
      }
      window.stageMonitor = requestAnimationFrame(watchSceneFrame);`);
    assert.equal(await run('!!' + selector('.visitor-explore, [aria-label="Explore towers"]')), false);
    const sceneDetails = selector('.visitor-inspector details');
    await run(sceneDetails + '.open=true');
    await click(selector('[aria-label="Towers on this site"] button'));
    await ready(tower.name);
    await run(`for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight']) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));`);
    await ready(angle.name);
    await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}))');
    await ready(tower.name);
    assert.equal(await run(`document.querySelector('.visitor-navigation').open`), false);
    await until(`!!document.querySelector('.tower-status-key li .status-dot')`);
    await widths('Tower inventory legend');
    await until('!!' + selector('.visitor-filters[open]'));
    await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))');
    await ready(angle.name);
    await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}))');
    await ready(tower.name);
    await click(selector('.visitor-shell svg g[aria-label="' + floor.name + '"]'), true);
    await ready(floor.name);
    assert.equal(await run(`document.querySelector('#visitor-breadcrumbs').nextElementSibling?.getAttribute('aria-label')`), 'Collapse tour navigation');
    await pointerClick('[aria-label="Collapse tour navigation"]');
    await until(`document.querySelector('#visitor-breadcrumbs')?.hidden &&
      document.querySelector('.visitor-brand')?.getBoundingClientRect().width > 0`);
    assert.equal(await run(`!!document.querySelector('.visitor-brand strong, .visitor-nav-actions [aria-label="Hide controls"]')`), false);
    await pointerClick('[aria-label="Expand tour navigation"]');
    await until(`document.querySelector('#visitor-breadcrumbs')?.hidden === false`);
    await until(`!!document.querySelector('.tower-status-key li .status-dot')`);
    await widths('Floor inventory legend');
    await run(selector('.apartment-jump') + '.open=true');
    const activeFloor = selector('.floor-number-list button[aria-current="page"]');
    const activeTower = selector('.floor-navigator-towers button[aria-pressed="true"]');
    await until(`!!${activeFloor} && !!${activeTower}`);
    assert.equal(await run(`getComputedStyle(${activeFloor}).backgroundColor`), await run(`getComputedStyle(${activeTower}).backgroundColor`));
    await run(selector('.apartment-jump') + '.open=false');
    await click(selector('.visitor-shell svg g[aria-label="Apartment ' + apartment.name + '"]'), true);
    await ready(apartment.name);
    assert.equal(await run('cancelAnimationFrame(stageMonitor); sawEmptyStage'), false);
    await widths('Public apartment');
    await click(button('Enquire about this flat'));
    await until('!!' + selector('dialog[open]'));
    await widths('Public enquiry dialog');
    await run(`document.querySelector('dialog[open] input[name=firstName]').value = 'Browser';
      document.querySelector('dialog[open] input[name=lastName]').value = 'Enquiry';
      document.querySelector('dialog[open] input[name=email]').value = 'browser-enquiry@example.invalid';
      document.querySelector('dialog[open] input[name=phone]').value = '+919000000000';`);
    await click(button('Send enquiry'));
    await until(`/^[a-f0-9-]{36}$/.test(document.querySelector('dialog[open] .request-receipt code')?.textContent ?? '')`);
    await click(selector('dialog[open] button[aria-label="Close request form"]'));
    await click(button('Enquire about this flat'));
    await until(`document.querySelector('dialog[open] input[name=email]')?.value === ''`);
    await click(selector('dialog[open] button[aria-label="Close request form"]'));
    await setAvailability('Blocked');
    await run('window.dispatchEvent(new Event("focus"))');
    await until(`${button('Enquire about this flat')}?.disabled === true && document.querySelector('.apartment-detail-card dd')?.textContent === 'Blocked'`);
    await setAvailability('Available');
    await run('window.dispatchEvent(new Event("focus"))');
    await until(`${button('Enquire about this flat')}?.disabled === false`);

    await send('Page.navigate', { url: origin });
    await until('!!' + selector('#auth-intro-heading'));
    const themeSwitch = selector('.studio-theme-switch');
    await until(`${themeSwitch}?.getAttribute('aria-pressed') === 'true'`);
    await widths('Dark sign-in');
    await savePreview('FlatMap-Sign-In.png');
    await click(themeSwitch);
    await until(`${themeSwitch}?.getAttribute('aria-pressed') === 'false'`);
    await send('Page.reload');
    await until(`${themeSwitch}?.getAttribute('aria-pressed') === 'false'`);
    assert.equal(await run('document.documentElement.dataset.studioTheme'), 'light');
    await widths('Light sign-in');
    await signIn(salesLogin);
    await until('!!' + selector('.sales-unit-grid button'));
    await widths('Sales inventory');
    await click(selector('.sales-unit-grid button'));
    await click(button('Block now'));
    await until('!!(' + button('Send for approval') + ')');
    await click(selector('dialog[open] button[aria-label="Close request form"]'));
    await click(button('Sign out'));

    await signIn(adminLogin);
    await until(`${themeSwitch}?.getAttribute('aria-pressed') === 'false'`);
    await click(themeSwitch);
    await until(`${themeSwitch}?.getAttribute('aria-pressed') === 'true'`);
    await click(button('Getting started'));
    await until('!!' + selector('.studio-guide[open]'));
    await widths('Getting started guide');
    await savePreview('FlatMap-Getting-Started.png');
    await click(button('Open sample project'));
    await until(`!document.querySelector('.studio-guide[open]') &&
      document.querySelector('.studio-project-name h1')?.textContent === 'Juniper Court Demo'`);
    await widths('Sample project editor');
    await click(button('Preview project'));
    await ready('Location and connectivity');
    await until('!!' + selector('.visitor-shell svg g[aria-label="Juniper Road"]'));
    await widths('Marketing sample tour');
    await savePreview('FlatMap-Marketing-Tour.png');
    await click(button('Back to editor'));
    await click(button('Team access'));
    await until('!!' + selector('.team-members button'));
    await click(selector('.team-members button'));
    await widths('Admin team directory');
    await click(button(project.name));
    await until('!!' + selector('.studio-project-nav button[aria-current="page"]'));
    await widths('Studio editor');
    await click(selector('.studio-project-menu summary'));
    await widths('Studio project actions');
    await click(selector('.studio-project-menu summary'));
    await click(button('Project settings'));
    await until('!!' + selector('.project input[name=name]'));
    await widths('Project settings');
    await click(button('Tour setup'));
    await until('!!' + selector('#tour-setup'));
    await widths('Tour setup');
    await savePreview('FlatMap-Tour-Setup.png');
    await click("(Array.from(document.querySelectorAll('summary')).find(item => item.textContent.trim() === 'Visitor gallery and panels'))");
    const galleryCategory = selector('.gallery-category-toggle');
    await until(`${galleryCategory}?.getAttribute('aria-expanded') === 'false'`);
    assert.equal(await run(`!!document.querySelector('.gallery-item-settings, .gallery-tree .gallery-tree')`), false);
    await click(galleryCategory);
    await until(`!!document.querySelector('.gallery-tree .gallery-tree')`);
    await click(selector('.gallery-row-edit'));
    await until(`document.querySelectorAll('.gallery-item-settings').length === 1`);
    await widths('Gallery editor');
    await click(selector('[aria-label="Delete category Exterior amenities"]'));
    await until(`!document.querySelector('[aria-label="Delete category Exterior amenities"]') &&
      [...document.querySelectorAll('.gallery-row-title')].some(row => row.textContent === 'Garden render')`);
    await click(button('Select renders'));
    await click(button('Select results'));
    await until(`document.querySelectorAll('.gallery-image-picker .gallery-picker-tile[aria-pressed="true"]').length === 2`);
    await widths('Render picker');
    await click(button('Assign category'));
    await until(`document.querySelectorAll('.gallery-tree-scroll > .gallery-tree > li .gallery-row-title').length >= 2`);
    await click("Array.from(document.querySelectorAll('summary')).find(item => item.textContent === 'Default map categories by view')");
    const presetSelect = "Array.from(document.querySelectorAll('label')).find(item => item.textContent.startsWith('Initial categories')).querySelector('select')";
    await run(`{ const menu = ${presetSelect}; menu.value = 'custom'; menu.dispatchEvent(new Event('change', { bubbles: true })); }`);
    const landmarkPreset = "Array.from(document.querySelectorAll('label')).find(item => item.textContent === 'Landmarks' && item.querySelector('input[type=checkbox]'))";
    await click(`${landmarkPreset}?.querySelector('input')`);
    await click("Array.from(document.querySelectorAll('summary')).find(item => item.textContent === 'Map title and categories')");
    await until(`!!document.querySelector('input[aria-label="Business category name"]')`);
    await run(`{
      const input = document.querySelector('input[placeholder="e.g. Restaurants"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Restaurants');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await click("Array.from(document.querySelectorAll('.gallery-map-category-add button')).find(item => item.textContent === 'Add category')");
    await until(`document.querySelector('input[aria-label="Restaurants category name"]')?.value === 'Restaurants'`);
    await run(`{
      const fields = [
        [document.querySelector('input[placeholder="Location & Connectivity"]'), 'Explore Nearby'],
        [document.querySelector('input[aria-label="Landmark category name"]'), 'Places Nearby'],
      ];
      for (const [input, value] of fields) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const icon = document.querySelector('select[aria-label="Landmark category icon"]');
      icon.value = 'River';
      icon.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
    await click(selector('button[aria-label="Delete Road category"]'));
    await click(button('Save gallery and panels'));
    await until(`document.querySelector('.gallery-editor [role="status"]')?.textContent === 'Gallery and panel settings saved.'`);
    await click(button('Preview project'));
    await ready('Location');
    await until(`!!document.querySelector('svg g[aria-label="Test landmark"]')`);
    assert.equal(await run(`!!document.querySelector('svg g[aria-label="Main Road"]')`), false);
    await until(`document.querySelector('.map-legend summary')?.textContent === 'Explore Nearby'`);
    await until(`!!${button('Places Nearby')}?.querySelector('svg path[d^="M3 7"]')`);
    await click(button('Uncategorized'));
    await until(`!!document.querySelector('svg g[aria-label="Main Road"] .map-road-line')`);
    assert.equal(await run('!!' + selector('.structure-form[aria-labelledby="tour-setup"]')), false);
    await click(button('Back to editor'));
    await until('!!' + selector('.structure-form[aria-labelledby="tour-setup"]'));
    await click(button('Apartment inventory'));
    await until('!!' + selector('.inventory-dashboard'));
    await widths('Admin inventory');
    await click(button('Block Now forms'));
    await click(button('Enquiries'));
    await until('!!(' + button('Approve block') + ')');
    await widths('Admin enquiry approvals');
    console.log('PASS Chromium public navigation, sales Block Now, admin screens, and responsive overflow checks at seven viewport sizes');
  } finally {
    socket?.close();
    if (browser.exitCode === null) {
      const exited = once(browser, 'exit');
      browser.kill();
      await exited;
    }
  }
}
