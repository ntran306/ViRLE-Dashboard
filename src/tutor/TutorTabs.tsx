import { Switcher } from '../components/Switcher.tsx';
import { useLinkTo } from '../state/url.ts';

/** The two pages of the Tutor section. The global filters stay in the links, so Insights keeps them. */
export function TutorTabs({ active }: { active: 'insights' | 'pair' }) {
  const to = useLinkTo();
  return (
    <Switcher
      label="Tutor pages" active={active}
      choices={[{ key: 'insights', label: 'Insights', to: to('/tutor') }, { key: 'pair', label: 'Pair headsets', to: to('/tutor/pair') }]}
    />
  );
}
