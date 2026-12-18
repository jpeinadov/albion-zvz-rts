import puppeteer from 'puppeteer-core';

const URL = process.env.E2E_URL || 'http://127.0.0.1:8877';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1500,950'],
  });
}
const browserA = await launch();
const browserB = await launch();
const errors = [];

async function newPage(browser, name) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1500, height: 950, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(name + ' console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push(name + ' pageerror: ' + e.message));
  page.on('dialog', async (d) => { console.log(name, 'dialog:', d.message()); await d.dismiss(); });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  return page;
}

async function clickText(page, text) {
  const ok = await page.evaluate((t) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent?.replace(/\s+/g, ' ').includes(t) && !b.disabled);
    if (!el) return false;
    el.click();
    return true;
  }, text);
  if (!ok) throw new Error('No enabled button with text: ' + text);
}

const a = await newPage(browserA, 'A');
const b = await newPage(browserB, 'B');
await clickText(a, 'Duelo PvP online');
await a.waitForSelector('.online-home');
await clickText(a, 'Crear sala y entrar');
await a.waitForSelector('.online-room');
const code = await a.$eval('.room-code', (e) => e.textContent.trim());
console.log('Sala creada:', code);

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
console.log('Ambos clientes han entrado en batalla.');

const timer = (p) => p.$eval('.bt-timer .timer', (e) => e.textContent.trim());
const scores = (p) => p.$$eval('.team-bar-info', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
const frameSec = async (p) => { const t = await timer(p); const [m, s] = t.split(':').map(Number); return m * 60 + s; };

await new Promise((r) => setTimeout(r, 1300));
const box = await a.$eval('canvas.battle-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await a.mouse.click(box.x, box.y, { button: 'right' });
await new Promise((r) => setTimeout(r, 300));
await a.keyboard.press('KeyE');
await new Promise((r) => setTimeout(r, 120));
await a.mouse.click(box.x + 140, box.y, { button: 'left' });

await a.waitForFunction(() => document.querySelector('.bt-timer .timer')?.textContent.trim() !== '0:00', { timeout: 20000 });
await b.waitForFunction(() => document.querySelector('.bt-timer .timer')?.textContent.trim() !== '0:00', { timeout: 20000 });
const ta = await frameSec(a), tb = await frameSec(b);
console.log('Tiempo A/B:', ta, tb, 'puntuaciones:', await scores(a), await scores(b));
if (Math.abs(ta - tb) > 3) throw new Error('Los relojes de los clientes están demasiado separados.');
await a.screenshot({ path: '/tmp/zvz-online-a.png' });
await b.screenshot({ path: '/tmp/zvz-online-b.png' });
console.log('Errores de consola:', errors.length);
if (errors.length) { console.log(errors.slice(0, 10)); process.exitCode = 1; }
await browserA.close();
await browserB.close();
