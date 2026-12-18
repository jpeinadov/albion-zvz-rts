import puppeteer from 'puppeteer-core';

const URL = process.env.E2E_URL || 'http://127.0.0.1:8877';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1600,1000', '--disable-background-timer-throttling'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('.menu-screen', { timeout: 15000 });
await page.screenshot({ path: '/tmp/zvz-menu.png' });
const buttons = await page.$$eval('button', (els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80)));
console.log('menu buttons:', buttons.slice(0, 6));
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Preparar batalla'));
  btn?.click();
});
await page.waitForSelector('.lobby-screen', { timeout: 10000 });
await page.screenshot({ path: '/tmp/zvz-lobby.png' });
console.log('lobby cards:', (await page.$$('.roster-card')).length, 'editor buttons:', (await page.$$('.roster-card button')).length);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Iniciar batalla'));
  btn?.click();
});
await page.waitForSelector('.battle-screen', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: '/tmp/zvz-battle.png' });
const canvas = await page.$eval('canvas.battle-canvas', (c) => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight }));
console.log('canvas:', canvas);
const summaryRows = await page.$$eval('.sum-row', (els) => els.length);
await page.evaluate(() => [...document.querySelectorAll('.side-tab-btn')].find((b) => b.textContent?.includes('Unidades'))?.click());
await new Promise((r) => setTimeout(r, 200));
const roster = await page.$$eval('.roster-row', (els) => els.length);
const abilities = await page.$$eval('.ability-btn', (els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 30)));
console.log('summary rows:', summaryRows, 'roster rows:', roster, 'abilities:', abilities);
await new Promise((r) => setTimeout(r, 6000));
await page.screenshot({ path: '/tmp/zvz-battle2.png' });
const score = await page.$$eval('.team-bar-info', (els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim()));
console.log('score after 8s:', score);
console.log('errors:', errors.slice(0, 20));
await browser.close();
