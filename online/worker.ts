import { DurableObject } from 'cloudflare:workers';
import { NET } from '../src/config/constants';
import { isRoomCode } from '../src/net/roomCode';
import { OnlineRoom, type OnlineClient } from './onlineRoom.mjs';

/**
 * Online play: the game on the internet (Cloudflare Workers; settings in wrangler.jsonc). The built game (dist/) is
 * served as plain files; this code only answers two addresses:
 *
 *  - /net-info: tells the page it is on the internet version (room codes instead of a Wi-Fi address).
 *  - /net?room=CODE: a WebSocket into that code's room. Each room is one Durable Object, so everyone with the same
 *    code meets in the same place and rooms never touch each other.
 *
 * Nothing is stored or logged here: no names, no addresses. The game itself runs in the host's browser.
 */
interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  JOINS: RateLimit;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/net-info') return Response.json({ online: true, version: NET.version }, { headers: NO_STORE });
    if (url.pathname !== '/net') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket only', { status: 426 });
    // Only this site's own pages: someone else's page can't borrow the relay from a visitor's browser.
    const origin = req.headers.get('Origin');
    if (!origin || hostOf(origin) !== url.host) return new Response('Not allowed', { status: 403 });
    const code = url.searchParams.get('room') ?? '';
    if (!isRoomCode(code)) return new Response('Bad room code', { status: 400 });
    const { success } = await env.JOINS.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'unknown' });
    if (!success) return new Response('Too many tries', { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
} satisfies ExportedHandler<Env>;

function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return '';
  }
}

/** One room code's room, in memory only. */
export class Room extends DurableObject<Env> {
  private room = new OnlineRoom({ version: NET.version, now: () => Date.now() / 1000 });
  private timer: ReturnType<typeof setInterval> | null = null;
  private sockets = 0;

  override fetch(): Response {
    // Far more than a room holds: someone is only wasting it.
    if (this.sockets >= 40) return new Response('Full', { status: 503 });
    const { 0: page, 1: ws } = new WebSocketPair();
    ws.accept();
    ws.binaryType = 'arraybuffer';
    this.sockets++;
    let gone = false;
    const client: OnlineClient = {
      send: (d) => {
        try {
          ws.send(d);
        } catch {
          // closing; its close event tells the room
        }
      },
      close: (code, reason) => {
        try {
          ws.close(code, reason);
        } catch {
          // closed already
        }
        end(true);
      },
    };
    const end = (clean: boolean) => {
      if (gone) return;
      gone = true;
      this.sockets--;
      this.room.closed(client, clean);
      if (this.room.idle && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
    ws.addEventListener('message', (e) => {
      if (gone) return;
      if (typeof e.data === 'string') this.room.text(client, e.data);
      else this.room.binary(client, new Uint8Array(e.data as ArrayBuffer));
    });
    ws.addEventListener('close', (e) => {
      // 1000 / 1001 / 1005: the page closed it or went to another page. Anything else: the connection broke.
      const clean = e.code === 1000 || e.code === 1001 || e.code === 1005;
      try {
        ws.close(clean ? 1000 : 4000);
      } catch {
        // closed already
      }
      end(clean);
    });
    ws.addEventListener('error', () => end(false));
    this.room.open(client);
    this.timer ??= setInterval(() => this.tick(), 5000);
    return new Response(null, { status: 101, webSocket: page });
  }

  private tick() {
    this.room.tick();
    if (this.room.idle && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
