/** Types for room.mjs (the relay's bookkeeping; see that file). */
export interface RelayClient {
  send(data: string | Uint8Array): void;
}

export declare const MAX_GUESTS: number;

export declare class RelayRoom {
  constructor(opts: { version: number; maxGuests?: number; maxFrame?: number });
  readonly version: number;
  host: RelayClient | null;
  guests: Map<number, RelayClient>;
  stats: { framesIn: number; bytesIn: number; framesOut: number; bytesOut: number };
  who(client: RelayClient): { role: 'host' | 'guest'; id: number } | undefined;
  text(client: RelayClient, raw: string): string;
  binary(client: RelayClient, data: Uint8Array | ArrayBuffer): number;
  close(client: RelayClient): 'host' | 'guest' | null;
  readonly counts: { host: number; guests: number };
}
export declare const SNAPSHOT_TYPE: number;
export declare const BACKLOG_LIMIT: number;
export declare function skipForBacklog(payload: Uint8Array, buffered: number, to: 'host' | 'guest' | undefined, limit?: number): boolean;
