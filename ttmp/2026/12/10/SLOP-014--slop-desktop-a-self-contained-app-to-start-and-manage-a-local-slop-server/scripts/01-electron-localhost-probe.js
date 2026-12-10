// 01-electron-localhost-probe.js: does Electron (Chromium) reach a slop
// server on *.localhost names, including wildcard sandbox names, and do
// main-host session cookies work there?
//
// Usage (server started separately on PORT, with --local):
//   electron 01-electron-localhost-probe.js 18399
const { app, BrowserWindow } = require('electron');

const port = process.argv[process.argv.length - 1];
const main = `http://slop.localhost:${port}`;

async function load(win, url) {
  try {
    await win.loadURL(url);
    const body = await win.webContents.executeJavaScript(
      'document.body ? document.body.innerText.slice(0, 80) : ""');
    return { url, ok: true, body };
  } catch (e) {
    return { url, ok: false, error: String(e.message || e) };
  }
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  const out = [];
  out.push(await load(win, `${main}/readyz`));
  out.push(await load(win, `http://apps.localhost:${port}/`));
  out.push(await load(win,
    `http://s0123456789abcdef0123.sbx.localhost:${port}/`));
  // Session cookie on the main host: sign in through the local form,
  // then ask /auth/session from the same origin.
  await load(win, `${main}/auth/login`);
  const session = await win.webContents.executeJavaScript(`
    (async () => {
      const f = new URLSearchParams({email: 'admin@example.com',
        name: 'admin', return: '/'});
      await fetch('/auth/local', {method: 'POST', body: f});
      const r = await fetch('/auth/session');
      const j = await r.json();
      return {signedIn: j.signedIn, role: j.person && j.person.role};
    })()`);
  out.push({ url: `${main}/auth/session`, session });
  console.log(JSON.stringify(out, null, 2));
  app.quit();
});
