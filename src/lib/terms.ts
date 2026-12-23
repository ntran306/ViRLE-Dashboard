// Plain-language names of the learning measures, used for every header, tile and axis, each with its exact
// definition for the `title` tooltip. One source, so a table and a chart never name the same number differently.

/** Beside a number from fewer people, sessions or answers than `smallN`: the greyed ones. */
export const FEW = 'only a few, read with care';

export const TERMS = {
  stale: {
    label: 'stale',
    def: 'Stale: the headset last said “in progress”, but nothing has come in since, so the session probably stopped without saying so.',
  },
  noRunRow: {
    label: 'no run row',
    def: 'Scenes arrived, but not the session’s own main row, so its start, status and headset are unknown.',
  },
  improvement: {
    label: 'Avg. improvement (pre → post)',
    short: 'Avg. improvement',
    def: 'Mean of post-test % − pre-test %, in percentage points, over people with both a pre-test and a post-test score (first attempts).',
  },
  gain: {
    label: 'Learning gain',
    short: 'Learning gain',
    def: 'Normalized gain g = (post % − pre %) / (100 − pre %) per person, averaged over people with both scores in the module '
      + '(first attempts). 0 = no change, 1 = learned everything they could, below 0 = scored lower after. People with a '
      + 'perfect pre-test have no gain: they are left out of the average and counted as "left out (100 % pre)".',
  },
  paired: {
    label: 'People with pre + post',
    short: 'With pre + post',
    def: 'Sessions with at least one graded pre-test answer and one graded post-test answer in the module (paired sessions). '
      + 'Mean pre, mean post, the improvement and the learning gain use only these sessions, and only each person\'s first attempt.',
  },
  likelyRange: {
    label: 'line = likely range (shown from 10 people)',
    def: '95 % confidence interval of the mean, drawn when at least 10 people have both a pre-test and a post-test score.',
  },
} as const;
