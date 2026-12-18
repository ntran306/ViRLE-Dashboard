import { useContext } from 'react';
import { describeLabelFilter } from '../model/labels.ts';
import { AnalysisContext } from '../state/AnalysisContext.ts';
import { useLabels } from './LabelsContext.ts';

/** "Labels: any of Pilot · none of Excluded" while a custom-label filter is applied; "" otherwise (or labels hidden). */
export function useLabelFilterCaption(): string {
  const a = useContext(AnalysisContext);
  const { visible, data } = useLabels();
  if (!a || !visible) return '';
  const text = describeLabelFilter(a.labelFilter, data.defs);
  return text ? `L${text.slice(1)}` : '';
}
