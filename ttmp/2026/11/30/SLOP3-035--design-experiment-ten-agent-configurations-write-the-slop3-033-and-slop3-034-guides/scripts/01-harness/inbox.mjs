#!/usr/bin/env node
// inbox.mjs -- cmd…: runs inside the box (SLOP3-032 coding box). Puts the
// two sockets of net.mjs (bound at /opt/net) on the box's loopback, then
// runs cmd. Unlike SLOP3-027's inbox there is no test-server socket: the
// agent runs its own slop servers on the box's loopback.
//   127.0.0.1:3128 → /opt/net/proxy.sock (HTTPS_PROXY; admits nothing, logs attempts)
//   127.0.0.1:3129 → /opt/net/llm.sock   (the model provider, plain HTTP; the key is added outside)
import net from 'node:net';
import { spawn } from 'node:child_process';
const argv = process.argv.slice(2);
const cmd = argv.slice(argv.indexOf('--') + 1);
const fwd = (sock) => (c) => { const u = net.connect(sock); c.pipe(u).pipe(c); c.on('error', () => u.destroy()); u.on('error', () => c.destroy()); };
const up = (host, p, sock) => new Promise((ok) => { const s = net.createServer(fwd(sock)); s.on('error', () => ok()); s.listen(p, host, ok); });
await Promise.all([up('127.0.0.1', 3128, '/opt/net/proxy.sock'), up('127.0.0.1', 3129, '/opt/net/llm.sock')]);
// stdin is /dev/null: pi -p reads a piped stdin to its end before it starts.
const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, sig) => process.exit(code ?? (sig ? 128 : 1)));
