// Study data vs dev trials. The automatic rule comes from modules.json `studyFilter`; a manual flag (a later
// `dashboardFlags/<runId>` record) overrides it both ways. Every study/dev decision goes through classifySession.
import { localDay } from './aggregate.ts';
import type { Session, StudyFilterConfig } from './types.ts';

/**
 * Why a session is a dev trial. schemaVersion 3 adds: `test_code` (logged in with 999999), `no_login` (participantIdSource
 * "none", participantId "nologin"), `headset_dev_trial` (the run row says `devTrial: true` and no other v3 reason applies).
 */
export type DevTrialReason = 'editor' | 'before_start' | 'low_participant_number' | 'test_code' | 'no_login' | 'headset_dev_trial'
  | 'excluded_id' | 'flagged';

/** A manual decision for one run; `devTrial: false` makes it study data whatever the rule says. */
export interface DevTrialFlag { devTrial: boolean; note?: string; by?: string; atMs?: number }

export interface StudyDecision {
  /** true = study data. */
  included: boolean;
  /** What decided it: the automatic rule, `includeRunIds`, or a manual flag. */
  source: 'auto' | 'include_id' | 'flag';
  /** Every rule the session failed (empty when included). */
  reasons: DevTrialReason[];
  /** The manual flag, when `source` is 'flag'. */
  flag?: DevTrialFlag;
}

export type StudySessionFields = Pick<Session, 'runId' | 'participantId' | 'environment' | 'startedMs'>
  & Partial<Pick<Session, 'participantIdSource' | 'headsetDevTrial' | 'devBuild'>>;

const PARTICIPANT = /^User(\d+)$/;
export const REASON_ORDER: readonly DevTrialReason[] = [
  'editor', 'before_start', 'low_participant_number', 'test_code', 'no_login', 'headset_dev_trial', 'excluded_id', 'flagged',
];

/**
 * Study filter v3 (PLAN §15.3 #2). Study data only if ALL hold: environment in `environments`; started on/after
 * `startedOnOrAfter` 00:00 local; the participant rule below; runId not in `excludeRunIds`. `includeRunIds` overrides
 * the rule; a manual flag overrides everything. No config = every session is study data.
 *
 * Participant rule, by the run row's `participantIdSource`:
 *
 * | participantIdSource          | rule                                                                  |
 * |------------------------------|-----------------------------------------------------------------------|
 * | typed                        | passes (a 6-digit study ID; the User<n> ≥ min rule does not apply)    |
 * | test_code                    | dev trial: test_code                                                  |
 * | none                         | dev trial: no_login                                                   |
 * | editor                       | dev trial: editor                                                     |
 * | absent / counter (old runs)  | participantId is `User<n>` with n ≥ `minParticipantNumber` (as before) |
 *
 * Then: run-row `devTrial: true` (e.g. a typed ID in the editor) → dev trial `headset_dev_trial` unless a reason above
 * already says why. `devBuild` is never read: every llmAssistant study run is a Development Build.
 */
export function classifySession(s: StudySessionFields, config: StudyFilterConfig | null | undefined, flag?: DevTrialFlag | null): StudyDecision {
  if (flag) return { included: !flag.devTrial, source: 'flag', reasons: flag.devTrial ? ['flagged'] : [], flag };
  if (!config) return { included: true, source: 'auto', reasons: [] };
  if (config.includeRunIds.includes(s.runId)) return { included: true, source: 'include_id', reasons: [] };
  const reasons: DevTrialReason[] = [];
  if (config.environments.length && !config.environments.includes(s.environment)) reasons.push('editor');
  if (config.startedOnOrAfter && localDay(s.startedMs) < config.startedOnOrAfter) reasons.push('before_start');
  const source = s.participantIdSource;
  if (source === 'test_code') reasons.push('test_code');
  else if (source === 'none') reasons.push('no_login');
  else if (source === 'editor') { if (!reasons.includes('editor')) reasons.push('editor'); }
  else if (source !== 'typed' && config.minParticipantNumber !== null) {
    const m = PARTICIPANT.exec(s.participantId);
    if (!m || Number(m[1]) < config.minParticipantNumber) reasons.push('low_participant_number');
  }
  if (s.headsetDevTrial === true && !reasons.some((r) => r === 'editor' || r === 'test_code' || r === 'no_login')) reasons.push('headset_dev_trial');
  if (config.excludeRunIds.includes(s.runId)) reasons.push('excluded_id');
  return { included: reasons.length === 0, source: 'auto', reasons };
}

/** classifySession for every session, by runId. `flags` is keyed by runId. */
export function classifySessions(
  sessions: readonly StudySessionFields[], config: StudyFilterConfig | null | undefined, flags?: ReadonlyMap<string, DevTrialFlag>,
): Map<string, StudyDecision> {
  return new Map(sessions.map((s) => [s.runId, classifySession(s, config, flags?.get(s.runId))]));
}

/** Short reason text for badges and lists, e.g. "before 2026-11-30". */
export function reasonLabel(r: DevTrialReason, config: StudyFilterConfig | null | undefined): string {
  switch (r) {
    case 'editor': return 'editor run';
    case 'before_start': return `before ${config?.startedOnOrAfter ?? 'the study start'}`;
    case 'low_participant_number': return `below User${config?.minParticipantNumber ?? '?'}`;
    case 'test_code': return 'test code';
    case 'no_login': return 'no login';
    case 'headset_dev_trial': return 'dev trial on the headset';
    case 'excluded_id': return 'excluded run id';
    case 'flagged': return 'flagged by hand';
  }
}

/** All reasons of a decision, e.g. "editor run, before 2026-11-30". */
export function reasonsText(d: StudyDecision, config: StudyFilterConfig | null | undefined): string {
  return d.reasons.map((r) => reasonLabel(r, config)).join(', ');
}

/**
 * The label (PLAN.md §12.3):
 *
 * | flag             | automatic rule | label                          |
 * |------------------|----------------|--------------------------------|
 * | none             | passes         | Study                          |
 * | none             | fails          | Dev trial (auto)               |
 * | devTrial: true   | any            | Dev trial · flagged by <by>    |
 * | devTrial: false  | any            | Study · confirmed by <by>      |
 *
 * `withAuthor: false` gives "Dev trial (flag)" / "Study (confirmed)" for headings that cover several flags.
 */
export function decisionLabel(d: StudyDecision, withAuthor = true): string {
  if (d.source !== 'flag') return d.included ? 'Study' : 'Dev trial (auto)';
  const by = withAuthor ? d.flag?.by : undefined;
  if (d.included) return by ? `Study · confirmed by ${by}` : 'Study (confirmed)';
  return by ? `Dev trial · flagged by ${by}` : 'Dev trial (flag)';
}

/** §12.3 `labelFor`: the label of one session given its flag (if any). */
export function labelFor(s: StudySessionFields, config: StudyFilterConfig | null | undefined, flag?: DevTrialFlag | null): string {
  return decisionLabel(classifySession(s, config, flag));
}
