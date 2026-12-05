// Plain-language names of the learning measures, used for every header, tile and axis, each with its exact
// definition for the `title` tooltip. One source, so a table and a chart never name the same number differently.

export const TERMS = {
  improvement: {
    label: 'Avg. improvement (pre → post)',
    short: 'Avg. improvement',
    def: 'Mean of post-test % − pre-test %, in percentage points, over people with both a pre-test and a post-test score.',
  },
  gain: {
    label: 'Learning gain',
    short: 'Learning gain',
    def: 'Normalized gain g = (post % − pre %) / (100 − pre %), averaged over people with both scores. 0 = no change, '
      + '1 = learned everything they could, below 0 = scored lower after. People with a perfect pre-test have none.',
  },
  paired: {
    label: 'People with pre + post',
    short: 'With pre + post',
    def: 'Sessions with both a pre-test and a post-test score in the module (paired sessions).',
  },
  likelyRange: {
    label: 'line = likely range (shown from 10 people)',
    def: '95 % confidence interval of the mean, drawn when at least 10 people have both a pre-test and a post-test score.',
  },
} as const;
