import puppeteer from 'puppeteer-core';

const URL = process.env.E2E_URL || 'http://127.0.0.1:8877';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const launch = () => puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1500,950'],
});
const errors = [];
async function openPage(browser, name) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1500, height: 950, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(name + ' console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push(name + ' pageerror: ' + e.message));
  page.on('dialog', async (d) => { console.log(name, 'dialog:', d.message()); await d.dismiss(); });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.menu-screen');
  return page;
}
async function clickText(page, text, sel = 'button') {
  const ok = await page.evaluate((t, s) => {
    const el = [...document.querySelectorAll(s)].find((b) => b.textContent?.replace(/\s+/g, ' ').includes(t) && !b.disabled);
    if (!el) return false;
    el.click();
    return true;
  }, text, sel);
  if (!ok) throw new Error('No enabled ' + sel + ' with text: ' + text);
  return ok;
}

// ── 1. Manual + tutorial local por turnos ────────────────────────────────────
const browserT = await launch();
const t = await openPage(browserT, 'T');
await clickText(t, 'Manual de instrucciones');
await t.waitForSelector('.manual-modal');
const manualTabs = await t.$$eval('.manual-tab', (els) => els.map((e) => e.textContent.trim()));
console.log('Manual abierto, secciones:', manualTabs.length);
await t.screenshot({ path: '/tmp/zvz-manual.png' });
await clickText(t, 'Cerrar manual', '.manual-modal button');
await clickText(t, 'Batalla de ejemplo');
await t.waitForSelector('.tutorial-choice-modal');
await clickText(t, 'Por turnos', '.tutorial-choice');
await t.waitForSelector('.battle-screen');
await t.waitForSelector('.tutorial-panel');
console.log('Tutorial por turnos:', await t.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()));
await t.evaluate(() => [...document.querySelectorAll('.side-tab-btn')].find((b) => b.textContent?.includes('Unidades'))?.click());
await new Promise((r) => setTimeout(r, 200));
const cbox = await t.$eval('canvas.battle-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const rosterRow = await t.$('.battle-side .side-section .roster-row');
await rosterRow.click();
// Clic muy lejos (fuera del rango de movimiento del turno): debe recortarse al aro azul.
await t.mouse.click(cbox.x + 260, cbox.y, { button: 'right' });
await new Promise((r) => setTimeout(r, 250));
const plan1 = await t.$$eval('.plan-line', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
// Segundo clic en otra posición: debe sustituir la orden anterior, no acumular dos marcas.
await t.mouse.click(cbox.x - 150, cbox.y - 70, { button: 'right' });
await new Promise((r) => setTimeout(r, 250));
const plan2 = await t.$$eval('.plan-line', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
console.log('Orden 1:', plan1, '| tras segundo clic:', plan2, '| líneas:', plan2.length, '| pasos completados:', await t.$$eval('.tutorial-steps li.done', (els) => els.length));
if (plan2.length !== 1) throw new Error('Se acumularon órdenes de movimiento en lugar de sustituir la última');
if (plan1[0] === plan2[0]) throw new Error('La segunda orden no sustituyó a la primera');
const mobile = plan2[0].match(/→\s*([\d.]+),\s*([\d.]+)/);
if (mobile) {
  const tx = Number(mobile[1]), ty = Number(mobile[2]);
  const d = Math.hypot(tx - 5.7, ty - 10.6);
  console.log('Destino planificado:', tx, ty, 'distancia desde el tanque:', d.toFixed(2), 'm (máx 11.0 m)');
  if (d > 11.05) throw new Error('El destino planificado supera el rango de movimiento del turno');
}
await t.keyboard.press('Enter');
await t.waitForFunction(() => document.querySelector('.turn-pill')?.textContent.includes('Turno 2'), { timeout: 10000 });
console.log('Tras resolver turno 1:', await t.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()), '| tiempo:', await t.$eval('.bt-timer .timer', (e) => e.textContent.trim()), '| pasos:', await t.$$eval('.tutorial-steps li.done', (els) => els.length));
await t.screenshot({ path: '/tmp/zvz-tutorial-turns.png' });
await browserT.close();

// ── 2. PvP online por turnos ──────────────────────────────────────────────────
const browserA = await launch();
const browserB = await launch();
const a = await openPage(browserA, 'A');
const b = await openPage(browserB, 'B');
await clickText(a, 'Duelo PvP online');
await a.waitForSelector('.online-home');
const selectsA = await a.$$('.online-home select');
// Orden en el panel de creación: Modo, Mapa, Ritmo.
await selectsA[2].select('turns');
await clickText(a, 'Crear sala y entrar');
await a.waitForSelector('.online-room');
const code = await a.$eval('.room-code', (e) => e.textContent.trim());
console.log('Sala por turnos creada:', code, '| cabecera:', await a.$eval('.brand span', (e) => e.textContent.trim()));
await clickText(b, 'Duelo PvP online');
await b.waitForSelector('.online-home');
await b.type('input[placeholder="ABCD"]', code);
await clickText(b, 'Unirse y entrar');
await b.waitForSelector('.online-room');
await clickText(a, 'Guardar equipo');
await new Promise((r) => setTimeout(r, 300));
await clickText(a, 'Listo');
await clickText(b, 'Guardar equipo');
await new Promise((r) => setTimeout(r, 400));
await clickText(b, 'Listo');
await Promise.all([a.waitForSelector('.battle-screen', { timeout: 10000 }), b.waitForSelector('.battle-screen', { timeout: 10000 })]);
console.log('Online por turnos · ronda inicial:', await a.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()));
// A envía primero: debe quedar esperando al rival.
await a.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 350));
console.log('A tras enviar primero:', await a.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()), '| B ve:', await b.$eval('.turn-banner', (e) => e.textContent.trim()).catch(() => '(sin banner)'));
await b.keyboard.press('Enter');
await Promise.all([
  a.waitForFunction(() => document.querySelector('.turn-pill')?.textContent.includes('Turno 2'), { timeout: 10000 }),
  b.waitForFunction(() => document.querySelector('.turn-pill')?.textContent.includes('Turno 2'), { timeout: 10000 }),
]);
const timer = async (p) => p.$eval('.bt-timer .timer', (e) => e.textContent.trim());
console.log('Tras ronda 1 · A:', await a.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()), await timer(a), '| B:', await b.$eval('.turn-pill', (e) => e.textContent.replace(/\s+/g, ' ').trim()), await timer(b));
await a.screenshot({ path: '/tmp/zvz-online-turns-a.png' });
await b.screenshot({ path: '/tmp/zvz-online-turns-b.png' });
console.log('Errores de consola:', errors.length);
if (errors.length) console.log(errors.slice(0, 8));
await browserA.close();
await browserB.close();
if (errors.length) process.exitCode = 1;
