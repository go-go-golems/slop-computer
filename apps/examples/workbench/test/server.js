/* A private slop server with this page on it, for the tests: started, signed in, pushed and mounted. Needs slop (SLOP_BIN).
     const site = await start({ app, url, models }); const { cx, p, f } = await site.open(browser); …; await site.stop();
   url is an OpenAI-compatible server and models what it offers, [{ id, name?, … }]. Without a url slop's own scripted
   model answers: "/tool run_js {…}" calls the tool. */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function start({ app, url, models = [], port = +(process.env.PORT || 18351), slop = process.env.SLOP_BIN || 'slop' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'));
  const list = models.map(m => ({ name: m.id, input: ['text'], reasoning: true, contextWindow: 32768, maxTokens: 8192, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, ...m }));
  let served = null;
  const stop = async () => { if (served) { served.kill(); await new Promise(r => served.exitCode !== null || served.signalCode ? r() : served.on('exit', r)); } fs.rmSync(dir, { recursive: true, force: true }); };
  try {
    fs.mkdirSync(dir + '/pi');
    fs.writeFileSync(dir + '/pi/models.json', JSON.stringify({ providers: { local: { baseUrl: url, api: 'openai-completions', apiKey: 'unused', models: list } } }));
    fs.writeFileSync(dir + '/pi/settings.json', JSON.stringify({ defaultProvider: 'local', defaultModel: list.length ? list[0].id : 'none' }));
    fs.writeFileSync(dir + '/server.yaml', JSON.stringify({ listen: `127.0.0.1:${port}`, data: dir + '/data', admin_emails: ['admin@example.com'], ...(url ? { llm: 'pi', pi: { agent_dir: dir + '/pi', local_providers: true } } : { llm: 'fake' }) }));
    const log = fs.openSync(dir + '/serve.log', 'w');
    served = spawn(slop, ['serve', '--local', '--config', dir + '/server.yaml'], { stdio: ['ignore', log, log] });
    served.on('error', () => {});
    for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { if (i > 100 || served.exitCode !== null || !served.pid) throw new Error(`slop did not start: ${fs.readFileSync(dir + '/serve.log', 'utf8') || slop}`); await wait(100); } }
    const env = { ...process.env, SLOP_SERVER: `http://slop.localhost:${port}`, SLOP_CREDENTIALS: dir + '/cred.json' }, cli = (...a) => execFileSync(slop, a, { env, stdio: 'pipe' });
    cli('auth', 'login', '--local', 'admin@example.com', '--server', env.SLOP_SERVER);
    cli('store', 'new', 'bench', '--type', 'workbench'); cli('push', app, '--store', 'bench');
    cli('policy', 'set', 'bench', 'sample', '@member', 'on'); cli('mount', 'set', JSON.parse(cli('server', 'hosts', '-o', 'json')).live[0], '/bench', 'bench');
  } catch (e) { await stop(); throw e; }
  const frame = async p => { for (let i = 0; i < 200; i++) { for (const f of p.frames()) if (await f.evaluate(() => !!window.PAGE).catch(() => false)) return f; await wait(100); } throw new Error('the page did not start'); };
  /* a new browser context each time, so nothing carries over */
  async function open(b, viewport = { width: 1500, height: 900 }) {
    const cx = await b.newContext({ viewport }), p = await cx.newPage();
    await p.goto(`http://apps.localhost:${port}/_site/login?return=/bench`);
    const mail = p.locator('input[type=email], input[name=email], input[type=text]').first(); await mail.fill('admin@example.com'); await mail.press('Enter');
    return { cx, p, f: await frame(p) };
  }
  return { open, frame, stop };
}
module.exports = { start };
