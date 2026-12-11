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

describe('pairing by number', () => {
  it('autoPairTopic is the id after pre<n>_ / post<n>_', () => {
    expect(autoPairTopic('m2_pre1_lower_back_sensor')).toBe('lower_back_sensor');
    expect(autoPairTopic('post1_legal_compliance')).toBe('legal_compliance');
    expect(autoPairTopic('m1_reba_trunk')).toBeNull();
  });
  it('pre #N pairs with post #N in the same module whatever the topics; a question without a partner is unpaired', () => {
    const r = pairQuestions(QS, defaultConfig);
    expect(r.pairs.map((p) => `${p.module}:${p.preId}→${p.postId}`)).toEqual([
      'M2:m2_pre1_lower_back_sensor→m2_post1_emg_sensor_placement', 'M2:m2_pre3_multi_sensor_suite→m2_post3_multi_sensor_suite',
      'M4:pre1_data_privacy→post1_legal_compliance',
    ]);
    expect(r.unpaired.map((x) => x.questionId)).toEqual(['pre2_mandatory_use']);
  });
  it('the same number in another module is not a pair', () => {
    const r = pairQuestions([q('m1_pre1_a', 'M1', 'pre'), q('m2_post1_a', 'M2', 'post')], defaultConfig);
    expect(r.pairs).toEqual([]);
    expect(r.unpaired).toHaveLength(2);
  });
  it('an explicit config pair overrides the pairing by number', () => {
    const cfg: ModulesConfig = { ...defaultConfig, questionPairs: [{ module: 'M2', pre: 'm2_pre1_lower_back_sensor', post: 'm2_post3_multi_sensor_suite' }] };
    const r = pairQuestions(QS, cfg);
    expect(r.pairs.map((p) => `${p.preId}→${p.postId}`)).toEqual(['m2_pre1_lower_back_sensor→m2_post3_multi_sensor_suite', 'pre1_data_privacy→post1_legal_compliance']);
    expect(r.unpaired.map((x) => x.questionId)).toEqual(['m2_post1_emg_sensor_placement', 'm2_pre3_multi_sensor_suite', 'pre2_mandatory_use']);
  });
  it('modules.json has no topic rule', () => {
    expect('pairRequiresSameTopic' in defaultConfig).toBe(false);
  });
});

describe('modules.json pairs (the real question set)', () => {
  const ids = (m: QuestionMeta['module'], pre: string[], post: string[]) => [...pre.map((x) => q(x, m, 'pre')), ...post.map((x) => q(x, m, 'post'))];
  const REAL: QuestionMeta[] = [
    ...ids('M1', ['m1_pre1_posture', 'm1_pre2_risk_class', 'm1_pre3_controls'], ['m1_post1_posture', 'm1_post2_risk_class', 'm1_post3_controls']),
    ...ids('M2', ['m2_pre1_lower_back_sensor', 'm2_pre2_trunk_flexion_risk', 'm2_pre3_multi_sensor_suite'], ['m2_post1_emg_sensor_placement', 'm2_post2_shoulder_flexion_risk', 'm2_post3_multi_sensor_suite']),
    ...ids('M3', ['m3_pre1_exoskeleton_type', 'm3_pre2_harness_misalignment', 'm3_pre3_deployment_hazard'], ['m3_post1_exoskeleton_type', 'm3_post2_hinge_adjustment', 'm3_post3_deployment_hazard']),
    ...ids('M4', ['pre1_data_privacy', 'pre2_mandatory_use', 'pre3_modification_liability'], ['post1_legal_compliance', 'post2_incident_data', 'post3_worker_trust']),
  ];
  it('M1–M3 pair by number, M4 by its three explicit pairs: 12 pairs, none unpaired', () => {
    const r = pairQuestions(REAL, defaultConfig);
    expect(r.pairs).toHaveLength(12);
    expect(r.unpaired).toEqual([]);
    const num = (id: string) => /(?:pre|post)(\d+)/.exec(id)?.[1];
    expect(r.pairs.filter((p) => p.module !== 'M4').every((p) => num(p.preId) === num(p.postId))).toBe(true);
    expect(r.pairs.filter((p) => p.module === 'M4').map((p) => `${p.preId}→${p.postId}`)).toEqual([
      'pre1_data_privacy→post2_incident_data', 'pre2_mandatory_use→post3_worker_trust', 'pre3_modification_liability→post1_legal_compliance',
    ]);
  });
  it('the M4 pairs carry their topics', () => {
    expect(defaultConfig.questionPairs.map((p) => `${p.module} ${p.pre}→${p.post}: ${p.topic}`)).toEqual([
      'M4 pre1_data_privacy→post2_incident_data: worker data privacy',
      'M4 pre2_mandatory_use→post3_worker_trust: worker trust / buy-in',
      'M4 pre3_modification_liability→post1_legal_compliance: liability for modifying gear',
    ]);
  });
});
