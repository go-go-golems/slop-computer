#!/usr/bin/env node
// net.mjs DIR PORT: the box's only ways out, as unix sockets in DIR.
//
// The box has its own network namespace (bwrap --unshare-net): loopback and
// nothing else. Round 4's agent, on the host's network, probed the host's own
// services and opened public SSH tunnels. Now:
//
//   DIR/slop.sock   pipes to 127.0.0.1:PORT, the run's test server
//   DIR/llm.sock    the model provider, as plain HTTP: it forwards to
//                   lunaroute over HTTPS and adds the real credentials here,
//                   outside the box (/gw/… → gw.lunaroute.com, /api/… →
//                   api.lunaroute.com, /mcp/… → mcp.lunaroute.com). The box's
//                   pi config holds only this URL and a dummy key: twice (g-3,
//                   g-5) an agent printed the key the box used to hold. Each
//                   request is a line in DIR/llm.log (method, path, status).
//                   (Only a unix socket: nothing on the host's loopback can
//                   borrow the key. The test server's own pi engine, pageLLM,
//                   refuses a plain-HTTP provider and reads AGENT_DIR itself.)
//   DIR/proxy.sock  an HTTP CONNECT proxy that admits nothing (since the
//                   model goes through llm.sock); every attempt is a line in
//                   DIR/denied.log, which the run reports as egress
//
// The real key comes in LLM_KEY (from run.mjs, which reads AGENT_DIR); it is
// removed from this process's environment once read.
//
// inbox.mjs, inside the box, puts them back on loopback ports.
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

const [dir, port] = process.argv.slice(2);
const KEY = process.env.LLM_KEY || '';
delete process.env.LLM_KEY;
// Listen by relative path: a socket path over 108 bytes fails (EINVAL), and
// run directories are deep.
process.chdir(dir);
const ALLOW = /^$/; // nothing: the model provider is reached through llm.sock
const denied = path.resolve(dir, 'denied.log');
const deny = (what) => fs.appendFileSync(denied, `${new Date().toISOString()} ${what}\n`);

function listen(name, onConn) {
  const p = name;
  fs.rmSync(p, { force: true });
  const s = net.createServer(onConn);
  s.listen(p, () => fs.chmodSync(p, 0o666));
  return s;
}

listen('slop.sock', (c) => {
  const u = net.connect(Number(port), '127.0.0.1');
  c.pipe(u).pipe(c);
  c.on('error', () => u.destroy());
  u.on('error', () => c.destroy());
});

listen('proxy.sock', (c) => {
  let buf = Buffer.alloc(0);
  const onData = (d) => {
    buf = Buffer.concat([buf, d]);
    const end = buf.indexOf('\r\n\r\n');
    if (end < 0) {
      if (buf.length > 65536) c.destroy();
      return;
    }
    c.off('data', onData);
    const head = buf.subarray(0, end).toString('latin1');
    const rest = buf.subarray(end + 4);
    const [method, target] = head.split('\r\n')[0].split(' ');
    if (method !== 'CONNECT' || !ALLOW.test(target || '')) {
      // Plain-HTTP requests carry an absolute URL; record it whole.
      deny(`${method} ${target}`);
      c.end('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nblocked by the persona box: only the model provider is reachable\n');
      return;
    }
    fs.appendFileSync('allowed.log', `${new Date().toISOString()} CONNECT ${target}\n`);
    const [host, p] = target.split(':');
    const u = net.connect(Number(p), host, () => {
      c.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (rest.length) u.write(rest);
      c.pipe(u).pipe(c);
    });
    u.on('error', () => c.destroy());
    c.on('error', () => u.destroy());
  };
  c.on('data', onData);
  c.on('error', () => {});
});

// The model provider, with the credentials added here.
const UP = { gw: 'gw.lunaroute.com', api: 'api.lunaroute.com', mcp: 'mcp.lunaroute.com' };
const llmLog = path.resolve(dir, 'llm.log');
function forward(req, res) {
  const m = /^\/(gw|api|mcp)(\/.*)?$/.exec(req.url || '');
  if (!m) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not a model provider path\n'); fs.appendFileSync(llmLog, `${new Date().toISOString()} ${req.method} ${req.url} 404\n`); return; }
  const headers = { ...req.headers };
  delete headers.host; delete headers.connection; delete headers['proxy-authorization'];
  const hadKeyHeader = Object.keys(headers).some((h) => h.toLowerCase() === 'lunaroute-api-key');
  for (const h of Object.keys(headers)) if (/^(authorization|lunaroute-api-key)$/i.test(h)) delete headers[h];
  headers.host = UP[m[1]];
  headers.authorization = `Bearer ${KEY}`;
  if (hadKeyHeader || m[1] !== 'gw') headers['LUNAROUTE-API-KEY'] = KEY;
  const u = https.request({ host: UP[m[1]], port: 443, method: req.method, path: m[2] || '/', headers }, (r) => {
    fs.appendFileSync(llmLog, `${new Date().toISOString()} ${req.method} /${m[1]}${(m[2] || '/').split('?')[0]} ${r.statusCode}\n`);
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  u.on('error', (e) => { fs.appendFileSync(llmLog, `${new Date().toISOString()} ${req.method} ${req.url} error ${e.code || e.message}\n`); if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(u);
}
{
  fs.rmSync('llm.sock', { force: true });
  const s = http.createServer(forward);
  s.listen('llm.sock', () => fs.chmodSync('llm.sock', 0o666));
}

fs.writeFileSync('ready', String(process.pid));
