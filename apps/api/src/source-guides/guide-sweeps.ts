import { recoverOnDemandGuides, sweepOrphanedSourceGuides } from "@everlast-lm/db";
import type { Database } from "@everlast-lm/db";
import type { RestartSweep } from "../lifecycle/lifecycle.service.ts";

/**
 * D16 restart sweeps of the Source Guide feature (FR-SI-02; [018-curation-text-studio] T043): run before the API
 * listens and before the Ready watcher's first tick. Orphaned `GuidePending` rows of a stopped process are dropped
 * (the next Ready dispatch or poll regenerates them) and open on-demand admissions are released, keeping their
 * start times in the rolling hourly window.
 */
export const SOURCE_GUIDE_RESTART_SWEEPS: readonly RestartSweep[] = [
  {
    name: "source-guides.orphaned-pending",
    run: async (database: Database): Promise<void> => {
      await sweepOrphanedSourceGuides(database);
    },
  },
  {
    name: "source-guides.admissions",
    run: async (database: Database): Promise<void> => {
      await recoverOnDemandGuides(database);
    },
  },
];
