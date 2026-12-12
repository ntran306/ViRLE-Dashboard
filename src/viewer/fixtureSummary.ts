// `npm run dev:viewer` only: builds the viewer summary from the configured fixture, as "Publish summary for viewers"
// would, and puts it in the in-memory store. Loaded with a dynamic import behind FORCED_VIEWER, so a Firebase build
// never contains it. The viewer page itself still sees only the summary.
import { createSource } from '../data/index.ts';
import { defaultConfig, normalize } from '../model/index.ts';
import { buildSummary, summaryJson } from '../model/summary.ts';
import { getAnalysis } from '../state/analysis.ts';
import { DEFAULT_VIEW } from '../state/url.ts';
import { APP_VERSION, RULES_VERSION } from '../version.ts';
import { setFixtureSummary } from './useSummary.ts';

let started = false;

export function loadFixtureSummary(onError: (err: Error) => void): void {
  if (started) return;
  started = true;
  createSource().then((source) => {
    const off = source.subscribe((raw) => {
      off();
      const a = getAnalysis(normalize(raw, defaultConfig, Date.now()), DEFAULT_VIEW, defaultConfig);
      setFixtureSummary({ dashboardVersion: APP_VERSION, rulesVersion: RULES_VERSION, json: summaryJson(buildSummary(a, defaultConfig)) }, `fixture: ${source.label}`);
    }, onError);
  }, onError);
}
