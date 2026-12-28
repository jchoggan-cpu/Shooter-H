/**
 * Step 3b (plain JavaScript, no dependencies, unit-tested in src/net/lanAddress.test.ts): which addresses other devices
 * on the home Wi-Fi can open the game at, best first, from Node's `os.networkInterfaces()`.
 *
 * Kept: IPv4, not the computer's own loopback, not a self-assigned 169.254.x.x. Ranked (best first):
 *   0. the real Wi-Fi or Ethernet adapter ("Wi-Fi", "WLAN", "Ethernet 2", en0, wlan0, enp3s0...) on a home range;
 *   1. a Hyper-V external switch ("vEthernet (External...)"), which carries the real network card's address when
 *      Hyper-V bridges it, and other unknown adapters on a home range;
 *   2. Windows Mobile Hotspot ("Local Area Connection* 12", always 192.168.137.1): only devices on that hotspot see it;
 *   3. virtual adapters phones can't reach: WSL / Hyper-V default switches, VirtualBox, VMware, Docker, Bluetooth,
 *      VPNs (Tailscale, ZeroTier, Hamachi, WireGuard, OpenVPN / TAP, NordLynx, AnyConnect...), CGNAT 100.64/10;
 *   4. anything else (a public address).
 * Only rank 0 and 1 are `likely`; the console shows the others as "probably not your Wi-Fi".
 */

const REAL = /^(wi-?fi|wlan|wireless|ethernet|local area connection(?!\*)|en\d|eth\d|wl|enp|eno|ens|enx|bridge0)/i;
const EXTERNAL_SWITCH = /^vethernet \(.*external/i;
const HOTSPOT = /^local area connection\*/i;
const VIRTUAL =
  /vethernet|virtualbox|vmware|vmnet|vbox|docker|wsl|hyper-?v|default switch|loopback|tailscale|zerotier|hamachi|wireguard|nordlynx|proton|openvpn|anyconnect|cisco|fortinet|forticlient|globalprotect|pangp|\bvpn\b|\btap\b|tap-windows|wintun|\btun\d*\b|utun|\bbr-|virbr|bluetooth|npcap|vnic|parallels/i;

const isHotspotAddress = (a) => String(a).startsWith('192.168.137.');
const isCgnat = (a) => {
  const p = String(a).split('.').map(Number);
  return p[0] === 100 && p[1] >= 64 && p[1] <= 127;
};

/** Rank of one adapter address (lower is better; see above). */
export function rankAddress(name, address) {
  const priv = isPrivateIPv4(address);
  if (EXTERNAL_SWITCH.test(name)) return priv ? 1 : 4;
  if (HOTSPOT.test(name) || isHotspotAddress(address)) return 2;
  if (VIRTUAL.test(name) || isCgnat(address)) return 3;
  if (!priv) return 4;
  return REAL.test(name) ? 0 : 1;
}

/** Whether an IPv4 address is in a home / office private range. */
export function isPrivateIPv4(address) {
  const p = String(address).split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return p[0] === 10 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31);
}

/** The game's address at `address` (the scheme's default port left out: 80 for http, 443 for https). */
export function formatUrl(address, port, scheme = 'http') {
  const plain = (scheme === 'http' && port === 80) || (scheme === 'https' && port === 443);
  return plain ? `${scheme}://${address}/` : `${scheme}://${address}:${port}/`;
}

/**
 * @param {Record<string, { address: string, family: string | number, internal: boolean }[] | undefined>} interfaces
 * @param {number} port
 * @param {'http' | 'https'} [scheme] Step 3c: 'https' for the secure port
 * @returns {{ name: string, address: string, url: string, likely: boolean }[]} best first; `likely` = a home
 *   network address on a real adapter
 */
export function lanAddresses(interfaces, port, scheme = 'http') {
  const out = [];
  for (const [name, list] of Object.entries(interfaces ?? {})) {
    for (const a of list ?? []) {
      const v4 = a.family === 'IPv4' || a.family === 4;
      if (!v4 || a.internal || a.address.startsWith('127.') || a.address.startsWith('169.254.')) continue;
      const rank = rankAddress(name, a.address);
      out.push({ name, address: a.address, url: formatUrl(a.address, port, scheme), likely: rank <= 1, rank });
    }
  }
  // Stable: the same rank keeps the system's order (usually the main adapter first).
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.rank - b.x.rank || a.i - b.i)
    .map(({ x: { rank: _rank, ...rest } }) => rest);
}

/** The lines the host console prints: a framed box with the main address big, and any others below. */
export function addressBanner(addresses, port, scheme = 'http') {
  const lines = [];
  const main = addresses[0];
  if (!main) {
    lines.push('No home network found. Is this computer connected to Wi-Fi or a cable?');
    lines.push(`On this computer you can still open ${formatUrl('localhost', port, scheme)}`);
    return lines;
  }
  const inner = `  ${main.url}  `;
  const bar = '='.repeat(inner.length);
  lines.push(bar, inner, bar);
  const others = addresses.slice(1);
  if (others.length) {
    lines.push('If that one does not work, try:');
    for (const o of others) lines.push(`  ${o.url}   (${o.name}${o.likely ? '' : ', probably not your Wi-Fi'})`);
  }
  return lines;
}
