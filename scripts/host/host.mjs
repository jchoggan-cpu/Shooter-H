#!/usr/bin/env node
/**
 * Step 3b: `npm run host` — play together on home Wi-Fi.
 *
 * 1. Builds the game into dist/ if there is no build yet or the code changed since the last one (`--rebuild` always,
 *    `--no-build` never).
 * 2. Serves dist/ to every device on the network (0.0.0.0, port 4173; `--port` to change) and runs the relay at /net
 *    on the same port (relay.mjs).
 * 3. Step 3c: serves the same on a secure address too (https and wss, port 4443; `--https-port` to change,
 *    `--no-https` to leave it out) with a certificate made on this computer the first time (cert.mjs; kept in
 *    ~/.splat-squad/https/, `--cert-dir` to change). Phones should use it: browsers only let a secure page read the
 *    phone's tilt. Both addresses share one relay room, so the computer (http) and the phones (https) play together.
 * 4. Prints the address to type on the phones and tablets, with a QR code for the iPhone / iPad Camera app.
 *
 * The game itself runs in the browser that presses "Host a game" (open the address on this computer). Stop with
 * Ctrl + C. Only static files from dist/ are served, nothing else on this computer.
 *
 * `--testhooks` is for the multiplayer smoke test only: it builds a copy with the `?testhooks` hooks into
 * dist-testhooks/ and serves that. A normal `npm run host` never has the hooks.
 */
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { encode } from 'uqr';
import { certNames, loadOrMakeCert } from './cert.mjs';
import { addressBanner, lanAddresses } from './lanAddress.mjs';
import { attachRelay, netInfo } from './relay.mjs';
import { terminalQr } from './terminalQr.mjs';
import { scanBuild } from './testHookScan.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const testHooks = flag('testhooks');
const dist = join(root, testHooks ? 'dist-testhooks' : 'dist');
const stampFile = join(dist, '.splat-build');
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const port = Number(opt('port', 4173));
const securePort = flag('no-https') ? null : Number(opt('https-port', 4443));
const certDir = resolve(opt('cert-dir', join(homedir(), '.splat-squad', 'https')));
const say = (line = '') => console.log(line);

// ---------------------------------------------------------------------------------------------------------------
// 1. Build when needed
// ---------------------------------------------------------------------------------------------------------------

/** Newest modification time (ms) of the files the build is made from. */
function newestSource() {
  let newest = 0;
  const walk = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) walk(join(p, name));
    } else newest = Math.max(newest, st.mtimeMs);
  };
  for (const p of ['src', 'public', 'index.html', 'vite.config.ts', 'package.json', 'package-lock.json']) walk(join(root, p));
  return newest;
}

function needsBuild() {
  if (flag('rebuild')) return true;
  if (flag('no-build')) return false;
  if (!existsSync(join(dist, 'index.html')) || !existsSync(stampFile)) return true;
  const built = Number(readFileSync(stampFile, 'utf8')) || 0;
  return newestSource() > built;
}

if (needsBuild()) {
  say('Building the game (the first time takes a minute or two)...');
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(vite)) {
    say('The game\'s libraries are missing. Run "npm ci" first, then "npm run host" again.');
    process.exit(1);
  }
  const started = newestSource();
  const env = { ...process.env };
  if (testHooks) env.SPLAT_TESTHOOKS = '1';
  else delete env.SPLAT_TESTHOOKS;
  const r = spawnSync(process.execPath, [vite, 'build'], { cwd: root, stdio: 'inherit', env });
  if (r.status !== 0) {
    say('The build did not finish (see the messages above).');
    process.exit(1);
  }
  writeFileSync(stampFile, String(started));
  say('Built.');
} else if (!existsSync(join(dist, 'index.html'))) {
  say(`There is no build in ${testHooks ? 'dist-testhooks' : 'dist'}/ yet: run "npm run host" without --no-build.`);
  process.exit(1);
}
// A normal build must never have the test hooks (they are for the smoke test's dist-testhooks/ only).
if (!testHooks) {
  const found = scanBuild(dist);
  if (found.length) {
    say(`The build in dist/ has test hooks in it (${found.map((f) => f.file).join(', ')}). Run "npm run host -- --rebuild".`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Serve dist/ and the relay
// ---------------------------------------------------------------------------------------------------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.hdr': 'application/octet-stream',
  '.exr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
};
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.md', '.txt', '.svg', '.gltf', '.wasm', '.hdr']);
/** Gzipped copies of text files, made once per file version. */
const gzCache = new Map();

/** The file under dist/ for a URL path, or null (never anything outside dist/). */
function fileFor(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (p.endsWith('/')) p += 'index.html';
  const full = normalize(join(dist, p));
  if (full !== dist && !full.startsWith(dist + sep)) return null;
  try {
    if (statSync(full).isFile()) return full;
  } catch {
    // fall through
  }
  // A page address without a file extension: the game (a single page).
  return extname(p) ? null : join(dist, 'index.html');
}

/** Answers one request (any problem becomes a plain error reply: the server itself keeps running). */
function serve(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  if ((req.url ?? '').split('?')[0] === '/net-info') {
    netInfo(req, res, { port, securePort: secureListening ? securePort : null });
    return;
  }
  const file = fileFor(req.url ?? '/');
  let st = null;
  try {
    st = file && !file.endsWith('.splat-build') ? statSync(file) : null;
  } catch {
    st = null; // gone since (a rebuild in another window)
  }
  if (!file || !st || !st.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const ext = extname(file).toLowerCase();
  const headers = {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    // Hashed build files never change; the page itself is checked every time.
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  const gzip = COMPRESS.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip) {
    const key = `${file}:${st.mtimeMs}`;
    let body = gzCache.get(key);
    if (!body) {
      body = gzipSync(readFileSync(file), { level: 6 });
      gzCache.set(key, body);
    }
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': body.length, Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  // A file that can't be read half-way (deleted, locked by antivirus): end this reply, keep the server.
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const handle = (req, res) => {
  try {
    serve(req, res);
  } catch {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end();
  }
};
const server = createServer(handle);
server.on('clientError', (_e, socket) => socket.destroy());

// Step 3c: the secure address for the phones (the same files and the same relay).
let secureServer = null;
/** Advertised (/net-info) only once it is really listening. */
let secureListening = false;
const otherPort = port === 4443 ? 4444 : 4443;
if (securePort !== null && !(Number.isInteger(securePort) && securePort > 0 && securePort < 65536)) {
  say(`"--https-port ${opt('https-port', '')}" is not a port number, so the secure address is left out (tilt to move won't work on phones). Try: npm run host -- --https-port ${otherPort}`);
} else if (securePort && securePort === port) {
  say(`The secure address can't use port ${port}: the game already uses it. Playing without it (tilt to move won't work on phones). Pick another: npm run host -- --https-port ${otherPort}`);
} else if (securePort) {
  try {
    const names = certNames(lanAddresses(networkInterfaces(), securePort, 'https'), hostname());
    const c = loadOrMakeCert(certDir, names);
    if (c.made) say(`Made a new certificate for the secure address (${c.why}). Each phone will warn once more.`);
    secureServer = createSecureServer({ key: c.key, cert: c.cert }, handle);
    // A phone that hasn't accepted the certificate yet hangs up during the handshake: nothing to report.
    secureServer.on('tlsClientError', (_e, socket) => socket.destroy());
    secureServer.on('clientError', (_e, socket) => socket.destroy());
  } catch (e) {
    say(`The secure address could not start (${e.message}). Playing without it: tilt to move won't work on phones.`);
    secureServer = null;
  }
}

const stamp = () => new Date().toLocaleTimeString();
const relay = attachRelay(secureServer ? [server, secureServer] : server, { log: (line) => say(`[${stamp()}] ${line}`) });

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') say(`Port ${port} is already in use: is "npm run host" (or "npm run preview") already running in another window? Close it first.`);
  else say(`Could not start: ${e.message}`);
  process.exit(1);
});

/**
 * Starts the secure address. If it can't (its port busy, not allowed), the game carries on over http alone: the
 * secure server is closed and no longer advertised (/net-info, the lobby, this window).
 */
const listenSecure = (srv, p) =>
  new Promise((res) => {
    const fail = (e) => {
      if (e.code === 'EADDRINUSE') say(`Port ${p} for the secure address is already in use (another "npm run host" window?). Playing without it: tilt to move won't work on phones. Or pick another port: npm run host -- --https-port ${port === 4444 ? 4445 : 4444}`);
      else say(`The secure address could not start (${e.message}). Playing without it: tilt to move won't work on phones.`);
      try {
        srv.close();
      } catch {
        // never listened
      }
      res(false);
    };
    srv.once('error', fail);
    srv.listen(p, '0.0.0.0', () => {
      srv.off('error', fail);
      // A later error on the secure server (rare) is reported, never stops the game.
      srv.on('error', (e) => say(`[${stamp()}] Secure address problem: ${e.message}`));
      res(true);
    });
  });

await new Promise((res) => server.listen(port, '0.0.0.0', res));
if (secureServer) {
  if (await listenSecure(secureServer, securePort)) secureListening = true;
  else secureServer = null;
}
{
  const qrLines = (url) => {
    // Light modules drawn as blocks, white on black: the right way round on a black Command Prompt (terminalQr.mjs).
    const qr = encode(`${url}?join`, { ecc: 'M', border: 0 });
    return terminalQr(qr.data, { color: !!process.stdout.isTTY && !process.env.NO_COLOR });
  };
  const plain = lanAddresses(networkInterfaces(), port);
  const secure = secureServer ? lanAddresses(networkInterfaces(), securePort, 'https') : [];
  const phones = secureServer ? secure : plain;
  say('');
  say('Splat Squad is ready to play together!');
  say('');
  say(`1. On THIS computer, open  http://localhost:${port}/  and click "Host a game".`);
  say(`2. On each phone or tablet (same Wi-Fi), open Safari (or Chrome) and type the whole address${secureServer ? ', https:// too' : ''}:`);
  for (const line of addressBanner(phones, secureServer ? securePort : port, secureServer ? 'https' : 'http')) say(`     ${line}`);
  if (phones[0]) {
    say('   or point the Camera app at this code:');
    say('');
    for (const line of qrLines(phones[0].url)) say(`     ${line}`);
  }
  say('');
  if (secureServer) {
    say('   The first time, each phone warns that the connection is not private. That is expected: this computer');
    say('   made its own certificate for the game. To carry on:');
    say('     iPhone / iPad (Safari): tap "Show Details", then "visit this website", then "Visit Website".');
    say('     Android (Chrome): tap "Advanced", then "Proceed to ... (unsafe)".');
    say('   The secure address lets phones move by tilting. Without tilt, phones can also use:');
    say(`     ${plain[0]?.url ?? `http://localhost:${port}/`}`);
    say('');
  }
  say('Windows may ask whether Node.js may use the network: tick "Private networks" and click Allow.');
  say('Leave this window open while you play. Press Ctrl + C to stop.');
  say('');
}

const stop = () => {
  say('Stopping. Thanks for playing!');
  relay.close();
  server.close();
  secureServer?.close();
  setTimeout(() => process.exit(0), 300).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
