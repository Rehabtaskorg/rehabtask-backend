import { autoReleaseOverdueVisits, notifyApproachingDeadlines } from "../services/visitVerification/index.js";

/**
 * Auto-release pending visits past their review deadline (Cloud Scheduler, every 15 min).
 * Also closes out visits on cancelled bookings.
 */
export const runVisitAutoRelease = () => autoReleaseOverdueVisits();

/**
 * Agency deadline reminders at 48h / 24h / 3h remaining (Cloud Scheduler).
 * Prefer every 15 minutes so the 3-hour reminder is timely; hourly still works.
 */
export const runVisitDeadlineReminders = () => notifyApproachingDeadlines();
