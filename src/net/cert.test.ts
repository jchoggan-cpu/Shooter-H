import { createPrivateKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { APPLE_MAX_DAYS, certNames, CERT_DAYS, loadOrMakeCert, makeCert, needsNewCert, RENEW_DAYS } from '../../scripts/host/cert.mjs';
import { formatUrl, lanAddresses } from '../../scripts/host/lanAddress.mjs';
import { attachRelay, netInfo } from '../../scripts/host/relay.mjs';
import { NET } from '../config/constants';
import { relayUrl } from './session';

const DAY = 86400e3;
const NOW = Date.UTC(2026, 11, 27);

describe('secure address: names on the certificate', () => {
  it('localhost, 127.0.0.1, the computer name and the home-network addresses phones can reach', () => {
    const names = certNames(
      [
        { address: '192.168.1.23', likely: true },
        { address: '192.168.137.1', likely: false }, // Windows Mobile Hotspot
        { address: '172.24.80.1', likely: false }, // WSL: changes at every restart
        { address: '192.168.1.23', likely: true },
      ],
      'Caseys-Laptop',
    );
    expect(names.dns).toEqual(['localhost', 'caseys-laptop']);
    expect(names.ips).toEqual(['127.0.0.1', '192.168.1.23', '192.168.137.1']);
  });
  it('a strange computer name or address is left out; plain strings are all taken', () => {
    expect(certNames(['10.0.0.5', 'not an ip'], 'my laptop!').dns).toEqual(['localhost']);
    expect(certNames(['10.0.0.5', 'not an ip']).ips).toEqual(['127.0.0.1', '10.0.0.5']);
  });
});

describe('secure address: when to make a new certificate', () => {
  const names = { dns: ['localhost'], ips: ['127.0.0.1', '192.168.1.23'] };
  const meta = { version: 1, notAfter: NOW + 400 * DAY, names };
  it('keeps a fitting one', () => {
    expect(needsNewCert(meta, names, NOW)).toBeNull();
    // Fewer addresses now (on another network for a while): still fine.
    expect(needsNewCert(meta, { dns: ['localhost'], ips: ['127.0.0.1'] }, NOW)).toBeNull();
  });
  it('none, damaged, expired, expiring within RENEW_DAYS, or a new address', () => {
    expect(needsNewCert(null, names, NOW)).toBe('none yet');
    expect(needsNewCert({ version: 0 }, names, NOW)).toBe('none yet');
    expect(needsNewCert({ ...meta, notAfter: NOW - 1 }, names, NOW)).toBe('it expired');
    expect(needsNewCert({ ...meta, notAfter: NOW + (RENEW_DAYS - 1) * DAY }, names, NOW)).toBe('it expires soon');
    expect(needsNewCert(meta, { dns: ['localhost'], ips: ['127.0.0.1', '192.168.1.40'] }, NOW)).toContain('192.168.1.40');
  });
  it("one lasting longer than Apple's 825 days (an older one, start to end) is made again", () => {
    expect(needsNewCert({ ...meta, notBefore: NOW - 426 * DAY }, names, NOW)).toContain('825');
    expect(needsNewCert({ ...meta, notBefore: NOW - 425 * DAY }, names, NOW)).toBeNull();
  });
});

describe('secure address: the certificate itself', () => {
  const names = { dns: ['localhost', 'caseys-laptop'], ips: ['127.0.0.1', '192.168.1.23'] };
  it("is a self-signed server certificate naming every address, valid for CERT_DAYS in all, within Apple's cap", () => {
    const c = makeCert(names, NOW);
    const x = new X509Certificate(c.cert);
    expect(x.subjectAltName).toBe('DNS:localhost, DNS:caseys-laptop, IP Address:127.0.0.1, IP Address:192.168.1.23');
    expect(x.verify(x.publicKey)).toBe(true); // signed by its own key
    expect(x.checkPrivateKey(createPrivateKey(c.key))).toBe(true); // and the key goes with it
    const from = new Date(x.validFrom).getTime();
    const to = new Date(x.validTo).getTime();
    expect(from).toBeLessThan(NOW);
    expect(to - from).toBeCloseTo(CERT_DAYS * DAY, -4);
    expect(to - from).toBeLessThanOrEqual(APPLE_MAX_DAYS * DAY);
    expect(c.meta.notAfter - c.meta.notBefore).toBe(CERT_DAYS * DAY);
    expect(x.ca).toBe(false);
    expect(x.keyUsage).toContain('1.3.6.1.5.5.7.3.1'); // serverAuth
    expect(c.meta.names).toEqual(names);
  });

  it('is kept in its folder, used again, and made again for a new address or a damaged file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'splat-cert-'));
    try {
      const first = loadOrMakeCert(dir, names, NOW);
      expect(first.made).toBe(true);
      const again = loadOrMakeCert(dir, names, NOW + DAY);
      expect(again.made).toBe(false);
      expect(again.cert).toBe(first.cert);
      const moved = loadOrMakeCert(dir, { ...names, ips: [...names.ips, '10.0.0.7'] }, NOW + 2 * DAY);
      expect(moved.made).toBe(true);
      expect(moved.why).toContain('10.0.0.7');
      expect(new X509Certificate(readFileSync(join(dir, 'cert.pem'), 'utf8')).subjectAltName).toContain('10.0.0.7');
      writeFileSync(join(dir, 'cert.pem'), 'garbage');
      expect(loadOrMakeCert(dir, names, NOW + 3 * DAY).made).toBe(true);
      expect(loadOrMakeCert(dir, names, NOW + 3 * DAY).made).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a damaged key, or a key from another certificate, is made again (not kept failing)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'splat-cert-'));
    try {
      loadOrMakeCert(dir, names, NOW);
      writeFileSync(join(dir, 'key.pem'), 'garbage');
      const fixed = loadOrMakeCert(dir, names, NOW);
      expect(fixed.made).toBe(true);
      expect(new X509Certificate(fixed.cert).checkPrivateKey(createPrivateKey(fixed.key))).toBe(true);
      writeFileSync(join(dir, 'key.pem'), makeCert(names, NOW).key); // a valid key, but not this certificate's
      const again = loadOrMakeCert(dir, names, NOW);
      expect(again.made).toBe(true);
      expect(new X509Certificate(again.cert).checkPrivateKey(createPrivateKey(again.key))).toBe(true);
      expect(loadOrMakeCert(dir, names, NOW).made).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a kept certificate longer than 825 days is made again, whatever cert.json says', () => {
    const dir = mkdtempSync(join(tmpdir(), 'splat-cert-'));
    try {
      const long = makeCert(names, NOW, 826);
      writeFileSync(join(dir, 'key.pem'), long.key);
      writeFileSync(join(dir, 'cert.pem'), long.cert);
      writeFileSync(join(dir, 'cert.json'), JSON.stringify({ version: 1, notAfter: long.meta.notAfter, names }));
      const fixed = loadOrMakeCert(dir, names, NOW);
      expect(fixed.made).toBe(true);
      expect(fixed.why).toContain('825');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('secure address: URLs', () => {
  it('https addresses leave out port 443 only', () => {
    expect(formatUrl('192.168.1.23', NET.securePort, 'https')).toBe('https://192.168.1.23:4443/');
    expect(formatUrl('192.168.1.23', 443, 'https')).toBe('https://192.168.1.23/');
    expect(formatUrl('192.168.1.23', 80, 'https')).toBe('https://192.168.1.23:80/');
    const list = lanAddresses({ 'Wi-Fi': [{ address: '192.168.1.23', family: 'IPv4', internal: false }] }, NET.securePort, 'https');
    expect(list[0].url).toBe('https://192.168.1.23:4443/');
  });
  it('the relay socket is wss from a secure page and ws from a plain one', () => {
    expect(relayUrl('https:', '192.168.1.23:4443')).toBe('wss://192.168.1.23:4443/net');
    expect(relayUrl('http:', '192.168.1.23:4173')).toBe('ws://192.168.1.23:4173/net');
    expect(relayUrl('file:', 'localhost:4173')).toBe('ws://localhost:4173/net');
    expect(NET.securePort).toBeLessThan(49152);
  });
});

describe('secure address: one game on both addresses', () => {
  const names = { dns: ['localhost'], ips: ['127.0.0.1'] };
  let plain: Server;
  let secure: ReturnType<typeof createSecureServer>;
  let relay: { close: () => void };
  let ports = { plain: 0, secure: 0 };
  beforeAll(async () => {
    const c = makeCert(names);
    const handler = (req: IncomingMessage, res: ServerResponse) => netInfo(req, res, { port: ports.plain, securePort: ports.secure });
    plain = createServer(handler);
    secure = createSecureServer({ key: c.key, cert: c.cert }, handler);
    relay = attachRelay([plain, secure]);
    await new Promise<void>((r) => plain.listen(0, '127.0.0.1', r));
    await new Promise<void>((r) => secure.listen(0, '127.0.0.1', r));
    ports = { plain: (plain.address() as AddressInfo).port, secure: (secure.address() as AddressInfo).port };
  });
  afterAll(() => {
    relay.close();
    plain.close();
    secure.close();
  });

  const open = (url: string, role: 'host' | 'guest') =>
    new Promise<{ ws: WebSocket; welcome: { t: string; id?: number; role?: string } }>((resolve, reject) => {
      const ws = new WebSocket(url, { rejectUnauthorized: false });
      ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: NET.version, role })));
      ws.on('message', (d, binary) => {
        if (!binary) resolve({ ws, welcome: JSON.parse(String(d)) });
      });
      ws.on('error', reject);
    });

  it('the computer hosts over ws (http) and a phone joins the SAME room over wss (https)', async () => {
    const host = await open(`ws://127.0.0.1:${ports.plain}/net`, 'host');
    expect(host.welcome).toEqual({ t: 'welcome', id: 0, role: 'host' });
    const peer = new Promise<unknown>((r) => host.ws.on('message', (d, binary) => !binary && r(JSON.parse(String(d)))));
    const guest = await open(`wss://127.0.0.1:${ports.secure}/net`, 'guest');
    expect(guest.welcome).toEqual({ t: 'welcome', id: 1, role: 'guest' });
    expect(await peer).toEqual({ t: 'peer', id: 1, joined: true });
    host.ws.close();
    guest.ws.close();
  });

  it('/net-info lists the secure addresses too', async () => {
    const info = await new Promise<{ port: number; secure?: { port: number; addresses: { url: string }[] } }>((resolve, reject) => {
      import('node:http').then(({ get }) =>
        get(`http://127.0.0.1:${ports.plain}/net-info`, (res) => {
          let body = '';
          res.on('data', (d) => (body += d));
          res.on('end', () => resolve(JSON.parse(body)));
        }).on('error', reject),
      );
    });
    expect(info.port).toBe(ports.plain);
    expect(info.secure?.port).toBe(ports.secure);
    for (const a of info.secure?.addresses ?? []) expect(a.url.startsWith('https://')).toBe(true);
  });
});
