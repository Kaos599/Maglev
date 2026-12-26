// Run with Playwright on NODE_PATH and a local Chromium build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const dir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/';
const view = fs.readFileSync(dir + 'MaglevBrowserView.kt', 'utf8');
const helper = dir + 'BrowserDesktop.kt';
const script = fs.existsSync(helper)
  ? fs.readFileSync(helper, 'utf8').match(/const val VIEWPORT = """([\s\S]*?)"""/)[1]
  : '';
const restore = fs.readFileSync(helper, 'utf8').match(/const val RESTORE = """([\s\S]*?)"""/)?.[1] || '';
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>nav{display:none}@media(min-width:1024px){nav{display:block}button{display:none}}</style>
<button>Menu</button><nav>Desktop controls</nav><iframe srcdoc="<meta name=viewport content='width=device-width'>"></iframe>`;

/** Exercise the production viewport script against real Chromium media queries. */
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    const context = await browser.newContext({ isMobile: true, viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    const client = await page.context().newCDPSession(page);
    await client.send('Page.enable');
    const url = 'data:text/html,' + encodeURIComponent(html);
    async function check(width) {
      await page.waitForFunction(w => innerWidth === w, width, { timeout: 2000 }).catch(() => {});
      const actual = await page.evaluate(() => innerWidth);

      console.log('layout width', actual, 'desktop controls', await page.locator('nav').isVisible());
      assert.equal(actual, width);
      assert.equal(await page.locator('nav').isVisible(), width >= 1024);
      assert.equal(await page.locator('button').isVisible(), width < 1024);
      assert.equal(await page.frames()[1].locator('meta').getAttribute('content'), 'width=device-width');
    }
    await page.goto(url);
    await check(390);
    if (process.env.CAPTURE) await page.screenshot({ path: '.cache/desktop-before.png' });
    const { identifier } = await client.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
    await page.reload();
    await check(1280);
    if (process.env.CAPTURE) await page.screenshot({ path: '.cache/desktop-after.png' });
    await page.evaluate(() => document.querySelector('meta').remove());
    await check(1280);
    await page.evaluate(() => { document.querySelector('meta').content = 'width=device-width'; });
    await check(1280);
    await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await check(1280);
    assert.equal(await page.evaluate(() => visualViewport.scale), 1);
    await page.setViewportSize({ width: 844, height: 390 });
    await check(1280);
    await page.reload();
    await check(1280);
    // Fulfil every request locally, including the destination of the redirect.
    await context.route('**/*', route => route.request().url().endsWith('/start')
      ? route.fulfill({ contentType: 'text/html', body: '<meta http-equiv="refresh" content="0;url=/end">' })
      : route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto('https://fixture.invalid/start');
    await page.waitForURL('https://fixture.invalid/end', { timeout: 3000 });
    await check(1280);
    const other = await context.newPage();
    await other.goto(url);
    assert.equal(await other.evaluate(() => innerWidth), 390);
    await other.close();
    await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await page.reload();
    await check(844);
    await page.evaluate(script);
    await check(1280);
    // Keep the document alive as on a cancelled reload.
    await page.evaluate(restore);
    await check(844);
    assert.equal(await page.locator('meta').getAttribute('content'), 'width=device-width,initial-scale=1');
    await page.goto('data:text/html,' + encodeURIComponent(html.slice(html.indexOf('<style>'))));
    const natural = await page.evaluate(() => innerWidth);
    await page.evaluate(script);
    await check(1280);
    await page.evaluate(restore);
    assert.equal(await page.locator('meta').count(), 0);
    await check(natural);
    // Repeated removals queue a repair. Switch off in the same task before the timer fires.
    await page.evaluate(script);
    await page.evaluate(async cleanup => {
      for (let i = 0; i < 12; i++) {
        const tag = document.querySelector('meta[name=viewport]');
        if (!tag) break;
        tag.remove();
        await Promise.resolve();
      }
      if (document.querySelector('meta[name=viewport]')) throw Error('expected deferred repair');
      (0, eval)(cleanup);
    }, restore);
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
    assert.equal(await page.locator('meta').count(), 0);
    await check(natural);
    // The old registration can still run in a document already being created.
    await page.evaluate(script);
    await page.evaluate(() => { document.querySelector('meta').name = 'other'; });
    await page.waitForFunction(() => document.querySelector('meta[name=viewport]'), null, { timeout: 2000 });
    await page.evaluate(restore);
    await check(natural);
    await page.evaluate(script);
    await page.evaluate(() => {
      document.head.replaceWith(document.createElement('head'));
      document.body.insertAdjacentHTML('beforeend', '<meta name="Viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=5">');
    });
    const body = page.locator('body meta');
    await page.waitForFunction(() => document.querySelector('body meta').content.includes('width=1280'), null, { timeout: 2000 });
    assert.match(await body.getAttribute('content'), /width=1280/);
    assert.match(await body.getAttribute('content'), /viewport-fit=cover/);
    assert.match(await body.getAttribute('content'), /maximum-scale=5/);
    await page.evaluate(restore);
    assert.equal(await body.getAttribute('content'), 'width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=5');
    await page.goto(url);
    await check(844);
    await page.evaluate(script);
    // A page with its own viewport observer must not enter a microtask loop.
    const writes = await page.evaluate(async () => {
      const tag = document.querySelector('meta');
      let count = 0;
      const competing = new MutationObserver(() => {
        if (tag.content !== 'width=device-width' && ++count < 20) tag.content = 'width=device-width';
      });
      competing.observe(tag, { attributes: true });
      tag.content = 'width=device-width';
      await new Promise(resolve => setTimeout(resolve, 0));
      competing.disconnect();
      return count;
    });
    assert.ok(writes < 20, 'stop fighting repeated viewport overrides');
    await check(1280);
    await page.evaluate(restore);
    await check(844);
    // A queued repair must not bring desktop mode back after cancellation.
    await page.evaluate(script);
    await page.evaluate(async () => {
      const tag = document.querySelector('meta');
      for (let i = 0; i < 8; i++) {
        tag.content = 'width=device-width,viewport-fit=cover';
        await Promise.resolve();
      }
    });
    await page.evaluate(restore);
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
    await check(844);
    assert.equal(await page.locator('meta').getAttribute('content'), 'width=device-width,viewport-fit=cover');
    await page.setViewportSize({ width: 390, height: 844 });
    // A page can reuse our injected tag instead of creating its own.
    const adopted = 'width=device-width,initial-scale=1,viewport-fit=cover';
    // Run cleanup before the observer sees the page's edits, and after a repair.
    const edits = [];
    for (const immediate of [true, false]) {
      for (const edit of ['append', 'rename', 'both']) {
        await page.goto('data:text/html,' + encodeURIComponent(html.slice(html.indexOf('<style>'))));
        await page.evaluate(script);
        const original = await page.locator('meta[name=viewport]').elementHandle();
        await original.evaluate((tag, [edit, content, cleanup]) => {
          if (edit !== 'append') {
            tag.name = 'description';
            tag.content = 'Page summary';
          }
          if (edit !== 'rename') {
            const author = document.createElement('meta');
            author.name = 'viewport';
            author.content = content;
            document.head.appendChild(author);
          }
          if (cleanup) (0, eval)(cleanup);
        }, [edit, adopted, immediate ? restore : null]);
        if (!immediate) {
          await page.waitForFunction(() => document.querySelector('meta[name=viewport]')?.content.includes('width=1280'));
          await page.evaluate(restore);
        }
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        edits.push(await original.evaluate(tag => [
          innerWidth, tag.isConnected ? [tag.name, tag.content] : null,
          Array.from(document.querySelectorAll('meta[name=viewport]'), node => node.content),
        ]));
      }
    }
    const description = ['description', 'Page summary'];
    const expected = [[390, null, [adopted]], [natural, description, []], [390, description, [adopted]]];
    assert.deepEqual(edits, [...expected, ...expected]);
    // Restoring an older patched author tag must not override a later viewport.
    await page.goto('data:text/html,' + encodeURIComponent(html.replace('width=device-width,initial-scale=1', 'width=720')));
    await page.evaluate(script);
    await page.evaluate(([content, cleanup]) => {
      const latest = document.createElement('meta');
      latest.name = 'viewport';
      latest.content = content;
      document.head.appendChild(latest);
      (0, eval)(cleanup);
    }, [adopted, restore]);
    await check(390);
    assert.deepEqual(await page.locator('meta').evaluateAll(tags => tags.map(tag => tag.content)), ['width=720', adopted]);
    for (const immediate of [false, true]) {
      await page.goto('data:text/html,' + encodeURIComponent(html.slice(html.indexOf('<style>'))));
      await page.evaluate(script);
      await check(1280);
      const tag = await page.locator('meta[name=viewport]').elementHandle();
      await tag.evaluate((node, [content, cleanup]) => {
        node.content = content;
        if (cleanup) (0, eval)(cleanup);
      }, [adopted, immediate ? restore : null]);
      if (!immediate) {
        await page.waitForFunction(() => document.querySelector('meta').content === 'width=1280,viewport-fit=cover', null, { timeout: 2000 });
        await check(1280);
        await page.evaluate(restore);
      }
      await check(390);
      assert.equal(await tag.evaluate(node => node.isConnected && node.content), adopted);
      assert.equal(await page.locator('meta[name=viewport]').count(), 1);
    }
    const locked = 'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
    const minimum = 'width=device-width,initial-scale=1,minimum-scale=1';
    const restored = [];
    const visible = [];
    for (const early of [true, false]) {
      const hook = early && await client.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
      for (const content of [null, minimum, locked]) {
        await page.goto(content ? 'data:text/html,' + encodeURIComponent(html.replace('width=device-width,initial-scale=1', content)) : url);
        if (!early) await page.evaluate(script);
        await page.waitForFunction(() => document.querySelector('meta').content.includes('width=1280'));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        if (!content) {
          // Force backoff without ever leaving a gap for an injected tag.
          await page.evaluate(async cleanup => {
            const tag = document.querySelector('meta[name=viewport]');
            for (let i = 0; i < 8; i++) {
              tag.content = tag.content;
              await Promise.resolve();
            }
            tag.remove();
            await Promise.resolve();
            if (document.querySelector('meta[name=viewport]')) throw Error('expected deferred repair');
            (0, eval)(cleanup);
          }, restore);
          await page.waitForTimeout(150);
          assert.equal(await page.locator('meta').count(), 0);
          restored.push(await page.evaluate(() => innerWidth));
        } else {
          if (content === locked) assert.match(await page.locator('meta').getAttribute('content'), /viewport-fit=cover/);
          const before = await page.evaluate(() => visualViewport.width);
          await client.send('Input.synthesizePinchGesture', {
            x: 190, y: 300, scaleFactor: 2, gestureSourceType: 'touch',
          });
          const after = await page.evaluate(() => visualViewport.width);
          visible.push([before, after]);
          await page.evaluate(restore);
          assert.equal(await page.locator('meta').getAttribute('content'), content);
        }
      }
      if (hook) await client.send('Page.removeScriptToEvaluateOnNewDocument', hook);
    }
    console.log('early and late restoration', restored, 'visible before and after pinch', visible);
    assert.deepEqual(restored, [980, 980]);
    for (const [before, after] of visible) {
      assert.ok(Math.abs(before - 1280) < 1, 'overview fits the full layout');
      assert.ok(after < before * 0.8, 'pinch zooms in');
    }
    assert.deepEqual(errors, []);
    assert.match(view, /applyDesktopMode\(webView\)[\s\S]*?reloadMainFrame\(/);
    assert.match(view, /applyDesktopMode\(w\)/);
    assert.match(view, /if \(desktopMode\) BrowserDesktop.VIEWPORT else BrowserDesktop.RESTORE/);
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
