// `/tutor` (PLAN §16.1): how learners use the AI tutor. No build sends tutor events yet, so this says so and points to
// pairing.
import { Link } from 'react-router';
import ui from '../components/ui.module.css';
import { useLinkTo } from '../state/url.ts';
import { TutorTabs } from '../tutor/TutorTabs.tsx';

export function TutorPage() {
  const to = useLinkTo();
  return (
    <main className={ui.page}>
      <TutorTabs active="insights" />
      <div className={ui.pageHead}><h1>AI tutor</h1></div>
      <div className={ui.notice}>
        <strong>No tutor sessions yet.</strong>
        <p>Questions, ratings and response times will appear here once headsets run a build with the AI tutor switched on.</p>
        <p style={{ marginBottom: 0 }}><Link className={ui.textLink} to={to('/tutor/pair')}>Pair headsets with the tutor</Link></p>
      </div>
    </main>
  );
}
