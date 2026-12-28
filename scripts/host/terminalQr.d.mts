/** Types for terminalQr.mjs (see that file). */
export declare const QUIET: number;
export declare function terminalQr(dark: boolean[][], opts?: { color?: boolean }): string[];
export declare function readTerminalQr(lines: string[]): boolean[][];
