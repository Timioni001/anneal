import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.daily("daily re-checks", { hourUTC: 4, minuteUTC: 17 }, internal.audits.startRechecks, { cursor: null });
crons.interval("delete leftover sandboxes", { minutes: 30 }, internal.node.cleanup.sweep, {});
export default crons;
