import { describe, expect, it } from 'vitest';
import { addressBanner, formatUrl, isPrivateIPv4, lanAddresses, rankAddress } from '../../scripts/host/lanAddress.mjs';
import { NET } from '../config/constants';
import { normaliseAddress } from './session';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal });

describe('LAN addresses', () => {
  it('knows the home network ranges', () => {
    for (const a of ['192.168.1.23', '10.0.0.5', '172.16.0.1', '172.31.255.255']) expect(isPrivateIPv4(a)).toBe(true);
    for (const a of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '1.2.3', 'nope', '300.1.1.1']) expect(isPrivateIPv4(a)).toBe(false);
  });
  it('formats the address to type, leaving out port 80', () => {
    expect(formatUrl('192.168.1.23', NET.port)).toBe('http://192.168.1.23:4173/');
    expect(formatUrl('192.168.1.23', 80)).toBe('http://192.168.1.23/');
  });
  it('the Wi-Fi first; loopback, self-assigned and IPv6 left out; virtual adapters last', () => {
    const list = lanAddresses(
      {
        'vEthernet (WSL)': [v4('172.24.80.1')],
        lo: [v4('127.0.0.1', true)],
        'Wi-Fi': [v4('192.168.1.23'), { address: 'fe80::1', family: 'IPv6', internal: false }],
        Ethernet: [v4('169.254.10.10')],
        'Tailscale': [v4('100.64.0.3')],
        eth1: [{ address: '10.0.0.8', family: 4, internal: false }],
      },
      NET.port,
    );
    expect(list.map((a) => a.address)).toEqual(['192.168.1.23', '10.0.0.8', '172.24.80.1', '100.64.0.3']);
    expect(list.map((a) => a.likely)).toEqual([true, true, false, false]);
    expect(list[0].url).toBe('http://192.168.1.23:4173/');
  });
  it('the console banner shows the main address big and says when there is none', () => {
    const list = lanAddresses({ 'Wi-Fi': [v4('192.168.1.23')], 'VirtualBox Host-Only': [v4('192.168.56.1')] }, NET.port);
    const lines = addressBanner(list, NET.port);
    expect(lines[1].trim()).toBe('http://192.168.1.23:4173/');
    expect(lines[0]).toMatch(/^=+$/);
    expect(lines.join('\n')).toContain('probably not your Wi-Fi');
    expect(addressBanner([], NET.port).join('\n')).toContain('http://localhost:4173/');
  });
});

describe('LAN addresses on a Windows PC', () => {
  it('the real Wi-Fi first, ahead of WSL, Hyper-V, VirtualBox, VMware, a VPN and the Mobile Hotspot', () => {
    // Listed in an order Windows really can give them (virtual adapters often come first).
    const list = lanAddresses(
      {
        'vEthernet (Default Switch)': [v4('172.29.144.1')],
        'vEthernet (WSL (Hyper-V firewall))': [v4('172.18.208.1')],
        'VirtualBox Host-Only Network': [v4('192.168.56.1')],
        'VMware Network Adapter VMnet8': [v4('192.168.75.1')],
        'Local Area Connection* 12': [v4('192.168.137.1')],
        NordLynx: [v4('10.5.0.2')],
        'OpenVPN TAP-Windows6': [v4('10.8.0.6')],
        'Bluetooth Network Connection': [v4('169.254.3.3')],
        'Wi-Fi': [v4('192.168.1.42')],
        'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
      },
      NET.port,
    );
    expect(list[0]).toMatchObject({ name: 'Wi-Fi', address: '192.168.1.42', likely: true });
    expect(list.filter((a) => a.likely).map((a) => a.name)).toEqual(['Wi-Fi']);
    // The hotspot is next best (devices on it can reach it), then the virtual ones.
    expect(list[1].name).toBe('Local Area Connection* 12');
    expect(list.map((a) => a.address)).not.toContain('169.254.3.3');
  });
  it('an Ethernet cable and Wi-Fi together: both likely, in the system order', () => {
    const list = lanAddresses({ 'Ethernet 2': [v4('192.168.0.10')], 'vEthernet (WSL)': [v4('172.24.80.1')], WLAN: [v4('192.168.0.11')] }, NET.port);
    expect(list.map((a) => [a.name, a.likely])).toEqual([
      ['Ethernet 2', true],
      ['WLAN', true],
      ['vEthernet (WSL)', false],
    ]);
  });
  it('a Hyper-V external switch carries the real network card\'s address: it counts as the network', () => {
    const list = lanAddresses({ 'vEthernet (WSL)': [v4('172.24.80.1')], 'vEthernet (External Switch)': [v4('192.168.1.42')] }, NET.port);
    expect(list[0]).toMatchObject({ name: 'vEthernet (External Switch)', likely: true });
    expect(list[1].likely).toBe(false);
  });
  it('ranks each kind of adapter', () => {
    expect(rankAddress('Wi-Fi', '192.168.1.42')).toBe(0);
    expect(rankAddress('Wi-Fi 2', '10.0.0.4')).toBe(0);
    expect(rankAddress('en0', '192.168.1.5')).toBe(0);
    expect(rankAddress('wlp2s0', '192.168.1.5')).toBe(0);
    expect(rankAddress('vEthernet (External Wi-Fi)', '192.168.1.42')).toBe(1);
    expect(rankAddress('Some Adapter', '192.168.1.42')).toBe(1);
    expect(rankAddress('Local Area Connection* 3', '192.168.137.1')).toBe(2);
    expect(rankAddress('Wi-Fi', '192.168.137.1')).toBe(2);
    for (const n of ['vEthernet (Default Switch)', 'VirtualBox Host-Only Network #2', 'Tailscale', 'ZeroTier One [8056c2e21c]', 'Hamachi', 'ProtonVPN TUN', 'Cisco AnyConnect Secure Mobility Client Virtual Miniport Adapter for Windows x64', 'docker0', 'utun3', 'Bluetooth Network Connection'])
      expect(rankAddress(n, '10.1.2.3'), n).toBe(3);
    expect(rankAddress('Ethernet', '100.72.1.1')).toBe(3);
    expect(rankAddress('Ethernet', '8.8.8.8')).toBe(4);
  });
});

describe('typed addresses', () => {
  it('whatever is typed or scanned becomes host:port', () => {
    expect(normaliseAddress(' 192.168.1.23:4173 ', 'x')).toBe('192.168.1.23:4173');
    expect(normaliseAddress('http://192.168.1.23:4173/?join', 'x')).toBe('192.168.1.23:4173');
    expect(normaliseAddress('HTTP://splat.local:4173#top', 'x')).toBe('splat.local:4173');
    expect(normaliseAddress('', 'here:4173')).toBe('here:4173');
  });
});
