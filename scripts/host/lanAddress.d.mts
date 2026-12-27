/** Types for lanAddress.mjs (see that file). */
export interface LanAddress {
  name: string;
  address: string;
  url: string;
  likely: boolean;
}
export declare function rankAddress(name: string, address: string): number;
export declare function isPrivateIPv4(address: string): boolean;
export declare function formatUrl(address: string, port: number, scheme?: 'http' | 'https'): string;
export declare function lanAddresses(
  interfaces: Record<string, { address: string; family: string | number; internal: boolean }[] | undefined>,
  port: number,
  scheme?: 'http' | 'https',
): LanAddress[];
export declare function addressBanner(addresses: LanAddress[], port: number, scheme?: 'http' | 'https'): string[];
