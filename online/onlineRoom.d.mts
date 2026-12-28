/** Types for onlineRoom.mjs (one private room of the internet relay; see that file). */
export interface OnlineClient {
  send(data: string | Uint8Array): void;
  close?(code: number, reason: string): void;
}
export interface OnlineLimits {
  maxGuests: number;
  hostGrace: number;
  guestSilence: number;
  hostSilence: number;
  helloWithin: number;
  emptyFor: number;
  maxAge: number;
  hostFrame: number;
  guestFrame: number;
  text: number;
  hostRate: number;
  guestRate: number;
  hostQuiet: number;
}
export declare const ONLINE_LIMITS: Readonly<OnlineLimits>;
export declare class OnlineRoom {
  constructor(opts: { version: number; now: () => number; limits?: Partial<OnlineLimits> });
  open(client: OnlineClient): void;
  text(client: OnlineClient, raw: unknown): string;
  binary(client: OnlineClient, data: Uint8Array): number;
  closed(client: OnlineClient, clean: boolean): void;
  tick(): void;
  end(): void;
  readonly idle: boolean;
}
