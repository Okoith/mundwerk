/** What the administration shows about the paid API. Costs in dollars. */
export interface MonthUsage {
  /** "2026-12" */
  month: string;
  cost: number;
  calls: number;
  /** At least one call was cut off, so the most it can have cost is counted. */
  hasEstimate: boolean;
  people: {
    /** Empty for the trial by hand and for accounts that are gone. */
    id: string | null;
    name: string | null;
    calls: number;
    cost: number;
  }[];
}

export interface AiUsage {
  model: string;
  /** Why nothing can be tidied up at all, or null. */
  problem: string | null;
  /** Why the latest call failed, if an admin can do something about it. */
  lastFailure: string | null;
  /** Dollars in a month, for everyone together. */
  monthLimit: number;
  /** Calls per person and day. */
  dayLimit: number;
  months: MonthUsage[];
}

export const MAX_MONTH_LIMIT = 100;
export const MAX_DAY_LIMIT = 200;
