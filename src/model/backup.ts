// The database backup file (Settings): the nodes a signed-in reader can read, in one JSON object shaped like the
// database itself, so it opens like an export from the Firebase console. Pure: no React, no Firebase.
/** What the backup holds: every node with study data, then the dashboard's own records. */
export const BACKUP_NODES = [
  'virle', 'virleEvents', 'virleTutor', 'virleParticipants', 'publicConfig/m4Questions',
  'dashboard', 'dashboardFlags', 'dashboardFlagHistory', 'dashboardStatus', 'dashboardStatusHistory',
] as const;

export interface Backup {
  json: string;
  runs: number; scenes: number; events: number; tutorQuestions: number;
  /** Nodes that hold nothing yet; left out of the file, as a console export does. */
  empty: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const size = (v: unknown): number => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined).length : isObject(v) ? Object.keys(v).length : 0);
const childSizes = (v: unknown): number => (isObject(v) ? Object.values(v).reduce<number>((n, x) => n + size(x), 0) : 0);

/** Every node or nothing: a backup with a missing part would look complete later. */
export async function buildBackup(read: (path: string) => Promise<unknown>, onProgress: (done: number, total: number) => void = () => {}): Promise<Backup> {
  let done = 0;
  onProgress(0, BACKUP_NODES.length);
  const values = await Promise.all(BACKUP_NODES.map(async (path) => {
    let value: unknown;
    try {
      value = await read(path);
    } catch (e) {
      throw new Error(`could not read ${path} (${e instanceof Error ? e.message : String(e)})`, { cause: e });
    }
    onProgress(done += 1, BACKUP_NODES.length);
    return value ?? null;
  }));
  const at = (path: (typeof BACKUP_NODES)[number]): unknown => values[BACKUP_NODES.indexOf(path)];
  const virle = at('virle');
  if (!isObject(virle)) throw new Error('the database returned no sessions');
  const root: Record<string, unknown> = {};
  BACKUP_NODES.forEach((path, i) => {
    if (values[i] === null) return;
    const [top, child] = path.split('/');
    if (child) root[top] = { [child]: values[i] }; else root[top] = values[i];
  });
  return {
    json: JSON.stringify(root),
    runs: size(virle.runs),
    scenes: Object.entries(virle).reduce((n, [k, v]) => (k === 'runs' ? n : n + size(v)), 0),
    events: childSizes(at('virleEvents')), tutorQuestions: childSizes(at('virleTutor')),
    empty: BACKUP_NODES.filter((_, i) => values[i] === null),
  };
}

/** `virle-database_2026-12-23_1904-UTC.json`; sample data says so in its name. */
export function backupFileName(ms: number, sample = false): string {
  const iso = new Date(ms).toISOString();
  return `${sample ? 'virle-sample' : 'virle-database'}_${iso.slice(0, 10)}_${iso.slice(11, 13)}${iso.slice(14, 16)}-UTC.json`;
}
