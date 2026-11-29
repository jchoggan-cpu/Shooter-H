/**
 * Step 3b: the WebSocket relay at /net, attached to an existing HTTP server (the `npm run host` server, or the Vite dev
 * server through the plugin in vite.config.ts). It only does room bookkeeping and passes frames on (room.mjs); the
 * game itself runs in the host's browser tab.
 *
 * Every few seconds it pings each socket; one that misses two pongs (a phone that went to sleep, Wi-Fi gone) is
 * closed, which tells the host (or, for the host, every guest).
 */
import { networkInterfaces } from 'node:os';
import { WebSocketServer } from 'ws';
import { lanAddresses } from './lanAddress.mjs';
import { RelayRoom, skipForBacklog } from './room.mjs';

/** Must match NET.version in src/config/constants.ts (the pages refuse a relay of another version). */
export const RELAY_VERSION = 1;

/**
 * @param {import('node:http').Server} server
 * @param {{ path?: string, pingEvery?: number, maxFrame?: number, log?: (line: string) => void }} [opts]
 */
export function attachRelay(server, opts = {}) {
  const path = opts.path ?? '/net';
  const log = opts.log ?? (() => {});
  const room = new RelayRoom({ version: RELAY_VERSION, maxFrame: opts.maxFrame ?? 65536 });
  const wss = new WebSocketServer({ noServer: true, maxPayload: opts.maxFrame ?? 65536, perMessageDeflate: false });

  const onUpgrade = (req, socket, head) => {
    const url = req.url ?? '';
    if (url !== path && !url.startsWith(`${path}?`)) return; // someone else's (Vite's hot reload)
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  };
  server.on('upgrade', onUpgrade);

  wss.on('connection', (ws, req) => {
    const from = req.socket.remoteAddress ?? '?';
    const client = {
      send: (d) => {
        if (ws.readyState !== ws.OPEN) return;
        // A slow phone (weak Wi-Fi): skip snapshots to it while its queue is long; events, and everything to the
        // host, always go.
        if (typeof d !== 'string' && skipForBacklog(d, ws.bufferedAmount, room.who(client)?.role)) return;
        ws.send(d);
      },
    };
    let missed = 0;
    ws.on('pong', () => (missed = 0));
    ws.ping?.();
    const timer = setInterval(() => {
      if (++missed > 2) {
        ws.terminate();
        return;
      }
      ws.ping();
    }, (opts.pingEvery ?? 5) * 1000);
    ws.on('message', (data, isBinary) => {
      // Whatever arrives (garbage included), the relay keeps running.
      try {
        if (isBinary) {
          const bytes = Array.isArray(data) ? Buffer.concat(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
          room.binary(client, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
          return;
        }
        const what = room.text(client, data.toString());
        const m = room.who(client);
        if (what === 'host') log(`The host's game connected (${from}).`);
        else if (what === 'guest') log(`A player joined from ${from} (player ${m?.id}). ${room.counts.guests} connected.`);
        else if (what.startsWith('refused')) log(`Turned away a connection from ${from}: ${what.slice(8)}.`);
      } catch {
        // ignore it
      }
    });
    ws.on('close', () => {
      clearInterval(timer);
      const role = room.close(client);
      if (role === 'host') log("The host's game closed. Players still connected were told.");
      else if (role === 'guest') log(`A player left (${from}). ${room.counts.guests} connected.`);
    });
    ws.on('error', () => ws.terminate());
  });

  return {
    room,
    close: () => {
      server.off('upgrade', onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}

/**
 * GET /net-info: the addresses other devices can open the game at (the host's lobby shows the first one big, with a
 * QR code). Browsers can't see the computer's network addresses themselves.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function netInfo(req, res) {
  const port = req.socket.localPort ?? 4173;
  const body = JSON.stringify({ version: RELAY_VERSION, port, addresses: lanAddresses(networkInterfaces(), port) });
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
