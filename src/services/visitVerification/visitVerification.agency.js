import { prisma } from "../../config/prisma.js";
import { logger } from "../../config/logger.js";
import { ConflictError } from "../../utils/errors.js";
import {
    BOOKING_STATUS, SESSION_STATUS,
    VISIT_STATUS, VISIT_EXTENSION_STATUS, VISIT_AUDIT_ACTIONS, VISIT_VERIFY_ACTIONS,
    VISIT_NOTIFICATION_EVENTS as EVENTS, VISIT_MAX_EXTENSIONS, VISIT_EXTENSION_DAYS,
} from "../../utils/constants.js";
import { notifyVisitEvent } from "../visitNotification.service.js";
import {
    VISIT_INCLUDE, ACTOR_ROLE, loadVisitOrThrow, assertAgencyOwnsVisit, assertVisitStatus,
    recordVisitAudit, claimVisitTransition, buildNotificationData, serializeVisit, releaseVisitPayment,
} from "./visitVerification.helpers.js";

const assertBookingNotCancelling = (visit) => {
    if (visit.booking.status === BOOKING_STATUS.CANCELLED || visit.booking.status === BOOKING_STATUS.CANCELLATION_REQUESTED) {
        throw new ConflictError(
            "This booking is cancelled or has a pending cancellation. Resolve the cancellation before verifying visits.",
            "BOOKING_CANCELLED"
        );
    }
};

/**
 * Agency approves a visit: marks it APPROVED, confirms the session and
 * releases that session's share of escrow to the therapist.
 *
 * Concurrency: the PENDING → APPROVED compare-and-set means an approve racing
 * the auto-release cron (or a double click) releases at most once.
 *
 * @param {string} visitLogId
 * @param {{ id: string, customerProfile: { id: string } }} user
 */
export const approveVisit = async (visitLogId, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    assertAgencyOwnsVisit(visit, user.customerProfile?.id);
    assertVisitStatus(visit, [VISIT_STATUS.PENDING], "approve this visit");
    assertBookingNotCancelling(visit);
    if (visit.session.status !== SESSION_STATUS.COMPLETED_BY_THERAPIST && visit.session.status !== SESSION_STATUS.CONFIRMED_BY_CUSTOMER) {
        throw new ConflictError(`The session is ${visit.session.status} and can't be approved.`, "SESSION_NOT_APPROVABLE");
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
        const won = await claimVisitTransition(tx, visitLogId, [VISIT_STATUS.PENDING], {
            verificationStatus: VISIT_STATUS.APPROVED,
            verifiedBy: user.id,
            verifiedAt: now,
            releasedAt: now,
            ...(visit.extensionStatus === VISIT_EXTENSION_STATUS.PENDING && { extensionStatus: VISIT_EXTENSION_STATUS.NONE }),
        });
        if (!won) throw new ConflictError("This visit was already verified or released. Please refresh.", "VISIT_CHANGED");
        await recordVisitAudit(tx, {
            visit,
            action: VISIT_AUDIT_ACTIONS.APPROVED,
            fromStatus: VISIT_STATUS.PENDING,
            toStatus: VISIT_STATUS.APPROVED,
            actorId: user.id,
            actorRole: ACTOR_ROLE.AGENCY,
        });
    });

    try {
        await releaseVisitPayment(visit, { actorId: user.id, actorRole: ACTOR_ROLE.AGENCY });
    } catch (err) {
        // The visit stays APPROVED (the agency's decision is recorded); the
        // payout is retried by the auto-confirm stuck-payout recovery once the
        // session is confirmed. Surface the problem in logs for ops.
        logger.error("[VisitVerification] Payment release after approval failed", { visitLogId, error: err.message });
    }

    const updated = await loadVisitOrThrow(visitLogId);
    notifyVisitEvent(EVENTS.APPROVED_RELEASED, updated.booking.therapist.userId, buildNotificationData(updated, "therapist"));
    return serializeVisit(updated);
};

/**
 * Agency sends the visit back to the therapist. The session moves to
 * in_revision, which pauses both auto-release and the legacy auto-confirm.
 *
 * @param {string} visitLogId
 * @param {{ reason: string, notes?: string|null }} correction
 * @param {{ id: string, customerProfile: { id: string } }} user
 */
export const requestCorrection = async (visitLogId, { reason, notes }, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    assertAgencyOwnsVisit(visit, user.customerProfile?.id);
    assertVisitStatus(visit, [VISIT_STATUS.PENDING], "request a correction");
    assertBookingNotCancelling(visit);

    const now = new Date();
    const trimmedNotes = notes?.trim() || null;
    const updated = await prisma.$transaction(async (tx) => {
        const won = await claimVisitTransition(tx, visitLogId, [VISIT_STATUS.PENDING], {
            verificationStatus: VISIT_STATUS.NEEDS_CORRECTION,
            correctionReason: reason,
            correctionNotes: trimmedNotes,
            correctionRequestedAt: now,
            extensionStatus: VISIT_EXTENSION_STATUS.NONE,
        });
        if (!won) throw new ConflictError("This visit was already verified or released. Please refresh.", "VISIT_CHANGED");

        await tx.session.update({
            where: { id: visit.sessionId },
            data: {
                status: SESSION_STATUS.IN_REVISION,
                revisionRequestedAt: now,
                revisionReason: [reason, trimmedNotes].filter(Boolean).join(": "),
                revisionCount: { increment: 1 },
                revisionDueBy: null,
            },
        });
        await recordVisitAudit(tx, {
            visit,
            action: VISIT_AUDIT_ACTIONS.CORRECTION_REQUESTED,
            fromStatus: VISIT_STATUS.PENDING,
            toStatus: VISIT_STATUS.NEEDS_CORRECTION,
            actorId: user.id,
            actorRole: ACTOR_ROLE.AGENCY,
            details: { reason, notes: trimmedNotes },
        });
        return tx.visitLog.findUnique({ where: { id: visitLogId }, include: VISIT_INCLUDE });
    }, { timeout: 10000 });

    notifyVisitEvent(
        EVENTS.CORRECTION_REQUESTED,
        updated.booking.therapist.userId,
        buildNotificationData(updated, "therapist", { reason: reason.replaceAll("_", " ").toLowerCase() + (trimmedNotes ? ` – ${trimmedNotes}` : "") })
    );
    return serializeVisit(updated);
};

/**
 * Single entry point for POST /visits/:id/verify.
 *
 * @param {string} visitLogId
 * @param {{ action: "APPROVE"|"REQUEST_CORRECTION", reason?: string, notes?: string }} body
 * @param {object} user
 */
export const verifyVisit = (visitLogId, body, user) =>
    body.action === VISIT_VERIFY_ACTIONS.APPROVE
        ? approveVisit(visitLogId, user)
        : requestCorrection(visitLogId, { reason: body.reason, notes: body.notes }, user);

/**
 * Agency asks the therapist for VISIT_EXTENSION_DAYS more review time. The
 * deadline only moves if the therapist approves.
 *
 * @param {string} visitLogId
 * @param {{ reason?: string|null }} body
 * @param {{ id: string, customerProfile: { id: string } }} user
 */
export const requestExtension = async (visitLogId, { reason }, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    assertAgencyOwnsVisit(visit, user.customerProfile?.id);
    assertVisitStatus(visit, [VISIT_STATUS.PENDING], "request an extension");
    assertBookingNotCancelling(visit);
    if (visit.extensionStatus === VISIT_EXTENSION_STATUS.PENDING) {
        throw new ConflictError("An extension request is already waiting for the therapist.", "EXTENSION_ALREADY_PENDING");
    }
    if (visit.extensionCount >= VISIT_MAX_EXTENSIONS) {
        throw new ConflictError(`This visit already has the maximum of ${VISIT_MAX_EXTENSIONS} extensions.`, "EXTENSION_LIMIT_REACHED");
    }
    if (visit.reviewDeadline && new Date(visit.reviewDeadline) <= new Date()) {
        throw new ConflictError("The review deadline has already passed.", "REVIEW_DEADLINE_PASSED");
    }

    const trimmedReason = reason?.trim() || null;
    const updated = await prisma.$transaction(async (tx) => {
        const won = await claimVisitTransition(
            tx,
            visitLogId,
            [VISIT_STATUS.PENDING],
            { extensionStatus: VISIT_EXTENSION_STATUS.PENDING, extensionReason: trimmedReason, extensionRequestedAt: new Date(), extensionRespondedAt: null },
            { extensionStatus: { not: VISIT_EXTENSION_STATUS.PENDING } }
        );
        if (!won) throw new ConflictError("This visit changed. Please refresh.", "VISIT_CHANGED");
        await recordVisitAudit(tx, {
            visit,
            action: VISIT_AUDIT_ACTIONS.EXTENSION_REQUESTED,
            actorId: user.id,
            actorRole: ACTOR_ROLE.AGENCY,
            details: { reason: trimmedReason, days: VISIT_EXTENSION_DAYS, extensionNumber: visit.extensionCount + 1 },
        });
        return tx.visitLog.findUnique({ where: { id: visitLogId }, include: VISIT_INCLUDE });
    });

    notifyVisitEvent(EVENTS.EXTENSION_REQUESTED, updated.booking.therapist.userId, buildNotificationData(updated, "therapist", { reason: trimmedReason ?? "" }));
    return serializeVisit(updated);
};
