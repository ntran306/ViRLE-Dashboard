/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `firebase` (default) or `fixture` (reads fixtures/<VITE_FIXTURE>.json, no sign-in). */
  readonly VITE_DATA_SOURCE?: 'firebase' | 'fixture';
  /** Fixture name without .json, e.g. `synthetic-200` or `cases`. */
  readonly VITE_FIXTURE?: string;
  /** `viewer` with VITE_DATA_SOURCE=fixture (`npm run dev:viewer`): the viewer app (D5) on a fixture summary. */
  readonly VITE_ROLE?: 'viewer';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
