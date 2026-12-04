// A data source delivers the raw `virle` node (a Firebase snapshot value, or a fixture's `virle`)
// every time it changes. The provider normalizes it; sources never touch the model.
export interface DataSource {
  /** Short label for the top bar, e.g. "fixture: cases". */
  readonly label: string;
  /** Calls onData with each new raw value; returns an unsubscribe function. */
  subscribe(onData: (raw: unknown) => void, onError: (err: Error) => void): () => void;
}
