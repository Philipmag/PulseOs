/** True when this process should run queues, publishing and metrics polling. */
export const runsJobs = (): boolean =>
  process.env.PROCESS_ROLE === "worker" || process.env.PROCESS_ROLE === "all";
