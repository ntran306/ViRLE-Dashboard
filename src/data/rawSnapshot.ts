// The raw `virle` value each Dataset was normalized from, kept only so "Freeze dataset" (C5) can hash it (rawSha256).
// A WeakMap: the raw value goes away with its Dataset; nothing is copied or stored anywhere else.
import type { Dataset } from '../model/index.ts';

const raws = new WeakMap<Dataset, unknown>();

export function rememberRaw(dataset: Dataset, raw: unknown): void {
  raws.set(dataset, raw);
}

/** The raw value `dataset` was built from; undefined for a dataset this provider didn't build. */
export function rawOf(dataset: Dataset): unknown {
  return raws.get(dataset);
}
