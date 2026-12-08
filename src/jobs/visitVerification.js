import { autoReleaseOverdueVisits, notifyApproachingDeadlines } from "../services/visitVerification/index.js";

/**
 * Auto-release pending visits past their review deadline (Cloud Scheduler, every 15 min).
 * Also closes out visits on cancelled bookings.
 */
export const runVisitAutoRelease = () => autoReleaseOverdueVisits();

/** Approaching-deadline alerts to agencies (Cloud Scheduler, hourly). */
export const runVisitDeadlineReminders = () => notifyApproachingDeadlines();
