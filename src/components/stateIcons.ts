// One icon per state, wherever the state is shown in the page's own UI (badges, chips, filters, legends of HTML
// marks). Chart marks drawn by Plot keep their text glyphs (✓ ⏏ ⏱), and so do the legends that explain them.
import { CircleArrowRight, CircleCheck, CircleDashed, CircleHelp, CircleX, Clock, LogOut, type LucideIcon } from 'lucide-react';
import type { ModuleState, SessionStatus } from '../model/index.ts';

export const STATUS_ICON: Record<SessionStatus, LucideIcon> = {
  completed: CircleCheck,
  quit_early: LogOut,
  in_progress: CircleDashed,
  stale: Clock,
  unknown: CircleHelp,
};

export const MODULE_STATE_ICON: Record<ModuleState, LucideIcon | null> = {
  completed: CircleCheck,
  in_progress: CircleDashed,
  moved_on: CircleArrowRight,
  left: LogOut,
  not_started: null,
};

export const RESULT_ICON = { correct: CircleCheck, wrong: CircleX } as const;
