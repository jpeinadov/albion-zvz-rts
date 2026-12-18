/**
 * E2E de características: biblioteca de equipos/builds, comparador A/B,
 * encuentros contra jefes, grupos de control, feedback de órdenes, iconos
 * de habilidad, reproducción de replays y pruebas automáticas de balance. Requiere el servidor de producción
 * (`npm start` o `node server/index.mjs --serve`) en :8877.
 */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';

const URL = process.env.E2E_URL || 'http://127.0.0.1:8877';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dataset = JSON.parse(readFileSync('data/generated/albion.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickSupported(ids) {
  return (ids || []).find((id) => dataset.spells[id] && dataset.spells[id].support !== 'unsupported') ?? (ids || [])[0] ?? null;
}
function fixtureBuild(weapon) {
  const w = dataset.items.weapons[weapon];
  const head = dataset.items.heads.T7_HEAD_LEATHER_SET3;
  const armor = dataset.items.armors.T7_ARMOR_LEATHER_SET3;
  const shoes = dataset.items.shoes.T7_SHOES_LEATHER_SET3;
  return {
    name: 'Fixture ' + weapon,
    weapon,
    offhand: null,
    head: head.id, armor: armor.id, shoes: shoes.id,
    cape: 'T7_CAPEITEM_FW_LYMHURST', potion: 'T7_POTION_CLEANSE2', food: 'T7_MEAL_OMELETTE_AVALON',
    abilities: {
      q: pickSupported(w.crafts.q), w: pickSupported(w.crafts.w), e: pickSupported(w.crafts.e), passive: w.crafts.passive[0],
      headActive: pickSupported(head.crafts.active), headPassive: head.crafts.passive[0],
      armorActive: pickSupported(armor.crafts.active), armorPassive1: pickSupported(armor.crafts.passive), armorPassive2: null,
      shoesActive: pickSupported(shoes.crafts.active), shoesPassive: shoes.crafts.passive[0],
    },
  };
}

const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1680,1050', '--disable-background-timer-throttling'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1680, height: 1050, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const clickButton = (text) => page.evaluate((t) => {
  const b = [...document.querySelectorAll('button')].find((el) => el.textContent?.replace(/\s+/g, ' ').includes(t));
  if (!b) return false;
  b.click();
  return true;
}, text);

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.menu-screen', { timeout: 15000 });

// 0) Pruebas automáticas de batallas y balance (batería rápida desde la portada).
assert(await clickButton('Pruebas automáticas'), 'abrir pruebas automáticas');
await page.waitForSelector('.balance-modal', { timeout: 5000 });
await page.evaluate(() => [...document.querySelectorAll('.balance-controls button')].find((b) => b.textContent?.includes('Ejecutar batería'))?.click());
await page.waitForSelector('.balance-summary', { timeout: 45000 });
const balanceSummary = await page.$eval('.balance-summary', (e) => e.textContent.replace(/\s+/g, ' '));
const balanceRows = await page.$$eval('.balance-table tbody tr', (els) => els.length);
assert(balanceSummary.includes('Batería correcta'), 'batería de balance correcta: ' + balanceSummary.slice(0, 120));
assert(balanceRows >= 10, 'filas de la tabla de balance (' + balanceRows + ')');
await page.screenshot({ path: '/tmp/zvz-feat-balance.png' });
await page.evaluate(() => [...document.querySelectorAll('.balance-modal .modal-footer button')].find((b) => b.textContent?.includes('Cerrar'))?.click());
await sleep(200);
console.log('OK pruebas automáticas:', balanceSummary.slice(0, 120), '· filas', balanceRows);

// 1) Lobby: biblioteca de equipos y builds, comparador A/B.
assert(await clickButton('Preparar batalla'), 'abrir lobby');
await page.waitForSelector('.lobby-screen', { timeout: 10000 });

// Guardar equipo Azul y cargarlo desde la biblioteca.
assert(await clickButton('Guardar equipo'), 'abrir guardar equipo');
await page.waitForSelector('.small-modal input');
await page.evaluate(() => { const i = document.querySelector('.small-modal input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'ZvZ E2E'); i.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => [...document.querySelectorAll('.small-modal .modal-footer button')].find((b) => b.textContent?.includes('Guardar'))?.click());
await sleep(250);
assert((await page.$eval('.team-builder', (e) => e.textContent)).includes('ZvZ E2E'), 'aviso de equipo guardado');
assert(await clickButton('Equipos guardados'), 'abrir biblioteca de equipos');
await page.waitForSelector('.library-modal');
const teamRows = await page.$$eval('.library-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(teamRows.some((t) => t.includes('ZvZ E2E')), 'equipo guardado listado');
await page.screenshot({ path: '/tmp/zvz-feat-team-library.png' });
await page.evaluate(() => [...document.querySelectorAll('.library-modal .library-row .btn.primary')][0]?.click());
await sleep(250);
console.log('OK biblioteca de equipos:', teamRows[0].slice(0, 70));

// Guardar/cargar build desde el editor.
await page.evaluate(() => document.querySelector('.roster-card button')?.click());
await page.waitForSelector('.build-editor', { timeout: 5000 });
assert(await clickButton('Guardar build'), 'abrir guardar build');
await page.waitForSelector('.small-modal input');
await page.evaluate(() => { const i = document.querySelector('.small-modal input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Build E2E'); i.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => [...document.querySelectorAll('.small-modal .modal-footer button')].find((b) => b.textContent?.includes('Guardar'))?.click());
await sleep(250);
assert((await page.$eval('.build-editor', (e) => e.textContent)).includes('Build E2E'), 'build guardada en biblioteca');
assert(await clickButton('Cargar build'), 'abrir biblioteca de builds');
await page.waitForSelector('.library-modal');
const buildRows = await page.$$eval('.library-modal .library-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(buildRows.some((t) => t.includes('Build E2E')), 'build listada');
await page.evaluate(() => [...document.querySelectorAll('.library-modal .library-row .btn.primary')][0]?.click());
await sleep(200);
// Comunidad Muspelmheim y código de build AZR1.
assert(await clickButton('Comunidad'), 'abrir builds comunitarias');
await page.waitForSelector('.community-modal', { timeout: 5000 });
const communityTotal = await page.$eval('.community-summary strong', (e) => e.textContent);
assert(communityTotal === '266', '266 builds comunitarias: ' + communityTotal);
await page.type('.community-search input', 'patas de oso');
await sleep(250);
const communityRows = await page.$$eval('.community-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(communityRows.length > 0 && communityRows[0].includes('Patas de oso'), 'búsqueda comunitaria de patas de oso');
const communitySource = await page.$eval('.community-modal .modal-header a', (e) => e.getAttribute('href'));
assert(communitySource === 'https://xescugc.github.io/albion-builds/', 'enlace a la página original de Albion Builds');
await page.evaluate(() => [...document.querySelectorAll('.community-row .btn.primary')][0]?.click());
await sleep(300);
const communityNotice = await page.$eval('.lib-notice', (e) => e.textContent);
assert(communityNotice.includes('Muspelmheim'), 'build comunitaria cargada en el editor');
assert(await clickButton('Código'), 'abrir código de build');
await page.waitForSelector('.code-modal', { timeout: 3000 });
const buildCode = await page.$eval('.code-modal textarea', (e) => e.value);
assert(buildCode.startsWith('AZR1.'), 'código de build AZR1 generado');
await page.evaluate(() => [...document.querySelectorAll('.code-modal .modal-footer button')].find((b) => b.textContent?.includes('Cerrar'))?.click());
await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.build-editor .modal-footer button')].find((b) => b.textContent?.includes('Cancelar'))?.click());
await sleep(200);
console.log('OK comunidad y código de build:', communityRows[0].slice(0, 60), '·', buildCode.slice(0, 18) + '…');
console.log('OK biblioteca de builds:', buildRows[0].slice(0, 70));

// Plantillas en la sala de preparación: aviso de plantilla ZvZ y carga directa de composiciones/builds de xescugc.
const blueBefore = await page.$eval('.team-panel.blue .roster-card', (e) => e.textContent.replace(/\s+/g, ' ').trim());
await page.evaluate(() => document.querySelector('.team-panel.blue .team-head-actions button')?.click());
await page.waitForSelector('.library-notice', { timeout: 3000 });
const presetNotice = await page.$eval('.library-notice', (e) => e.textContent.replace(/\s+/g, ' '));
assert(presetNotice.includes('Plantilla ZvZ cargada en Equipo Azul'), 'aviso visible al cargar la plantilla ZvZ: ' + presetNotice);
const communityButtons = await page.$$eval('.community-open', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
assert(communityButtons.length === 2 && communityButtons.every((t) => t.includes('Plantillas Muspelmheim')), 'botón de plantillas de Muspelmheim visible en ambos equipos');
await page.evaluate(() => document.querySelector('.team-panel.blue .community-open')?.click());
await page.waitForSelector('.community-modal', { timeout: 5000 });
assert((await page.$('.community-team-loader')) !== null, 'sección de carga de plantillas comunitarias visible en la sala');
const compOptions = await page.$$eval('.community-comp-select option', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(compOptions.length === 19 && compOptions.some((t) => t.includes('COMPO KITE')), '19 composiciones comunitarias seleccionables');
await page.select('.community-comp-select', 'zvz-kite-s35');
await page.evaluate(() => [...document.querySelectorAll('.community-team-loader button')].find((b) => b.textContent?.includes('Cargar composición'))?.click());
await sleep(300);
assert((await page.$('.community-modal')) === null, 'modal cerrado tras cargar la composición');
const compNotice = await page.$eval('.library-notice', (e) => e.textContent.replace(/\s+/g, ' '));
assert(compNotice.includes('Composición') && compNotice.includes('Muspelmheim') && compNotice.includes('Equipo Azul'), 'aviso de composición comunitaria cargada: ' + compNotice);
assert((await page.$$('.team-panel.blue .roster-card')).length === 5, 'composición comunitaria aplicada a las 5 ranuras');
const blueAfterComp = await page.$eval('.team-panel.blue .roster-card', (e) => e.textContent.replace(/\s+/g, ' ').trim());
assert(blueAfterComp !== blueBefore, 'la composición comunitaria cambia las builds del equipo');
// Build individual a una ranura concreta.
await page.evaluate(() => document.querySelector('.team-panel.blue .community-open')?.click());
await page.waitForSelector('.community-modal', { timeout: 5000 });
await page.select('.community-slot-field select', '2');
await page.type('.community-search input', 'patas de oso');
await sleep(250);
const slotRows = await page.$$eval('.community-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(slotRows.length > 0 && slotRows[0].includes('Patas de oso'), 'build comunitaria filtrada para ranura concreta');
await page.evaluate(() => document.querySelector('.community-row .btn.primary')?.click());
await sleep(300);
const slotNotice = await page.$eval('.library-notice', (e) => e.textContent.replace(/\s+/g, ' '));
assert(slotNotice.includes('ranura 3') && slotNotice.includes('Muspelmheim'), 'build comunitaria cargada en la ranura 3: ' + slotNotice);
assert((await page.$eval('.team-panel.blue .roster-card:nth-child(3)', (e) => e.textContent)).includes('Patas de oso'), 'ranura 3 actualizada con la build comunitaria');
// Restaurar plantilla ZvZ para el resto de la prueba.
await page.evaluate(() => document.querySelector('.team-panel.blue .team-head-actions button')?.click());
await sleep(200);
assert((await page.$eval('.library-notice', (e) => e.textContent.replace(/\s+/g, ' '))).includes('Plantilla ZvZ cargada en Equipo Azul'), 'plantilla ZvZ restaurada con aviso');
console.log('OK plantillas en sala:', presetNotice.slice(0, 60), '·', compNotice.slice(0, 80), '·', slotNotice.slice(0, 70));

// Comparador A/B (3 semillas).
assert(await clickButton('Comparar A/B'), 'abrir comparador');
await page.waitForSelector('.compare-modal');
await page.evaluate(() => [...document.querySelectorAll('.compare-controls .segmented button')].find((b) => b.textContent?.trim() === '3')?.click());
await page.evaluate(() => [...document.querySelectorAll('.compare-controls button')].find((b) => b.textContent?.includes('Simular A vs B'))?.click());
await page.waitForSelector('.compare-scoreboard', { timeout: 45000 });
const compareText = await page.$eval('.compare-body', (e) => e.textContent.replace(/\s+/g, ' '));
assert(/\d+ %/.test(compareText) && compareText.includes('Daño infligido'), 'resultado del comparador');
assert(compareText.includes('±') && compareText.includes('DPS (daño / s)') && compareText.includes('DTPS (recibido / s)'), 'medias ± desviación y DPS/HPS/DTPS en el comparador');
assert(compareText.includes('Significancia aproximada') && compareText.includes('Partidas decisivas'), 'bloque de significancia estadística');
assert(compareText.includes('Exportar CSV') && compareText.includes('Exportar informe JSON'), 'exportaciones del informe A/B');
assert((await page.$$('.compare-stats-table tbody tr')).length >= 10, 'tabla estadística ampliada del comparador');
await page.evaluate(() => [...document.querySelectorAll('.compare-export button')].find((b) => b.textContent?.includes('Exportar CSV'))?.click());
await sleep(150);
await page.screenshot({ path: '/tmp/zvz-feat-compare.png' });
await page.evaluate(() => [...document.querySelectorAll('.compare-modal .modal-footer button')].find((b) => b.textContent?.includes('Cerrar'))?.click());
console.log('OK comparador A/B:', compareText.slice(0, 110));

// 2) Encuentro 1 vs Jefe (Azaryon) + control groups + feedback de órdenes + iconos.
await page.evaluate(() => [...document.querySelectorAll('.boss-sizes button')].find((b) => b.textContent?.trim() === '1 vs Jefe')?.click());
await sleep(250);
assert((await page.$$('.boss-card')).length === 8, '8 jefes disponibles');
assert((await page.$$('.roster-card')).length === 1, 'plantilla 1vBoss de 1 unidad');
await page.evaluate(() => [...document.querySelectorAll('.boss-card')].find((b) => b.textContent?.includes('Azaryon'))?.click());
await sleep(150);
assert((await page.$eval('.boss-detail h3', (e) => e.textContent)).includes('Azaryon'), 'jefe seleccionado');
await page.screenshot({ path: '/tmp/zvz-feat-boss-lobby.png' });
assert(await clickButton('Iniciar encuentro contra el jefe'), 'iniciar 1vBoss');
await page.waitForSelector('.battle-screen', { timeout: 10000 });
await sleep(1500);
assert((await page.$('.summary-panel')) !== null, 'panel de resumen visible por defecto');
assert((await page.$('.battle-minimap')) !== null, 'minimapa visible');
// Controles tácticos (postura/prioridad) y sonido procedural.
assert((await page.$('.tactic-controls select[aria-label="Postura de combate"]')) !== null, 'selector de postura visible');
assert((await page.$('.sfx-controls button')) !== null, 'control de sonido visible');
await page.select('.tactic-controls select[aria-label="Postura de combate"]', 'aggressive');
await sleep(120);
assert((await page.$eval('.order-toast', (e) => e.textContent)).includes('Postura'), 'aviso de cambio de postura');
await page.select('.tactic-controls select[aria-label="Prioridad de objetivo"]', 'healer');
await sleep(120);
assert((await page.$eval('.order-toast', (e) => e.textContent)).includes('Prioridad'), 'aviso de cambio de prioridad');
// Cola de órdenes con Mayús: dos clics derechos encadenados dejan una orden en cola.
const qrect = await page.$eval('canvas.battle-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.45 }; });
await page.keyboard.down('Shift');
await page.mouse.click(qrect.x, qrect.y, { button: 'right' });
await sleep(100);
await page.mouse.click(qrect.x + 45, qrect.y + 25, { button: 'right' });
await page.keyboard.up('Shift');
await sleep(180);
assert((await page.$eval('.order-toast', (e) => e.textContent)).includes('Encolar'), 'aviso de orden encolada');
assert((await page.$('.status-pill.queue')) !== null, 'indicador de cola en la ficha de unidad');
// Filtros del resumen (Mi equipo) y persistencia de preferencias.
await page.evaluate(() => [...document.querySelectorAll('.sum-filter button')].find((b) => b.textContent?.includes('Mi equipo'))?.click());
await sleep(150);
assert((await page.$$('.sum-team')).length === 1, 'filtro Mi equipo deja un solo equipo');
assert((await page.evaluate(() => localStorage.getItem('albion-zvz-summary-prefs-v1')))?.includes('mine'), 'preferencias del resumen persistidas');
// Flechas del teclado mueven la cámara (cambia el polígono visible del minimapa).
const polyBefore = await page.$eval('.battle-minimap polygon', (e) => e.getAttribute('points'));
await page.keyboard.press('ArrowRight');
await sleep(200);
const polyAfter = await page.$eval('.battle-minimap polygon', (e) => e.getAttribute('points'));
assert(polyBefore !== polyAfter, 'las flechas desplazan la cámara');
await page.evaluate(() => [...document.querySelectorAll('.side-tab-btn')].find((b) => b.textContent?.includes('Unidades'))?.click());
await sleep(200);
assert((await page.$$('.roster-row.boss')).length === 1, 'fila de jefe en el roster');
const matchTitle = await page.$eval('.bt-match strong', (e) => e.textContent);
assert(matchTitle.includes('1 vs Jefe') && matchTitle.includes('Azaryon'), 'título del encuentro: ' + matchTitle);
// Iconos de habilidad servidos desde la API oficial de render de Albion.
const spellImgs = await page.$$eval('.ability-btn img.spell-icon', (els) => els.map((e) => ({ src: e.getAttribute('src'), ok: e.complete && e.naturalWidth > 0 })));
assert(spellImgs.length >= 3, 'iconos de habilidad presentes');
assert(spellImgs.some((i) => i.src.startsWith('https://render.albiononline.com/v1/spell/')), 'icono oficial de hechizo en uso');
console.log('OK iconos de habilidad:', spellImgs.map((i) => (i.ok ? '✓' : '…') + ' ' + i.src.split('/').pop().slice(0, 34)).slice(0, 4).join(' | '));
// Grupo de control Ctrl+1 y recuperación Mayús+1.
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1', ctrlKey: true, bubbles: true })));
await sleep(200);
assert((await page.$$('.group-chip')).length === 1, 'chip de grupo de control creado');
const chipText = await page.$eval('.group-chip', (e) => e.textContent.replace(/\s+/g, ' ').trim());
assert(chipText.includes('1'), 'chip de grupo con ranura 1');
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1', shiftKey: true, bubbles: true })));
await sleep(200);
// Feedback de orden: clic derecho en el campo -> toast.
const rect = await page.$eval('canvas.battle-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.left + r.width * 0.44, y: r.top + r.height * 0.6 }; });
await page.mouse.click(rect.x, rect.y, { button: 'right' });
await sleep(150);
const toast = await page.$eval('.order-toast', (e) => e.textContent).catch(() => '');
assert(toast.length > 0, 'toast de feedback de orden visible');
console.log('OK feedback de órdenes:', toast);
await page.screenshot({ path: '/tmp/zvz-feat-boss-battle.png' });
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('.battle-topbar button')].find((b) => b.textContent?.includes('Salir'))?.click());
await page.waitForSelector('.lobby-screen', { timeout: 10000 });

// 3) Sprint C: mapas nuevos, modo de objetivo (puntos y reliquia), línea de tiempo y heatmap.
await page.evaluate(() => [...document.querySelectorAll('.lobby-config .segmented button')].find((b) => b.textContent?.trim() === '5 vs 5')?.click());
await sleep(200);
const mapButtons = await page.$$eval('.segmented.maps button', (els) => els.map((e) => e.textContent.trim()));
assert(mapButtons.length >= 5 && mapButtons.includes('Garganta de Cristal') && mapButtons.includes('Calzada de Ceniza'), 'mapas nuevos en la sala: ' + mapButtons.join(', '));
assert((await page.$$('.objective-select button')).length === 3, 'selector de objetivo con 3 modos');
await page.evaluate(() => [...document.querySelectorAll('.objective-select button')].find((b) => b.textContent?.includes('Captura de puntos'))?.click());
await page.evaluate(() => [...document.querySelectorAll('.segmented.maps button')].find((b) => b.textContent?.includes('Garganta de Cristal'))?.click());
await sleep(200);
const configDesc = await page.$eval('.config-desc', (e) => e.textContent.replace(/\s+/g, ' '));
assert(configDesc.includes('Captura de puntos') && configDesc.includes('Garganta de Cristal'), 'configuración de objetivo: ' + configDesc.slice(0, 120));
await sleep(150);
assert(await clickButton('Iniciar batalla contra la IA'), 'iniciar batalla por puntos');
await page.waitForSelector('.battle-screen', { timeout: 10000 });
await sleep(900);
await page.evaluate(() => [...document.querySelectorAll('.side-tab-btn')].find((b) => b.textContent?.includes('Resumen'))?.click());
await sleep(200);
assert((await page.$eval('.bt-match strong', (e) => e.textContent)).includes('Captura de puntos'), 'título con el modo de objetivo');
assert((await page.$eval('.objective-hud', (e) => e.textContent.replace(/\s+/g, ' '))).includes('Puntos'), 'HUD de puntos visible');
assert((await page.$$('.objective-hud .obj-zone')).length >= 2, 'zonas de captura en el HUD');
assert((await page.$('.timeline-panel')) !== null, 'panel de línea de tiempo visible');
assert((await page.$$('.timeline-chart')).length >= 4, 'gráficas de salud, daño, curación y objetivo');
assert((await page.$('.timeline-scrubber')) === null, 'sin control de reproducción fuera de un replay');
const heatButtons = await page.$$eval('.heatmap-controls button', (els) => els.map((e) => e.textContent.trim()));
assert(heatButtons.includes('Daño') && heatButtons.includes('Bajas') && heatButtons.includes('Recorridos') && heatButtons.includes('Exportar PNG'), 'controles de mapa de calor');
await page.evaluate(() => [...document.querySelectorAll('.heatmap-modes button')].find((b) => b.textContent?.trim() === 'Daño')?.click());
await sleep(350);
assert(await page.$eval('.heatmap-modes button.active', (e) => e.textContent?.trim()) === 'Daño', 'capa de calor de daño activada');
await page.evaluate(() => [...document.querySelectorAll('.heatmap-modes button')].find((b) => b.textContent?.trim() === 'Bajas')?.click());
await sleep(200);
assert((await page.$eval('.heatmap-modes button.active', (e) => e.textContent?.trim())) === 'Bajas', 'capa de calor de bajas activada');
await page.evaluate(() => [...document.querySelectorAll('.heatmap-modes button')].find((b) => b.textContent?.trim() === 'Recorridos')?.click());
await sleep(250);
assert((await page.$eval('.heatmap-modes button.active', (e) => e.textContent?.trim())) === 'Recorridos', 'capa de recorridos activada');
await page.evaluate(() => [...document.querySelectorAll('.heatmap-controls button')].find((b) => b.textContent?.includes('Exportar PNG'))?.click());
await sleep(300);
await page.screenshot({ path: '/tmp/zvz-feat-objective-points.png' });
await page.evaluate(() => [...document.querySelectorAll('.battle-topbar button')].find((b) => b.textContent?.includes('Salir'))?.click());
await page.waitForSelector('.lobby-screen', { timeout: 10000 });

// Modo reliquia en el segundo mapa nuevo.
await page.evaluate(() => [...document.querySelectorAll('.objective-select button')].find((b) => b.textContent?.includes('Reliquia'))?.click());
await page.evaluate(() => [...document.querySelectorAll('.segmented.maps button')].find((b) => b.textContent?.includes('Calzada de Ceniza'))?.click());
await sleep(150);
assert(await clickButton('Iniciar batalla contra la IA'), 'iniciar batalla de reliquia');
await page.waitForSelector('.battle-screen', { timeout: 10000 });
await sleep(700);
assert((await page.$eval('.bt-match strong', (e) => e.textContent)).includes('Reliquia'), 'título con modo reliquia');
assert((await page.$eval('.objective-hud', (e) => e.textContent.replace(/\s+/g, ' '))).match(/Reliquias?/), 'HUD de reliquia visible');
await page.evaluate(() => [...document.querySelectorAll('.battle-topbar button')].find((b) => b.textContent?.includes('Salir'))?.click());
await page.waitForSelector('.lobby-screen', { timeout: 10000 });
console.log('OK Sprint C objetivo y timeline:', configDesc.slice(0, 90), '· heatmap:', heatButtons.join('/'));

// 4) Reproducción de un replay determinista importado en la biblioteca local.
const teamA = ['T7_2H_HAMMER', 'T7_2H_HOLYSTAFF', 'T7_2H_LONGBOW', 'T7_2H_FIRESTAFF', 'T7_2H_WILDSTAFF'].map(fixtureBuild);
const teamB = ['T7_MAIN_MACE', 'T7_2H_HOLYSTAFF', 'T7_2H_LONGBOW_UNDEAD', 'T7_2H_GLACIALSTAFF', 'T7_2H_CURSEDSTAFF'].map(fixtureBuild);
const replay = {
  id: 'rep_e2e', name: 'Replay E2E', savedAt: Date.now(),
  setup: { mode: '5v5', mapId: 'highland-crossing', seed: 424242, maxDuration: 4, rhythm: 'realtime', teams: { a: teamA, b: teamB }, matchLabel: 'Demo E2E', opponentLabel: 'IA (demo)' },
  commands: [
    { tick: 0, player: 0, type: 'cast', unitIds: ['A1'], abilityKey: 'potion', targetUnitId: 'A1', pos: { x: 6, y: 13 } },
    { tick: 0, player: 0, type: 'attackMove', unitIds: ['A1', 'A2', 'A3', 'A4', 'A5'], pos: { x: 25, y: 13 } },
    { tick: 0, player: 1, type: 'attackMove', unitIds: ['B1', 'B2', 'B3', 'B4', 'B5'], pos: { x: 13, y: 13 } },
  ],
  result: null,
};
await page.evaluate((r) => { localStorage.setItem('albion-zvz-replays-v1', JSON.stringify([r])); }, replay);
await page.evaluate(() => [...document.querySelectorAll('.topbar button, header button')].find((b) => b.textContent?.includes('Menú'))?.click());
await page.waitForSelector('.menu-screen', { timeout: 10000 });
assert(await clickButton('Replays'), 'abrir modal de replays');
await page.waitForSelector('.replay-modal');
const repRows = await page.$$eval('.library-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
assert(repRows.some((t) => t.includes('Replay E2E')), 'replay listado');
await page.evaluate(() => [...document.querySelectorAll('.library-row .btn.primary')].find((b) => b.textContent?.includes('Ver replay'))?.click());
await page.waitForSelector('.battle-screen', { timeout: 10000 });
await sleep(350);
await page.evaluate(() => [...document.querySelectorAll('.side-tab-btn')].find((b) => b.textContent?.includes('Resumen'))?.click());
await sleep(200);
assert((await page.$eval('.battle-topbar', (e) => e.textContent)).includes('Repetición'), 'indicador de repetición');
// Línea de tiempo sincronizada: pausar, saltar con el deslizador y saltar a un marcador.
assert((await page.$('.timeline-panel')) !== null, 'línea de tiempo en el replay');
assert((await page.$('.timeline-scrubber')) !== null, 'deslizador de replay');
assert((await page.$$('.timeline-marker')).length >= 1, 'marcadores de eventos en el replay');
await page.evaluate(() => [...document.querySelectorAll('.bt-controls button')].find((b) => b.textContent?.includes('Pausa'))?.click());
await sleep(150);
await page.evaluate(() => {
  const el = document.querySelector('.timeline-scrubber');
  if (!el) return;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, '2.5');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(400);
const seekTimer = await page.$eval('.bt-timer .timer', (e) => e.textContent.trim());
assert(seekTimer === '0:02', 'salto del replay a 2,5 s: ' + seekTimer);
await page.evaluate(() => document.querySelector('.timeline-marker')?.click());
await sleep(350);
const markerTimer = await page.$eval('.bt-timer .timer', (e) => e.textContent.trim());
assert(markerTimer === '0:00', 'salto a marcador de evento del replay: ' + markerTimer);
const resultBefore = await page.$('.result-modal');
assert(resultBefore === null, 'el replay sigue en curso tras saltar');
await page.evaluate(() => [...document.querySelectorAll('.bt-controls button')].find((b) => b.textContent?.includes('Reanudar'))?.click());
await sleep(150);
await page.evaluate(() => [...document.querySelectorAll('.bt-controls button')].find((b) => b.textContent?.includes('1×'))?.click());
await page.waitForSelector('.result-modal', { timeout: 25000 });
const resultText = await page.$eval('.result-modal', (e) => e.textContent.replace(/\s+/g, ' '));
assert(resultText.includes('Descargar replay') && resultText.includes('Exportar CSV') && resultText.includes('Informe JSON') && resultText.includes('Exportar imagen') && resultText.includes('CSV de línea de tiempo'), 'acciones de exportación en resultados');
assert((await page.$$('.result-timeline .timeline-chart')).length >= 3, 'gráficas postpartida en el resultado');
assert(!resultText.includes('Revancha'), 'un replay no ofrece revancha');
await page.screenshot({ path: '/tmp/zvz-feat-replay-result.png' });
console.log('OK replay y timeline:', seekTimer, '→ marcador', markerTimer, '·', resultText.slice(0, 110));

assert(errors.length === 0, 'errores de consola: ' + errors.slice(0, 5).join(' | '));
console.log('E2E features OK — sin errores de consola.');
await browser.close();
