/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `firebase` (default) or `fixture` (reads fixtures/<VITE_FIXTURE>.json, no sign-in). */
  readonly VITE_DATA_SOURCE?: 'firebase' | 'fixture';
  /** Fixture name without .json, e.g. `synthetic-200` or `cases`. */
  readonly VITE_FIXTURE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
