/** Types for testHookScan.mjs (see that file). */
export declare const HOOK_MARKS: string[];
export declare function testHookMarks(text: string): string[];
export declare function scanBuild(folder: string): { file: string; marks: string[] }[];
