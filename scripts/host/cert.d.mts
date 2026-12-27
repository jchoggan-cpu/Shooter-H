/** Types for cert.mjs (see that file). */
export interface CertNames {
  dns: string[];
  ips: string[];
}
export interface CertMeta {
  version: number;
  notBefore?: number;
  notAfter: number;
  names: CertNames;
}
export declare const CERT_DAYS: number;
export declare const RENEW_DAYS: number;
export declare const APPLE_MAX_DAYS: number;
export declare function certNames(addresses: ({ address: string; likely?: boolean } | string)[], hostname?: string): CertNames;
export declare function needsNewCert(meta: Partial<CertMeta> | null, names: CertNames, now: number, renewDays?: number): string | null;
export declare function makeCert(names: CertNames, now?: number, days?: number): { key: string; cert: string; meta: CertMeta & { notBefore: number } };
export declare function loadOrMakeCert(dir: string, names: CertNames, now?: number): { key: string; cert: string; made: boolean; why: string | null };
