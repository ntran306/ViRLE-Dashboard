import { useState, useSyncExternalStore } from 'react';
import ui from '../components/ui.module.css';
import { createLabApi } from '../data/labApi.ts';
import { saveBlob } from '../export/download.ts';
import { tutorKeys } from './keyStore.ts';

/**
 * The laptop's own file of questions with answer text, saved straight from the tutor on this computer. Only there: the
 * dashboard's downloads never hold any text. A plain link would be refused (it can't send the key).
 */
export function AnswersCsv() {
  const { key } = useSyncExternalStore(tutorKeys.subscribe, tutorKeys.get);
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  if (key === null) return null;
  const save = async () => {
    setState('busy');
    const r = await createLabApi(key).answersCsv();
    if (r.kind === 'ok') { saveBlob('virle-tutor-review.csv', r.value); setState('idle'); return; }
    if (r.kind === 'forbidden') tutorKeys.refuse(key);
    setState(r.kind === 'refused' && r.code === 'not_found' ? 'The tutor on this computer isn’t keeping answers.' : 'The tutor on this computer didn’t answer. Try again.');
  };
  return (
    <p className={ui.note}>
      <button type="button" className={ui.linkButton} disabled={state === 'busy'} onClick={() => void save()}>Save the laptop’s answers with their text (CSV)</button>
      {' '}The file holds what the tutor said: keep it on this laptop.
      {state !== 'idle' && state !== 'busy' ? <span role="alert"> {state}</span> : null}
    </p>
  );
}
