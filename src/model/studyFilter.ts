// Study data vs dev trials. The automatic rule comes from modules.json `studyFilter`; a manual flag (a later
// `dashboardFlags/<runId>` record) overrides it both ways. Every study/dev decision goes through classifySession.
import { localDay } from './aggregate.ts';
import type { Session, StudyFilterConfig } from './types.ts';

/** Why a session is a dev trial. */
export type DevTrialReason = 'editor' | 'before_start' | 'low_participant_number' | 'excluded_id' | 'flagged';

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

export type StudySessionFields = Pick<Session, 'runId' | 'participantId' | 'environment' | 'startedMs'>;

const PARTICIPANT = /^User(\d+)$/;
export const REASON_ORDER: readonly DevTrialReason[] = ['editor', 'before_start', 'low_participant_number', 'excluded_id', 'flagged'];

/**
 * Study data only if ALL hold: environment in `environments`; started on/after `startedOnOrAfter` 00:00 local;
 * participantId is `User<n>` with n ≥ `minParticipantNumber`; runId not in `excludeRunIds`. `includeRunIds`
 * overrides the rule; a flag overrides everything. No config = every session is study data.
 */
export function classifySession(s: StudySessionFields, config: StudyFilterConfig | null | undefined, flag?: DevTrialFlag | null): StudyDecision {
  if (flag) return { included: !flag.devTrial, source: 'flag', reasons: flag.devTrial ? ['flagged'] : [], flag };
  if (!config) return { included: true, source: 'auto', reasons: [] };
  if (config.includeRunIds.includes(s.runId)) return { included: true, source: 'include_id', reasons: [] };
  const reasons: DevTrialReason[] = [];
  if (config.environments.length && !config.environments.includes(s.environment)) reasons.push('editor');
  if (config.startedOnOrAfter && localDay(s.startedMs) < config.startedOnOrAfter) reasons.push('before_start');
  if (config.minParticipantNumber !== null) {
    const m = PARTICIPANT.exec(s.participantId);
    if (!m || Number(m[1]) < config.minParticipantNumber) reasons.push('low_participant_number');
  }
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
