import { createContext } from 'react';

/** Speed of an entrance starting now (lib/pageEntrance.ts): 1 = full, less = faster, 0 = show at once. Set by <Layout>. */
export const EntranceContext = createContext(1);
