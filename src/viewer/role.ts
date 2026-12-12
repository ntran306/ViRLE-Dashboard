// Which app a signed-in user gets (D5). Pure: no React, no Firebase.
//
// The database decides: a reader can read virle/ (dashboardReaders/), a viewer can read only their own
// dashboardViewers/ entry and dashboard/summary. The app never shows more than the rules let it read, so a wrong
// answer here can only show less, never more.
//
// | auth      | forced viewer (dev:viewer) | virle/ read             | own viewer entry | role        |
// |-----------|----------------------------|-------------------------|------------------|-------------|
// | disabled  | yes                        | any                     | any              | viewer      |
// | disabled  | no                         | any                     | any              | reader      |
// | checking  | –                          | any                     | any              | checking    |
// | signed-out| –                          | any                     | any              | signed-out  |
// | signed-in | –                          | ready                   | any              | reader      |
// | signed-in | –                          | error, other than denied| any              | reader (the pages show the error) |
// | signed-in | –                          | permission denied       | true             | viewer      |
// | signed-in | –                          | permission denied       | false            | not-on-list |
// | signed-in | –                          | permission denied       | pending          | checking    |
// | signed-in | –                          | loading                 | false            | reader (pages show Loading…) |
// | signed-in | –                          | loading                 | true or pending  | checking    |
//
// A reader who is also on the viewer list gets the reader app. The viewer entry read failing (e.g. the viewer rules
// not published yet) counts as false, so readers are never held up by it.
export type Role = 'checking' | 'signed-out' | 'reader' | 'viewer' | 'not-on-list';
export type ViewerEntry = 'pending' | boolean;
export type DataPhase = 'loading' | 'ready' | 'denied' | 'error';

export function roleFor(auth: 'disabled' | 'checking' | 'signed-out' | 'signed-in', forcedViewer: boolean, data: DataPhase, viewer: ViewerEntry): Role {
  if (auth === 'disabled') return forcedViewer ? 'viewer' : 'reader';
  if (auth === 'checking') return 'checking';
  if (auth === 'signed-out') return 'signed-out';
  if (data === 'ready' || data === 'error') return 'reader';
  if (data === 'denied') return viewer === 'pending' ? 'checking' : viewer ? 'viewer' : 'not-on-list';
  return viewer === false ? 'reader' : 'checking';
}
