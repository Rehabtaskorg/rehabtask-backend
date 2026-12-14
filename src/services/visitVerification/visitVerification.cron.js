import { prisma } from "../../config/prisma.js";
import { logger } from "../../config/logger.js";
import {
    BOOKING_STATUS, SESSION_STATUS, TIME_MS,
    VISIT_STATUS, VISIT_EXTENSION_STATUS, VISIT_AUDIT_ACTIONS,
    VISIT_NOTIFICATION_EVENTS as EVENTS, VISIT_DEADLINE_REMINDER_HOURS,
} from "../../utils/constants.js";
import { notifyVisitEvent } from "../visitNotification.service.js";
import { nextDeadlineReminderHours } from "../../utils/visitDeadline.js";
import {
    VISIT_INCLUDE, ACTOR_ROLE, recordVisitAudit, claimVisitTransition,
    buildNotificationData, releaseVisitPayment,
} from "./visitVerification.helpers.js";

const OPEN_STATUSES = [VISIT_STATUS.PENDING, VISIT_STATUS.NEEDS_CORRECTION];

/**
 * Visits whose booking was cancelled are closed out without releasing money —
 * the cancellation flow owns the refund.
 */
const cancelVisitsOnCancelledBookings = async () => {
    const visits = await prisma.visitLog.findMany({
        where: { verificationStatus: { in: OPEN_STATUSES }, booking: { status: BOOKING_STATUS.CANCELLED } },
        select: { id: true, bookingId: true, verificationStatus: true },
    });
    let cancelled = 0;
    for (const visit of visits) {
        const won = await prisma.$transaction(async (tx) => {
            const ok = await claimVisitTransition(tx, visit.id, OPEN_STATUSES, {
                verificationStatus: VISIT_STATUS.CANCELLED,
                extensionStatus: VISIT_EXTENSION_STATUS.NONE,
            });
            if (ok) {
                await recordVisitAudit(tx, {
                    visit, action: VISIT_AUDIT_ACTIONS.CANCELLED, fromStatus: visit.verificationStatus,
                    toStatus: VISIT_STATUS.CANCELLED, actorRole: ACTOR_ROLE.SYSTEM, details: { reason: "Booking cancelled" },
                });
            }
            return ok;
        });
        if (won) cancelled += 1;
    }
    return cancelled;
};

/**
 * A pending visit whose session was already confirmed through the legacy
 * /sessions/:id/confirm endpoint is reconciled to APPROVED (no second payout).
 */
const reconcileLegacyConfirmed = async (visit) => {
    const won = await prisma.$transaction(async (tx) => {
        const ok = await claimVisitTransition(tx, visit.id, [VISIT_STATUS.PENDING], {
            verificationStatus: VISIT_STATUS.APPROVED,
            verifiedBy: visit.booking.customer.userId,
            verifiedAt: new Date(),
            releasedAt: new Date(),
        });
        if (ok) {
            await recordVisitAudit(tx, {
                visit, action: VISIT_AUDIT_ACTIONS.APPROVED, fromStatus: VISIT_STATUS.PENDING, toStatus: VISIT_STATUS.APPROVED,
                actorId: visit.booking.customer.userId, actorRole: ACTOR_ROLE.SYSTEM,
                details: { note: "Session was confirmed via the session confirm endpoint; visit reconciled." },
            });
        }
        return ok;
    });
    return won ? "reconciled" : "skipped";
};

const autoReleaseOne = async (visit) => {
    if (visit.booking.status === BOOKING_STATUS.CANCELLATION_REQUESTED) return "skipped"; // wait for the cancellation decision
    if (visit.session.status === SESSION_STATUS.CONFIRMED_BY_CUSTOMER) return reconcileLegacyConfirmed(visit);
    if (visit.session.status !== SESSION_STATUS.COMPLETED_BY_THERAPIST) {
        logger.warn("[VisitAutoRelease] Pending visit has unexpected session status — skipping", { visitLogId: visit.id, sessionStatus: visit.session.status });
        return "skipped";
    }

    const now = new Date();
    const won = await prisma.$transaction(async (tx) => {
        const ok = await claimVisitTransition(
            tx, visit.id, [VISIT_STATUS.PENDING],
            { verificationStatus: VISIT_STATUS.AUTO_RELEASED, releasedAt: now, extensionStatus: visit.extensionStatus === VISIT_EXTENSION_STATUS.PENDING ? VISIT_EXTENSION_STATUS.NONE : visit.extensionStatus },
            { reviewDeadline: { lt: now } }
        );
        if (ok) {
            await recordVisitAudit(tx, {
                visit, action: VISIT_AUDIT_ACTIONS.AUTO_RELEASED, fromStatus: VISIT_STATUS.PENDING, toStatus: VISIT_STATUS.AUTO_RELEASED,
                actorRole: ACTOR_ROLE.SYSTEM, details: { reviewDeadline: visit.reviewDeadline },
            });
        }
        return ok;
    });
    if (!won) return "skipped"; // approved / corrected / extended concurrently

    await releaseVisitPayment(visit, { actorId: null, actorRole: ACTOR_ROLE.SYSTEM });

    const released = { ...visit, verificationStatus: VISIT_STATUS.AUTO_RELEASED };
    notifyVisitEvent(EVENTS.AUTO_RELEASED, visit.booking.therapist.userId, buildNotificationData(released, "therapist"));
    notifyVisitEvent(EVENTS.AUTO_RELEASED, visit.booking.customer.userId, buildNotificationData(released, "agency"));
    return "released";
};

/**
 * Cron (every 15 min): auto-release every pending visit whose review deadline
 * has passed, and close out visits on cancelled bookings.
 *
 * @returns {Promise<{ released: number, reconciled: number, skipped: number, failed: number, cancelled: number }>}
 */
export const autoReleaseOverdueVisits = async () => {
    const cancelled = await cancelVisitsOnCancelledBookings();

    // Served by the partial index on review_deadline WHERE status = PENDING.
    const overdue = await prisma.visitLog.findMany({
        where: { verificationStatus: VISIT_STATUS.PENDING, reviewDeadline: { lt: new Date() } },
        include: VISIT_INCLUDE,
        orderBy: { reviewDeadline: "asc" },
        take: 200,
    });

    const summary = { released: 0, reconciled: 0, skipped: 0, failed: 0, cancelled };
    // Sequential on purpose: each release hits Stripe and the per-booking
    // payout math reads the payment row, so parallel releases on one booking race.
    for (const visit of overdue) {
        try {
            summary[await autoReleaseOne(visit)] += 1;
        } catch (err) {
            summary.failed += 1;
            logger.error("[VisitAutoRelease] Failed to auto-release visit", { visitLogId: visit.id, error: err.message });
        }
    }
    if (overdue.length || cancelled) logger.info("[VisitAutoRelease] Run complete", summary);
    return summary;
};

/**
 * Cron (every 15–60 min): email + SMS the agency at 48h / 24h / 3h remaining
 * before the review deadline. Payment auto-releases when the countdown hits 0.
 *
 * @returns {Promise<{ notified: number, byMilestone: Record<string, number> }>}
 */
export const notifyApproachingDeadlines = async () => {
    const now = new Date();
    const maxHours = Math.max(...VISIT_DEADLINE_REMINDER_HOURS);
    const horizon = new Date(now.getTime() + maxHours * TIME_MS.ONE_HOUR);

    const visits = await prisma.visitLog.findMany({
        where: {
            verificationStatus: VISIT_STATUS.PENDING,
            reviewDeadline: { gt: now, lte: horizon },
        },
        include: VISIT_INCLUDE,
        take: 500,
    });

    const byMilestone = Object.fromEntries(VISIT_DEADLINE_REMINDER_HOURS.map((h) => [String(h), 0]));
    let notified = 0;

    for (const visit of visits) {
        const remainingMs = new Date(visit.reviewDeadline).getTime() - now.getTime();
        const hours = nextDeadlineReminderHours(remainingMs, visit.deadlineRemindersSent ?? []);
        if (hours == null) continue;

        // Compare-and-set: only one cron worker can claim this milestone.
        const won = await claimVisitTransition(
            prisma,
            visit.id,
            [VISIT_STATUS.PENDING],
            { deadlineRemindersSent: { push: hours } },
            { NOT: { deadlineRemindersSent: { has: hours } } }
        );
        if (!won) continue;

        notifyVisitEvent(
            EVENTS.APPROACHING_DEADLINE,
            visit.booking.customer.userId,
            buildNotificationData(visit, "agency", {
                hoursRemaining: hours,
                remaining: `${hours} hour${hours === 1 ? "" : "s"}`,
            })
        );
        byMilestone[String(hours)] += 1;
        notified += 1;
    }

    if (notified) logger.info("[VisitDeadlineReminder] Deadline reminders sent", { notified, byMilestone });
    return { notified, byMilestone };
};
