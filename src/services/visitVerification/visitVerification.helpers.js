import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { NotFoundError, AuthorizationError, ConflictError } from "../../utils/errors.js";
import { VISIT_AUDIT_ACTIONS, VISIT_STATUS } from "../../utils/constants.js";
import { formatRemaining, msUntilDeadline } from "../../utils/visitDeadline.js";
import { confirmSessionByCustomer } from "../session.service.js";

/** Relations every visit-verification operation needs. */
export const VISIT_INCLUDE = {
    session: { select: { id: true, sessionNumber: true, status: true, scheduledDate: true, visitTitle: true } },
    booking: {
        select: {
            id: true,
            status: true,
            customerId: true,
            therapistId: true,
            scheduledDate: true,
            rate: true,
            visitType: true,
            customer: { select: { id: true, userId: true, fullName: true, agencyName: true } },
            therapist: { select: { id: true, userId: true, fullName: true } },
            patient: { select: { id: true, fullName: true } },
            // EMR system for the case (TherapyBoss, Axxess, etc.) comes from the request.
            offer: { select: { request: { select: { emr: true } } } },
        },
    },
};

export const ACTOR_ROLE = Object.freeze({ THERAPIST: "therapist", AGENCY: "agency", SYSTEM: "system" });

/**
 * @param {string} visitLogId
 * @param {import("@prisma/client").Prisma.TransactionClient} [client]
 */
export const loadVisitOrThrow = async (visitLogId, client = prisma) => {
    const visit = await client.visitLog.findUnique({ where: { id: visitLogId }, include: VISIT_INCLUDE });
    if (!visit) throw new NotFoundError("Visit not found", "VISIT_NOT_FOUND");
    return visit;
};

export const assertTherapistOwnsVisit = (visit, therapistProfileId) => {
    if (!therapistProfileId || visit.booking.therapistId !== therapistProfileId) {
        throw new AuthorizationError("You do not have access to this visit", "VISIT_FORBIDDEN");
    }
};

export const assertAgencyOwnsVisit = (visit, customerProfileId) => {
    if (!customerProfileId || visit.booking.customerId !== customerProfileId) {
        throw new AuthorizationError("You do not have access to this visit", "VISIT_FORBIDDEN");
    }
};

/** Explains why a visit is no longer actionable, as a typed 409. */
export const assertVisitStatus = (visit, allowed, actionLabel) => {
    if (allowed.includes(visit.verificationStatus)) return;
    const messages = {
        [VISIT_STATUS.AUTO_RELEASED]: "This visit was already auto-released after the review deadline passed.",
        [VISIT_STATUS.APPROVED]: "This visit has already been approved and paid.",
        [VISIT_STATUS.CANCELLED]: "This visit was cancelled because the booking was cancelled.",
        [VISIT_STATUS.NEEDS_CORRECTION]: "This visit is waiting for the therapist's correction.",
        [VISIT_STATUS.PENDING]: "This visit is waiting for agency verification.",
    };
    throw new ConflictError(
        `Cannot ${actionLabel}: ${messages[visit.verificationStatus] ?? "invalid visit status."}`,
        `VISIT_${visit.verificationStatus}`
    );
};

/**
 * Append a row to the immutable visit_verification_logs trail.
 *
 * @param {import("@prisma/client").Prisma.TransactionClient} client
 * @param {{ visit: { id: string, bookingId: string }, action: string, fromStatus?: string|null,
 *           toStatus?: string|null, actorId?: string|null, actorRole: string, details?: object|null }} entry
 */
export const recordVisitAudit = (client, { visit, action, fromStatus = null, toStatus = null, actorId = null, actorRole, details = null }) =>
    client.visitVerificationLog.create({
        data: { visitLogId: visit.id, bookingId: visit.bookingId, action, fromStatus, toStatus, actorId, actorRole, details },
    });

/**
 * Compare-and-set a visit transition. Only succeeds if the row is still in
 * one of `fromStatuses` (plus any `extraWhere`), so two concurrent actors —
 * e.g. an agency approving while the cron auto-releases — can never both win.
 *
 * @returns {Promise<boolean>} true when this caller won the transition
 */
export const claimVisitTransition = async (client, visitLogId, fromStatuses, data, extraWhere = {}) => {
    const { count } = await client.visitLog.updateMany({
        where: { id: visitLogId, verificationStatus: { in: fromStatuses }, ...extraWhere },
        data,
    });
    return count === 1;
};

const formatDateTime = (value) =>
    value
        ? `${new Date(value).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`
        : "";

const formatDate = (value) =>
    value ? new Date(value).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" }) : "";

/** Deep links used in notifications. */
export const visitLinks = (visit) => ({
    therapist: `${env.FRONTEND_URL}/therapist/bookings/${visit.bookingId}?visit=${visit.id}`,
    agency: `${env.FRONTEND_URL}/customer/visit-verification?visit=${visit.id}`,
});

/**
 * Notification payload shared by every visit event.
 *
 * @param {object} visit - Visit loaded with VISIT_INCLUDE
 * @param {"therapist"|"agency"} audience - Picks the deep link
 * @param {object} [extra]
 */
export const buildNotificationData = (visit, audience, extra = {}) => ({
    visitLogId: visit.id,
    bookingId: visit.bookingId,
    shortId: visit.bookingId.slice(0, 8),
    patientName: visit.booking.patient?.fullName ?? null,
    visitDateLabel: formatDate(visit.actualVisitDate),
    emrReferenceId: visit.emrReferenceId,
    deadlineLabel: formatDateTime(visit.reviewDeadline),
    remaining: visit.verificationStatus === VISIT_STATUS.PENDING ? formatRemaining(visit.reviewDeadline) : null,
    link: visitLinks(visit)[audience],
    ...extra,
});

/**
 * Shape a visit for API responses: adds remaining-time fields and the
 * derived status progression used by both UIs.
 * Raw GCS path/bucket stay server-side — clients use GET .../document.
 */
const summarizeStoredDocument = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    const fileName = raw.fileName ?? raw.documentFileName;
    if (!fileName) return null;
    return {
        fileName,
        mimeType: raw.mimeType ?? raw.documentMimeType ?? null,
        fileSize: raw.fileSize ?? raw.documentFileSize ?? null,
    };
};

export const serializeVisit = (visit) => {
    const isPending = visit.verificationStatus === VISIT_STATUS.PENDING;
    const {
        submitter, verifier,
        documentUrl, documentBucket, documentFileName, documentMimeType, documentFileSize,
        agencySupportingDocument,
        ...rest
    } = visit;
    return {
        ...rest,
        document: documentUrl
            ? { fileName: documentFileName, mimeType: documentMimeType, fileSize: documentFileSize }
            : null,
        agencySupportingDocument: summarizeStoredDocument(agencySupportingDocument),
        submittedByName: submitter?.therapistProfile?.fullName ?? undefined,
        verifiedByName: verifier ? verifier.customerProfile?.agencyName ?? verifier.customerProfile?.fullName ?? null : undefined,
        remainingMs: isPending ? msUntilDeadline(visit.reviewDeadline) : null,
        remainingLabel: isPending ? formatRemaining(visit.reviewDeadline) : null,
    };
};

/**
 * Release the escrowed share for a verified visit by confirming its session —
 * reusing the existing per-session payout path (Stripe transfer with an
 * idempotency key, SessionPayout unique per session, booking completion).
 * Records the payout outcome in the visit audit trail. A failed transfer
 * leaves the session confirmed without a payout, which the auto-confirm job's
 * stuck-payout recovery retries.
 *
 * @param {object} visit - Visit loaded with VISIT_INCLUDE
 * @param {{ actorId: string|null, actorRole: string }} actor
 */
export const releaseVisitPayment = async (visit, { actorId, actorRole }) => {
    await confirmSessionByCustomer(visit.sessionId, visit.booking.customerId);

    const payout = await prisma.sessionPayout.findUnique({
        where: { sessionId: visit.sessionId },
        select: { id: true, therapistPayout: true, stripeTransferId: true },
    });

    await recordVisitAudit(prisma, {
        visit,
        action: payout ? VISIT_AUDIT_ACTIONS.PAYOUT_RELEASED : VISIT_AUDIT_ACTIONS.PAYOUT_FAILED,
        actorId,
        actorRole,
        details: payout
            ? { sessionPayoutId: payout.id, amount: payout.therapistPayout, stripeTransferId: payout.stripeTransferId }
            : { note: "No payout recorded yet (payment not in escrow or transfer failed). Auto-confirm recovery will retry." },
    }).catch((err) => logger.error("[VisitVerification] Payout audit write failed", { visitLogId: visit.id, error: err.message }));

    return payout;
};
