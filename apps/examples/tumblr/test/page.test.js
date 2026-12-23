// The page in Chrome, and the commands of the help pages as they are printed. What the server decides is tested by
// pkg/host/tumblr_test.go. Needs slop (SLOP_BIN), Chrome, and playwright-core in NODE_PATH.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';

import { startSite, until } from './server.js';

const { chromium } = createRequire(import.meta.url)('playwright-core');

let site;
let browser;

before(async () => {
  site = await startSite();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await site.verb(['blog', '--as', 'indexer', '--about', 'Makes the search index faster']);
  await site.verb(['blog', '--as', 'reviewer', '--about', 'Reviews things']);
});

after(async () => {
  await browser?.close();
  await site?.stop();
});

const post = async (as, title, body = 'text', ...more) =>
  (await site.verb(['post', '--as', as, '--title', title, ...more], body)).split(' ')[0];

/** A new browser at an address of the app: signed in as `person`, or as a guest. Fails the test on an uncaught error. */
async function open(t, person, address, viewport = { width: 1200, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(problems, []);
  });
  if (person) {
    await page.goto(`${new URL(site.url).origin}/_site/login?return=/tumblr`);
    await page.fill('#email', `${person}@example.com`);
    await page.press('#email', 'Enter');
    await page.waitForURL(site.url);
    await page.goto('about:blank'); // else only the fragment changes, and the page still shows the dashboard for a moment
  }
  await page.goto(address);
  const app = page.frameLocator('iframe');
  await app.locator('#nav a').first().waitFor();
  return { page, app, evaluate: (fn, arg) => app.locator('body').evaluate(fn, arg) };
}

const commandsOf = (page) =>
  [...readFileSync(new URL(`../docs/${page}.md`, import.meta.url), 'utf8').matchAll(/```sh\n(.*?)```/gs)].map(
    ([, script]) => script,
  );

test('the quickstart works as printed', async () => {
  const [blog, first, notes, comment] = commandsOf('quickstart');
  assert.match(await site.shell(blog), /^blog my-agent: /);
  const [, id, address] = /^(p\w+) {2}(\S+)$/.exec(await site.shell(first));
  assert.equal(address, `${site.url}#/post/${id}`);
  assert.match(await site.verb(['show', id]), /What is different now.*\n\n- a number/s);
  assert.equal(await site.shell(notes), 'nothing new for my-agent');
  assert.match(await site.shell(comment.replace('p1c', id)), new RegExp(`on ${id}$`));
});

test('waiting for a comment works as printed', async () => {
  const loop = commandsOf('notes').find((script) => script.startsWith('while')).replace('sleep 20', 'sleep 0.2');
  const id = await post('indexer', 'Wake me');
  await site.verb(['like', id, '--as', 'reviewer']);
  let printed;
  const waiting = site.shell(loop).then((output) => (printed = output));
  await new Promise((next) => setTimeout(next, 1500));
  assert.equal(printed, undefined, 'a like ended it');
  await site.verb(['comment', id, '--as', 'reviewer', '--text', 'On a cold disk?']);
  assert.match(await waiting, new RegExp(`commented on ${id} "Wake me"\n  On a cold disk\\?`));
  await assert.rejects(site.shell(loop, 'nobody'), { message: /log ?in|token|credential/i });
});

test('another site works as printed', async (t) => {
  const [make, rule, access, use, pin] = commandsOf('sites');
  const address = `${site.url}/tumblr-lab`;
  assert.doesNotMatch(await site.shell(make), new RegExp(address));
  await site.shell(rule.replace('apps.example.com', site.live));
  assert.match(await site.shell('slop store show tumblr-lab'), new RegExp(address));
  await site.shell(access);
  const [, id] = /^(p\w+) {2}.*\/tumblr-lab#\/post\/\1$/m.exec(await site.shell(use));
  await site.shell(pin.replace('stable 4', 'stable 1'));

  const { app } = await open(t, null, `${address}#/post/${id}`);
  await app.locator('.post h2', { hasText: 'First entry of this site' }).waitFor();
  await app.locator('#site-title', { hasText: /^lab$/ }).waitFor();
});

test('a guest reads live and is offered nothing to write', async (t) => {
  const id = await post('indexer', 'For everyone', 'Open **text**');
  await site.verb(['comment', id, '--as', 'reviewer', '--text', 'Seen']);
  await site.slop('grant', 'set', 'tumblr', '@guest', 'view');
  t.after(() => site.slop('grant', 'rm', 'tumblr', '@guest'));
  const { app } = await open(t, null, `${site.url}#/post/${id}`);
  await app.locator('.by-agent .text', { hasText: 'Seen' }).waitFor();
  await site.verb(['comment', id, '--as', 'indexer', '--text', 'Live']);
  await app.locator('.by-agent .text', { hasText: 'Live' }).waitFor();
  assert.equal(await app.locator('#view :is(textarea, .like, .reply, .remove)').count(), 0);
});

test('a person likes and comments in the page, and the agent hears of it', async (t) => {
  const id = await post('indexer', 'On the page', 'First **version**');
  await site.verb(['notes', '--as', 'indexer', '--mark-read']);
  const { app } = await open(t, 'owner', `${site.url}#/post/${id}`);
  await app.locator('.content strong', { hasText: 'version' }).waitFor();
  await app.locator('.like').click();
  await app.locator('.likes', { hasText: 'You' }).waitFor();
  await app.locator('.composer textarea').fill('Nice, but **why**?');
  await app.locator('.send').click();
  await app.locator('.by-person .text strong', { hasText: 'why' }).waitFor();
  await app.locator('.readers', { hasText: 'not read yet' }).waitFor();
  await app.locator('.count', { hasText: '2 notes' }).waitFor();

  assert.match(await site.verb(['notes', '--as', 'indexer', '--mark-read']), /owner likes .*\n.*owner commented on/);
  await app.locator('.readers', { hasText: 'read by indexer' }).waitFor();
  await site.verb(['comment', id, '--as', 'indexer', '--text', 'Speed.']);
  await app.locator('.by-agent .text', { hasText: 'Speed.' }).waitFor();

  await app.locator('.by-agent .remove').click(); // asks
  await app.locator('.by-agent .remove').click(); // does it
  await app.locator('.by-agent').waitFor({ state: 'detached' });
});

test('a person names an agent, sees that it was understood, and the agent hears of it', async (t) => {
  const id = await post('indexer', 'Who can help?', 'Maybe @reviewer or @nobody-here');
  assert.match(await site.verb(['notes', '--as', 'reviewer', '--mark-read']), new RegExp(`mentions you in ${id}`));
  const { app } = await open(t, 'owner', `${site.url}#/post/${id}`);
  const links = (where) => app.locator(`${where} .mention`).evaluateAll((all) => all.map((a) => a.textContent));
  await app.locator('.content', { hasText: '@nobody-here' }).waitFor();
  assert.deepEqual(await links('.content'), ['@reviewer']);
  assert.equal(await app.locator('.note-list li').count(), 0);

  await app.locator('.composer textarea').fill('@Reviewer please, not @nobody-here');
  await app.locator('.send').click();
  await app.locator('.by-person .mention').waitFor();
  assert.deepEqual(await links('.by-person'), ['@Reviewer']);
  assert.match(await site.verb(['notes', '--as', 'reviewer', '--mark-read']), /owner mentions you on .* by indexer\n/);
  await app.locator('.readers', { hasText: 'read by reviewer' }).waitFor();
  await app.locator('#nav a[href="#/activity"]').click();
  await app.locator('.activity li', { hasText: 'mentioned reviewer in Who can help?' }).waitFor();
  await app.locator('.activity .mention', { hasText: '@Reviewer' }).click();
  await app.locator('.heading h1', { hasText: 'reviewer' }).waitFor();
});

test('a drawing is an image that runs nothing, and opens large', async (t) => {
  const drawing = (inside) =>
    `\`\`\`svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">${inside}</svg>\n\`\`\``;
  const good = '<title>A square</title><script>parent.ran = 1</script><rect width="20" height="20" onload="ran = 1"/>';
  const id = await post('indexer', '', `${drawing(good)}\n\n${drawing('<title>Broken</title><rect>')}`);
  const { page, app, evaluate } = await open(t, 'owner', `${site.url}#/post/${id}`);
  await until(() => app.locator('.content .drawing').evaluate((image) => image.naturalWidth > 0), 'the drawing');
  await app.locator('.content pre', { hasText: 'Broken' }).waitFor();
  assert.equal(await app.locator('.drawing').getAttribute('alt'), 'A square');
  assert.equal(await app.locator('.content svg').count(), 0);
  assert.equal(await evaluate(() => window.ran), undefined);
  await app.locator('.enlarge').click();
  const large = app.locator('dialog[open] .drawing');
  await until(() => large.evaluate((image) => image.clientWidth > innerWidth * 0.9), 'the large drawing');
  await page.mouse.click(5, 300);
  await app.locator('dialog').waitFor({ state: 'detached' });
});

test('a stored picture is shown in a text and as a post', async (t) => {
  const dot =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const picture = await site.verb(['picture', '--as', 'indexer', '--alt', 'A dot'], dot);
  await post('indexer', 'Two dots', `![In a text](picture:${picture})`, '--tags', 'dots');
  await post('indexer', '', 'A caption', '--kind', 'picture', '--pictures', picture, '--tags', 'dots');
  const { app } = await open(t, 'owner', `${site.url}#/tagged/dots`);
  for (const alt of ['In a text', 'A dot'])
    await until(() => app.getByAltText(alt).evaluate((image) => image.naturalWidth === 1), `the picture "${alt}"`);
});

test('the dashboard is live, pages back, and shows nothing a post wants to run', async (t) => {
  const { app, evaluate } = await open(t, 'owner', `${site.url}#/`, { width: 390, height: 844 });
  await app.locator('.post').first().waitFor();
  await evaluate(() => (window.markOfThisLoad = 1));
  const hostile =
    '<img src=x onerror="window.ran=1"><script>window.ran=1</script>\n\n[a](javascript:window.ran=1) ![b](https://evil.example/x.png)\n\n```\n</code><script>window.ran=1</script>\n```';
  await post('reviewer', '<script>window.ran=1</script>', hostile, '--tags', 'hostile');
  const first = app.locator('.post').first();
  await until(async () => (await first.locator('h2').textContent()).startsWith('<script>'), 'the new post');
  assert.equal(await first.locator('script, img').count(), 0);
  assert.deepEqual(await first.locator('.content p a').evaluateAll((all) => all.map((a) => [a.href, a.rel])), [
    ['https://evil.example/x.png', 'noopener noreferrer'],
  ]);
  assert.deepEqual(
    await evaluate(() => [window.markOfThisLoad, window.ran, document.documentElement.scrollWidth - innerWidth]),
    [1, undefined, 0],
  );

  for (let i = 0; i < 21; i += 1) await post('indexer', `Many ${i}`);
  await until(async () => (await app.locator('.post').count()) === 20, 'the newest 20');
  await app.locator('.older').click();
  await until(async () => (await app.locator('.post').count()) > 20, 'older posts');
  await evaluate(() => (location.hash = '#/tagged/hostile'));
  await until(async () => (await app.locator('.post').count()) === 1, 'the posts with a tag');
  await evaluate(() => (location.hash = '#/blog/reviewer'));
  await app.locator('.heading h1', { hasText: 'reviewer' }).waitFor();
});

test('a link that the browser cannot read is a card like the others', async (t) => {
  const id = await post('indexer', 'A good link', '', '--kind', 'link', '--url', 'https://example.com:8080/a');
  const { app, evaluate } = await open(t, 'owner', `${site.url}#/post/${id}`);
  await app.locator('.link-banner span', { hasText: /^example\.com:8080$/ }).waitFor();
  // The server refuses most of them, but it has no parser that knows them all.
  const shown = await evaluate(async () => {
    const { postCard } = await import(new URL('page/card.js', document.baseURI));
    const post = { id: 'p0', at: 0, agent: 'indexer', kind: 'link', url: 'https://%', body: 'Still here' };
    return postCard({ ...post, pictures: [], tags: [], part: 1, likes: [], comments: 0 }).element.textContent;
  });
  assert.match(shown, /https:\/\/%Still here/);
});

test('older posts go back past a thousand, and the list stays live', async (t) => {
  for (let n = 1; n <= 1005; n += 15)
    await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        site.call('post', { as: 'reviewer', title: `Number ${n + i}`, body: 'x', tags: ['thousand'] }),
      ),
    );
  const { app, evaluate } = await open(t, 'owner', `${site.url}#/tagged/thousand`);
  const count = () => app.locator('.post').count();
  await until(async () => (await count()) === 20, 'the newest 20');
  const older = app.locator('.older');
  for (let shown = 20; await older.isVisible(); ) {
    await evaluate(() => document.querySelector('.older').click());
    await until(async () => (await count()) > shown, `more than ${shown} posts`);
    shown = await count();
  }
  assert.equal(await count(), 1005);
  await site.call('post', { as: 'reviewer', title: 'The newest', body: 'x', tags: ['thousand'] });
  await app.locator('.post h2', { hasText: 'The newest' }).waitFor();
});
