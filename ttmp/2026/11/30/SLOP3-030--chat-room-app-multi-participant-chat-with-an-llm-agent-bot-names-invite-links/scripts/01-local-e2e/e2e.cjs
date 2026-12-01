// SLOP3-030: two people join the chat through one invite (--uses 2), set names, talk, one asks @llm
// on the fake engine, both see the answer; a third browser is refused. Screenshots of both views.
// usage: NODE_PATH=<dir with playwright> node e2e.cjs <invite url> <shots dir>
'use strict';
const { chromium } = require('playwright');
const [invite, shots] = process.argv.slice(2);
const log = (...a) => console.log(...a);
const fail = (m) => { throw new Error(m); };

(async () => {
  const browser = await chromium.launch();
  const contexts = [];
  const errors = [];
  try {
    async function person(label, viewport) {
      const ctx = await browser.newContext({ viewport });
      contexts.push(ctx);
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
      page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message));
      await page.goto(invite);
      const app = page.frameLocator('iframe').first();
      return { label, ctx, page, app };
    }
    const texts = async (p) => (await p.app.locator('#list li').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
    const waitText = async (p, sel, re, ms = 15000) => {
      const t0 = Date.now();
      for (;;) {
        const all = await p.app.locator(sel).allTextContents();
        const hit = all.find((t) => re.test(t));
        if (hit) return hit;
        if (Date.now() - t0 > ms) fail(p.label + ': no ' + sel + ' matching ' + re + ' in ' + JSON.stringify(all));
        await p.page.waitForTimeout(100);
      }
    };
    async function join(p, name) {
      await p.app.locator('#nameinput').waitFor({ state: 'visible', timeout: 30000 });
      log(p.label + ': the name form is shown (' + (await p.app.locator('#nametitle').textContent()) + ')');
      await p.app.locator('#nameinput').fill(name);
      await p.app.locator('#nameform button.primary').click();
      await p.app.locator('#namedlg').waitFor({ state: 'hidden' });
      log(p.label + ': joined as ' + (await p.app.locator('#myname').textContent()));
    }
    async function say(p, text) {
      await p.app.locator('#input').fill(text);
      await p.app.locator('#input').press('Enter');
    }

    const bea = await person('bea', { width: 1100, height: 760 });
    await join(bea, 'Bea');
    const cy = await person('cy', { width: 390, height: 760 });   // a phone width
    // Cy tries the name Bea first: it is taken.
    await cy.app.locator('#nameinput').waitFor({ state: 'visible', timeout: 30000 });
    await cy.app.locator('#nameinput').fill('bea');
    await cy.app.locator('#nameform button.primary').click();
    log('cy: tries "bea": ' + (await waitText(cy, '#nameerr', /taken/)));
    await cy.app.locator('#nameinput').fill('Cy');
    await cy.app.locator('#nameform button.primary').click();
    await cy.app.locator('#namedlg').waitFor({ state: 'hidden' });
    log('cy: joined as ' + (await cy.app.locator('#myname').textContent()));

    await say(bea, 'Hi Cy, welcome!');
    await waitText(cy, '#list li', /Bea.*Hi Cy, welcome!/);
    log('cy sees bea\'s message live');
    await say(cy, 'Thanks! Shall we ask the bot?');
    await waitText(bea, '#list li', /Cy.*Thanks! Shall we ask the bot\?/);
    log('bea sees cy\'s message live');

    const t0 = Date.now();
    await say(bea, '@llm hello');
    const pending = await waitText(cy, '#list li.llm', /asked by Bea/);
    log('cy sees the bot reply appear after ' + (Date.now() - t0) + ' ms: ' + pending.replace(/\s+/g, ' '));
    const doneB = await waitText(bea, '#list li.llm.done', /echo: Bea: @llm hello/);
    const doneC = await waitText(cy, '#list li.llm.done', /echo: Bea: @llm hello/);
    log('bea sees the answer: ' + doneB.replace(/\s+/g, ' '));
    log('cy sees the answer:  ' + doneC.replace(/\s+/g, ' '));
    log('answered in both views after ' + (Date.now() - t0) + ' ms');

    // Cy renames; her earlier message shows the new name.
    await cy.app.locator('#namechip').click();
    await cy.app.locator('#nameinput').fill('Cyrus');
    await cy.app.locator('#nameform button.primary').click();
    await cy.app.locator('#namedlg').waitFor({ state: 'hidden' });
    await waitText(bea, '#list li', /Cyrus.*Thanks! Shall we ask the bot\?/);
    log('bea sees cy\'s old message under her new name, Cyrus');

    // A multi-line message with Shift+Enter
    await cy.app.locator('#input').fill('line one');
    await cy.app.locator('#input').press('Shift+Enter');
    await cy.app.locator('#input').type('line two');
    await cy.app.locator('#input').press('Enter');
    await waitText(bea, '#list li .text', /line one\nline two/);
    log('Shift+Enter keeps a newline');

    await bea.page.waitForTimeout(300);
    log('bea\'s list: ' + JSON.stringify(await texts(bea)));
    log('cy\'s list:  ' + JSON.stringify(await texts(cy)));
    await bea.page.screenshot({ path: shots + '/01-bea-desktop.png' });
    await cy.page.screenshot({ path: shots + '/02-cy-phone.png' });
    log('screenshots: ' + shots + '/01-bea-desktop.png, ' + shots + '/02-cy-phone.png');

    // A third person: the invite is used up.
    const dee = await browser.newContext({ viewport: { width: 800, height: 500 } });
    contexts.push(dee);
    const dp = await dee.newPage();
    await dp.goto(invite);
    await dp.getByText(/expired, was used up or was revoked/).waitFor({ timeout: 15000 });
    log('a third browser: "' + (await dp.getByText(/expired, was used up or was revoked/).textContent()).trim() + '"');
    await dp.screenshot({ path: shots + '/03-third-person-refused.png' });

    if (errors.length) log('page errors:\n  ' + errors.join('\n  '));
    else log('no page errors');
    log('E2E OK');
  } catch (e) {
    console.log('E2E FAILED: ' + (e && e.stack || e));
    if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
    process.exitCode = 1;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    await browser.close();
  }
})();
