/**
 * Step 3c: the certificate for `npm run host`'s secure address (https and wss), so phones get a secure page: browsers
 * only give a page the phone's tilt (DeviceOrientation) on https. It is self-signed, made on this computer the
 * first time (node-forge, pinned; no openssl needed, which Windows doesn't have), so each phone shows a one-time
 * "not private" warning that the player accepts.
 *
 * Kept in the user's home folder (`~/.splat-squad/https/`, or `--cert-dir`), so a freshly downloaded copy of the game
 * keeps the same certificate and the phones don't warn again; made again when it is missing, unreadable, expires
 * within `RENEW_DAYS`, lasts longer than Apple's 825 days, has a key that doesn't match, or doesn't name one of the
 * computer's current home-network addresses.
 *
 * The pure parts (`certNames`, `needsNewCert`) are unit-tested in src/net/cert.test.ts, and so is `makeCert` (read
 * back with Node's X509Certificate).
 */
import { createPrivateKey, generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import forge from 'node-forge';

/**
 * How long a new certificate lasts in total, from its start (backdated a day for clocks that are a little slow) to its
 * end (days); how long before the end it is made again; and the longest validity Apple's devices accept for a
 * certificate (825 days, Apple's HT210176): a kept certificate longer than that is made again.
 */
export const CERT_DAYS = 820;
export const RENEW_DAYS = 30;
export const APPLE_MAX_DAYS = 825;
const DAY = 86400e3;
const META_VERSION = 1;

/**
 * The names the certificate must cover: localhost and 127.0.0.1 (this computer), the computer's own name, and its
 * home-network addresses: the `likely` ones from `lanAddresses` and the Windows Mobile Hotspot's, not the WSL /
 * Hyper-V / VPN adapters', whose addresses change at every restart and would force a new certificate (and a new
 * warning on every phone) each day. Plain strings are all taken.
 * @param {({ address: string, likely?: boolean } | string)[]} addresses
 * @param {string} [hostname]
 * @returns {{ dns: string[], ips: string[] }}
 */
export function certNames(addresses, hostname) {
  const dns = ['localhost'];
  const host = String(hostname ?? '').trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{0,62}$/.test(host) && host !== 'localhost') dns.push(host);
  const ips = ['127.0.0.1'];
  for (const a of addresses ?? []) {
    const ip = typeof a === 'string' ? a : a.address;
    if (typeof a !== 'string' && a.likely === false && !String(ip).startsWith('192.168.137.')) continue;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ips.includes(ip)) ips.push(ip);
  }
  return { dns, ips };
}

/**
 * Why a new certificate is needed, or null to keep the one there is. `notBefore` / `notAfter` should be read from the
 * certificate itself (`loadOrMakeCert` does), so an old or edited cert.json can't hide a too-long certificate.
 * @param {{ version?: number, notBefore?: number, notAfter?: number, names?: { dns?: string[], ips?: string[] } } | null} meta
 * @param {{ dns: string[], ips: string[] }} names
 * @param {number} now ms
 * @returns {string | null}
 */
export function needsNewCert(meta, names, now, renewDays = RENEW_DAYS) {
  if (!meta || meta.version !== META_VERSION || !meta.names || typeof meta.notAfter !== 'number') return 'none yet';
  if (meta.notAfter <= now) return 'it expired';
  if (meta.notAfter - now < renewDays * DAY) return 'it expires soon';
  if (typeof meta.notBefore === 'number' && meta.notAfter - meta.notBefore > APPLE_MAX_DAYS * DAY) {
    return `it lasts longer than the ${APPLE_MAX_DAYS} days iPhones accept`;
  }
  const have = new Set([...(meta.names.dns ?? []), ...(meta.names.ips ?? [])]);
  const missing = [...names.dns, ...names.ips].filter((n) => !have.has(n));
  if (missing.length) return `this computer has a new address (${missing.join(', ')})`;
  return null;
}

/**
 * A new self-signed certificate (RSA 2048, SHA-256) for `names`.
 * @param {{ dns: string[], ips: string[] }} names
 * @returns {{ key: string, cert: string, meta: { version: number, notBefore: number, notAfter: number, names: { dns: string[], ips: string[] } } }}
 */
export function makeCert(names, now = Date.now(), days = CERT_DAYS) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(publicKey);
  // A positive serial number (first byte below 0x80).
  cert.serialNumber = `1${randomBytes(15).toString('hex')}`;
  const notBefore = now - DAY;
  const notAfter = notBefore + days * DAY;
  cert.validity.notBefore = new Date(notBefore);
  cert.validity.notAfter = new Date(notAfter);
  const attrs = [
    { name: 'commonName', value: 'Splat Squad on this computer' },
    { name: 'organizationName', value: 'Splat Squad home game' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [...names.dns.map((value) => ({ type: 2, value })), ...names.ips.map((ip) => ({ type: 7, ip }))] },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(forge.pki.privateKeyFromPem(privateKey), forge.md.sha256.create());
  return { key: privateKey, cert: forge.pki.certificateToPem(cert), meta: { version: META_VERSION, notBefore, notAfter, names } };
}

/**
 * The certificate in `dir` if it still fits `names`, else a new one written there (the key readable by this user
 * only). Returns the PEMs, whether it was made now and why.
 * @param {string} dir
 * @param {{ dns: string[], ips: string[] }} names
 */
export function loadOrMakeCert(dir, names, now = Date.now()) {
  const files = { key: join(dir, 'key.pem'), cert: join(dir, 'cert.pem'), meta: join(dir, 'cert.json') };
  let meta = null;
  let pems = null;
  try {
    if (existsSync(files.meta) && existsSync(files.key) && existsSync(files.cert)) {
      meta = JSON.parse(readFileSync(files.meta, 'utf8'));
      pems = { key: readFileSync(files.key, 'utf8'), cert: readFileSync(files.cert, 'utf8') };
      // A damaged certificate or key, or a key that isn't this certificate's, counts as none (otherwise the secure
      // address would fail to start on every run).
      const x = new X509Certificate(pems.cert);
      if (!x.checkPrivateKey(createPrivateKey(pems.key))) throw new Error('the key does not match');
      // The dates come from the certificate itself.
      meta = { ...meta, notBefore: Date.parse(x.validFrom), notAfter: Date.parse(x.validTo) };
    }
  } catch {
    meta = null;
    pems = null;
  }
  const why = pems ? needsNewCert(meta, names, now) : 'none yet';
  if (!why && pems) return { ...pems, made: false, why: null };
  const made = makeCert(names, now);
  mkdirSync(dir, { recursive: true });
  writeFileSync(files.key, made.key, { mode: 0o600 });
  try {
    chmodSync(files.key, 0o600);
  } catch {
    // Windows: file modes don't apply (the home folder is the user's own).
  }
  writeFileSync(files.cert, made.cert);
  writeFileSync(files.meta, JSON.stringify(made.meta, null, 2));
  return { key: made.key, cert: made.cert, made: true, why };
}
