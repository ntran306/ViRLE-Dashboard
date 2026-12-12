// The dashboard and data-rules versions (C5), set at build time by vite.config.ts (scripts/buildInfo.ts):
//   APP_VERSION    "0.3.0+de838d8 2026-12-11" (package.json version + short git SHA + build date, UTC)
//   RULES_VERSION  "2026-12-11" (the Version line of DATA_RULES.md)
// Shown in the footer and written into every export. Outside a Vite build (Vitest) both read "unknown".
declare const __APP_VERSION__: string;
declare const __RULES_VERSION__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'unknown';
export const RULES_VERSION: string = typeof __RULES_VERSION__ === 'string' ? __RULES_VERSION__ : 'unknown';
