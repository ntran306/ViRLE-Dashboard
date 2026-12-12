// Optional survey score columns on Sessions (D4): off by default; the picked columns live in the URL as
// ?scores=SUS.c00,NASA-TLX.c01, so a link keeps them.
import { createElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Column } from '../components/DataTable.tsx';
import { fmtScore, scoreColumns, scoreValue } from '../model/surveyScores.ts';
import type { Session } from '../model/types.ts';
import { useSearchParams } from 'react-router';
import { useSurveys } from './SurveysContext.ts';
import { ScorePicker } from './SurveyViews.tsx';

const PARAM = 'scores';

/** Score columns for the Sessions table (the picked ones), and the picker that chooses them. */
export function useSurveyColumns(): { columns: Column<Session>[]; picker: ReactNode } {
  const { active } = useSurveys();
  const [params, setParams] = useSearchParams();
  const param = params.get(PARAM) ?? '';
  // The picked ids as one string, held here so quick toggles in a row all count (the URL updates after this render);
  // a URL change from elsewhere (Back, a link) replaces it.
  const [value, setValue] = useState(param);
  const [seen, setSeen] = useState(param);
  if (param !== seen) {
    setSeen(param);
    setValue(param);
  }
  useEffect(() => {
    if (value === param) return;
    setParams((prev) => {
      const out = new URLSearchParams(prev);
      if (value) out.set(PARAM, value); else out.delete(PARAM);
      return out;
    }, { replace: true });
  }, [value, param, setParams]);
  const all = useMemo(() => scoreColumns(active), [active]);
  const picked = useMemo(() => new Set(value.split(',').filter(Boolean)), [value]);
  const columns = useMemo(() => all.filter((c) => picked.has(c.id)).map((c): Column<Session> => ({
    key: `survey:${c.id}`, label: c.label, num: c.type === 'number', title: `${c.instrument} · ${c.label} (survey dataset in use)`,
    value: (s) => scoreValue(active, c, s.participantId) ?? null,
    render: (s) => fmtScore(scoreValue(active, c, s.participantId)),
  })), [all, picked, active]);
  const toggle = (id: string, on: boolean) => setValue((prev) => {
    const next = new Set(prev.split(',').filter(Boolean));
    if (on) next.add(id); else next.delete(id);
    return all.filter((c) => next.has(c.id)).map((c) => c.id).join(',');
  });
  const picker = all.length ? createElement(ScorePicker, { all, picked, toggle }) : null;
  return { columns, picker };
}
