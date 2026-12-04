import { describe, expect, it } from 'vitest';
import { defaultConfig } from './config.ts';
import { autoPairTopic, pairQuestions, type QuestionMeta } from './pairs.ts';
import type { ModulesConfig } from './types.ts';

const q = (questionId: string, module: QuestionMeta['module'], phase: QuestionMeta['phase']): QuestionMeta => ({ questionId, module, phase });
// The real-data shape: same number, sometimes a different topic.
const QS: QuestionMeta[] = [
  q('m2_pre1_lower_back_sensor', 'M2', 'pre'), q('m2_post1_emg_sensor_placement', 'M2', 'post'),
  q('m2_pre3_multi_sensor_suite', 'M2', 'pre'), q('m2_post3_multi_sensor_suite', 'M2', 'post'),
  q('pre1_data_privacy', 'M4', 'pre'), q('post1_legal_compliance', 'M4', 'post'),
  q('pre2_mandatory_use', 'M4', 'pre'),
];

describe('pairRequiresSameTopic', () => {
  it('autoPairTopic is the id after pre<n>_ / post<n>_', () => {
    expect(autoPairTopic('m2_pre1_lower_back_sensor')).toBe('lower_back_sensor');
    expect(autoPairTopic('post1_legal_compliance')).toBe('legal_compliance');
    expect(autoPairTopic('m1_reba_trunk')).toBeNull();
  });
  it('on: only same-topic pairs are compared; the rest are listed, not reported as unpaired', () => {
    const r = pairQuestions(QS, defaultConfig);
    expect(r.pairs.map((p) => p.preId)).toEqual(['m2_pre3_multi_sensor_suite']);
    expect(r.differentTopic.map((p) => `${p.module}:${p.preId}→${p.postId}`)).toEqual([
      'M2:m2_pre1_lower_back_sensor→m2_post1_emg_sensor_placement', 'M4:pre1_data_privacy→post1_legal_compliance',
    ]);
    expect(r.unpaired.map((x) => x.questionId)).toEqual(['pre2_mandatory_use']);
  });
  it('off: the old behaviour pairs by number alone', () => {
    const r = pairQuestions(QS, { ...defaultConfig, pairRequiresSameTopic: false });
    expect(r.pairs).toHaveLength(3);
    expect(r.differentTopic).toEqual([]);
  });
  it('an explicit config pair is compared even when the topics differ', () => {
    const cfg: ModulesConfig = { ...defaultConfig, questionPairs: [{ module: 'M2', pre: 'm2_pre1_lower_back_sensor', post: 'm2_post1_emg_sensor_placement' }] };
    const r = pairQuestions(QS, cfg);
    expect(r.pairs.map((p) => p.preId)).toEqual(['m2_pre1_lower_back_sensor', 'm2_pre3_multi_sensor_suite']);
    expect(r.differentTopic.map((p) => p.preId)).toEqual(['pre1_data_privacy']);
  });
});
