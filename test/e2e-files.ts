// End-to-end checks for file actions, versions and exports in headless Chromium.
//   node test/e2e-files.ts        (writes screenshots to out/)
import { chromium, type Page } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
execFileSync('node', [join(root, 'scripts/build.ts')], { stdio: 'ignore' });
await mkdir(join(root, 'out'), { recursive: true });
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  try { res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(await readFile(join(root, p === '/' ? 'index.html' : p))); }
  catch { res.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${(server.address() as { port: number }).port}`;

const results: [string, boolean, string?][] = [];
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push([name, true]); }
  catch (e) { results.push([name, false, (e as Error).message.split('\n').slice(0, 6).join('\n')]); }
}

const sg = (page: Page, fn: string) => page.evaluate(`(() => { const { store, canvas } = window.sg; ${fn} })()`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
// Force the download fallback (a native save picker would hang headless).
await ctx.addInitScript(() => { delete (window as any).showSaveFilePicker; });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(base + '/index.html');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => (window as any).sg?.ready);

const sample = await readFile(join(root, 'designs/sample-flow.json'), 'utf8');

await check('serialize → load → serialize round-trips', async () => {
  const [a, b] = await sg(page, `const a = store.serialize(); store.load(a); store.flush(); return [a, store.serialize()];`) as [string, string];
  assert.equal(b, a);
  assert.ok(JSON.parse(a).strokes.length > 0);
});

await check('Save downloads the design JSON, and it round-trips', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
  const text = await readFile(await dl.path(), 'utf8');
  assert.match(dl.suggestedFilename(), /\.json$/);
  const before = await sg(page, `return store.serialize();`);
  assert.equal(text, before);
});

await check('Cmd-V paste loads a design (and Cmd-Z undoes it)', async () => {
  const pasted = JSON.parse(sample); pasted.name = 'Pasted one';
  await page.evaluate((t) => {
    const dt = new DataTransfer(); dt.setData('text/plain', t);
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, JSON.stringify(pasted));
  assert.equal(await sg(page, `return store.doc.name;`), 'Pasted one');
  await page.keyboard.press('ControlOrMeta+z');
  assert.notEqual(await sg(page, `store.flush(); return store.doc.name;`), 'Pasted one');
});

await check('Paste dialog loads valid JSON', async () => {
  await page.click('[data-menu=file]');
  await page.click('[data-cmd=paste]');
  const d = JSON.parse(sample); d.name = 'From dialog';
  await page.fill('dialog.paste textarea', JSON.stringify(d));
  await page.click('dialog.paste button[value=load]');
  assert.equal(await sg(page, `return store.doc.name;`), 'From dialog');
  await page.locator('dialog.paste').waitFor({ state: 'detached', timeout: 2000 });
});

await check('Invalid file shows an error and keeps the current design', async () => {
  const before = await sg(page, `return store.serialize();`);
  await page.setInputFiles('[data-file]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"strokes":[{"anchors":[[1,2]]}]}') });
  await page.waitForSelector('dialog.error');
  assert.match(await page.textContent('dialog.error pre') ?? '', /at least 2 anchors/);
  await page.screenshot({ path: join(root, 'out/c-error-dialog.png') });
  await page.click('dialog.error button');
  assert.equal(await sg(page, `return store.serialize();`), before);
});

await check('Open file loads a valid design', async () => {
  const d = JSON.parse(sample); d.name = 'Opened file';
  await page.setInputFiles('[data-file]', { name: 'ok.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(d)) });
  await page.waitForFunction(() => (window as any).sg.store.doc.name === 'Opened file', null, { timeout: 3000 });
});

await check('Rename by clicking the name', async () => {
  await page.click('#doc-name');
  await page.fill('#doc-name input', 'Renamed idea');
  await page.keyboard.press('Enter');
  assert.equal(await sg(page, `return store.doc.name;`), 'Renamed idea');
  assert.equal((await page.textContent('#doc-name'))?.trim(), 'Renamed idea');
});

await check('Versions: save, switch (auto-snapshot), reopen', async () => {
  await page.click('[data-menu=versions]');
  await page.fill('.vp-save input', 'Idea A');
  await page.click('.vp-save button');
  assert.equal(await page.locator('.vp-item:has(.vp-name:text-is("Idea A"))').count(), 1);
  await page.screenshot({ path: join(root, 'out/c-versions.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } });
  await page.keyboard.press('Escape');
  // Change the design (load a different one), then reopen Idea A.
  const d = JSON.parse(sample); d.name = 'Idea B'; d.strokes = d.strokes.slice(0, 3);
  await sg(page, `store.load(${JSON.stringify(JSON.stringify(d))}, { keepHistory: true });`);
  await page.click('[data-menu=versions]');
  await page.click('.vp-item:has(.vp-name:text-is("Idea A")) .vp-acts [data-act=open]');
  assert.equal(await sg(page, `return store.doc.name;`), 'Renamed idea');
  const names = await page.evaluate(() => JSON.parse(localStorage.getItem('sg.versions')!).map((v: any) => v.name));
  assert.ok(names.some((n: string) => n.startsWith('Idea B')), `auto snapshot missing: ${names}`);
  // Re-opening a saved version must not create another snapshot.
  await page.click('[data-menu=versions]');
  await page.click('.vp-item:has(.vp-name:text-is("Idea A")) .vp-acts [data-act=open]');
  const n2 = await page.evaluate(() => JSON.parse(localStorage.getItem('sg.versions')!).length);
  assert.equal(n2, names.length);
});

await check('True-scale SVG export is valid and sized in inches', async () => {
  await page.click('[data-menu=export]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-cmd=svg]')]);
  const svg = await readFile(await dl.path(), 'utf8');
  const parsed = await page.evaluate((s) => {
    const doc = new DOMParser().parseFromString(s, 'image/svg+xml');
    const root = doc.documentElement;
    return { err: !!doc.querySelector('parsererror'), w: root.getAttribute('width'), paths: doc.querySelectorAll('path').length, text: root.textContent };
  }, svg);
  assert.equal(parsed.err, false);
  assert.match(parsed.w ?? '', /in$/);
  assert.ok(parsed.paths > 10);
  assert.match(parsed.text ?? '', /GLASS TYPES/);
});

for (const mode of ['schematic', 'realistic']) {
  await check(`PNG export (${mode}) is a real image`, async () => {
    await sg(page, `store.setUI({ mode: '${mode}' }); store.flush();`);
    await page.waitForTimeout(300);
    await page.click('[data-menu=export]');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-cmd=png]')]);
    const buf = await readFile(await dl.path());
    assert.equal(buf.subarray(1, 4).toString(), 'PNG');
    const stats = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const colors = new Set<string>();
      for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
        const d = g.getImageData(Math.floor((img.width * i) / 20), Math.floor((img.height * j) / 20), 1, 1).data;
        colors.add(`${d[0] >> 4},${d[1] >> 4},${d[2] >> 4}`);
      }
      return { w: img.width, h: img.height, colors: colors.size };
    }, buf.toString('base64'));
    assert.ok(stats.w > 1000 && stats.h > 2000, `size ${stats.w}x${stats.h}`);
    assert.ok(stats.colors >= 4, `only ${stats.colors} distinct colours — blank render?`);
    await (await import('node:fs/promises')).writeFile(join(root, `out/c-export-${mode}.png`), buf);
  });
}

await check('File menu screenshot', async () => {
  await sg(page, `store.setUI({ mode: 'schematic' });`);
  await page.click('[data-menu=file]');
  await page.screenshot({ path: join(root, 'out/c-topbar.png'), clip: { x: 0, y: 0, width: 1400, height: 300 } });
  await page.keyboard.press('Escape');
  await page.mouse.click(700, 600);
});

await browser.close();
server.close();
for (const [name, ok, msg] of results) console.log(`${ok ? '✔' : '✖'} ${name}${msg ? '\n    ' + msg.replace(/\n/g, '\n    ') : ''}`);
if (errors.length) console.log('page errors:\n' + errors.join('\n'));
const failed = results.filter((r) => !r[1]).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed || errors.length ? 1 : 0);
