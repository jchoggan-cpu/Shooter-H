/** Types for relay.mjs (see that file). */
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { RelayRoom } from './room.mjs';

export declare const RELAY_VERSION: number;
export declare function attachRelay(
  servers: Server | Server[],
  opts?: { path?: string; pingEvery?: number; maxFrame?: number; log?: (line: string) => void },
): { room: RelayRoom; close: () => void };
export declare function netInfo(req: IncomingMessage, res: ServerResponse, opts?: { port?: number; securePort?: number | null }): void;
