// A data source delivers the raw `virle` node (a Firebase snapshot value, or a fixture's `virle`)
// every time it changes. The provider normalizes it; sources never touch the model.
export interface DataSource {
  /** Short label for the top bar, e.g. "fixture: cases". */
  readonly label: string;
  /** True when the source stays connected and reports `onStatus` (Firebase); false for one-shot sources (fixtures). */
  readonly live: boolean;
  /**
   * Calls onData with each new raw value; returns an unsubscribe function. A live source also calls onStatus
   * whenever its connection to the server goes up or down. Data already delivered stays valid while offline.
   */
  subscribe(onData: (raw: unknown) => void, onError: (err: Error) => void, onStatus?: (status: SourceStatus) => void): () => void;
}

export interface SourceStatus {
  /** Firebase `.info/connected`: false before the first connection and after a network loss. */
  connected: boolean;
}
