import { prisma } from "../../config/prisma.js";
import { BadRequestError, NotFoundError, AuthorizationError, ConflictError } from "../../utils/errors.js";
import {
    BOOKING_STATUS, SESSION_STATUS, TIME_MS, USER_ROLES,
    VISIT_STATUS, VISIT_EXTENSION_STATUS, VISIT_EXTENSION_RESPONSES, VISIT_AUDIT_ACTIONS,
    VISIT_NOTIFICATION_EVENTS as EVENTS,
    VISIT_REVIEW_BUSINESS_DAYS, VISIT_RESUBMIT_REVIEW_BUSINESS_DAYS, VISIT_EXTENSION_DAYS,
    VISIT_MAX_BACKDATE_DAYS, VISIT_SUBMITTABLE_BOOKING_STATUSES,
    THERAPIST_DOCUMENTS_BUCKET, VISIT_DOCUMENTS_FOLDER, VISIT_DOCUMENT_MIME_TYPES, VISIT_DOCUMENT_MAX_BYTES,
} from "../../utils/constants.js";
import { calculateReviewDeadline } from "../../utils/visitDeadline.js";
import { notifyVisitEvent } from "../visitNotification.service.js";
import { buildDocumentPath, saveToGcs } from "../upload.service.js";
import { getSignedUrl, deleteFileFromStorage } from "../storage.service.js";
import { logger } from "../../config/logger.js";
import {
    VISIT_INCLUDE, ACTOR_ROLE, loadVisitOrThrow, assertTherapistOwnsVisit, assertVisitStatus,
    recordVisitAudit, claimVisitTransition, buildNotificationData, serializeVisit,
} from "./visitVerification.helpers.js";

/** Sessions a therapist can still log a visit against. */
const LOGGABLE_SESSION_STATUSES = [SESSION_STATUS.SCHEDULED, SESSION_STATUS.PENDING_SCHEDULE];
/** Allow small clock skew between the device and the server. */
const FUTURE_TOLERANCE_MS = 5 * TIME_MS.ONE_MINUTE;

const assertVisitDateAllowed = (actualVisitDate) => {
    const visitMs = new Date(actualVisitDate).getTime();
    const now = Date.now();
    if (visitMs > now + FUTURE_TOLERANCE_MS) {
        throw new BadRequestError("The visit date can't be in the future.", "VISIT_DATE_IN_FUTURE");
    }
    if (visitMs < now - VISIT_MAX_BACKDATE_DAYS * TIME_MS.TWENTY_FOUR_HOURS) {
        throw new BadRequestError(`Visits older than ${VISIT_MAX_BACKDATE_DAYS} days can't be logged. Contact support.`, "VISIT_DATE_TOO_OLD");
    }
};

/** Visit type from the catalog (by id) or the free-text name. */
const resolveVisitType = async ({ visitTypeId, visitType }) => {
    if (!visitTypeId) return { visitTypeId: null, visitType: visitType.trim() };
    const found = await prisma.visitType.findUnique({ where: { id: visitTypeId }, select: { id: true, name: true, isActive: true } });
    if (!found || !found.isActive) throw new BadRequestError("Unknown visit type", "INVALID_VISIT_TYPE");
    return { visitTypeId: found.id, visitType: found.name };
};

const toCheckInData = (checkIn) =>
    checkIn
        ? { checkInAt: checkIn.at ?? new Date(), checkInLatitude: checkIn.latitude, checkInLongitude: checkIn.longitude }
        : {};

/** Expected GCS path prefix for a therapist's visit docs on a booking. */
const visitDocPrefix = (userId, bookingId) =>
    `${userId}/${VISIT_DOCUMENTS_FOLDER}/${bookingId}/`;

/**
 * Validates that the client-supplied document path was uploaded by this therapist
 * for this booking (prevents attaching arbitrary GCS objects).
 */
const assertDocumentOwned = (document, userId, bookingId) => {
    if (!document?.path) throw new BadRequestError("A visit document is required.", "VISIT_DOCUMENT_REQUIRED");
    const prefix = visitDocPrefix(userId, bookingId);
    if (!document.path.startsWith(prefix)) {
        throw new BadRequestError("Invalid visit document. Please upload the file again.", "VISIT_DOCUMENT_INVALID");
    }
    if (!VISIT_DOCUMENT_MIME_TYPES.includes(document.mimeType)) {
        throw new BadRequestError("Invalid document type. Only PDF, JPEG, and PNG are allowed.", "VISIT_DOCUMENT_TYPE");
    }
};

const toDocumentData = (document) => ({
    documentUrl: document.path,
    documentBucket: document.bucket || THERAPIST_DOCUMENTS_BUCKET,
    documentFileName: document.fileName,
    documentMimeType: document.mimeType,
    documentFileSize: document.fileSize,
});

/**
 * Therapist uploads a visit supporting document (clinical note / EMR export)
 * before submitting the visit. Stored under visit-documents/{bookingId}/.
 *
 * @param {string} bookingId
 * @param {import("multer").File} file
 * @param {{ id: string, therapistProfile: { id: string } }} user
 */
export const uploadVisitDocument = async (bookingId, file, user) => {
    if (!file) throw new BadRequestError("A file is required", "FILE_REQUIRED");
    if (!VISIT_DOCUMENT_MIME_TYPES.includes(file.mimetype)) {
        throw new BadRequestError("Invalid file type. Only PDF, JPEG, and PNG are allowed.", "VISIT_DOCUMENT_TYPE");
    }
    if (file.size > VISIT_DOCUMENT_MAX_BYTES) {
        throw new BadRequestError("File too large. Maximum size is 25MB.", "VISIT_DOCUMENT_TOO_LARGE");
    }

    const booking = await loadBookingForSubmit(bookingId);
    assertBookingAcceptsVisits(booking, user.therapistProfile);

    const folder = `${VISIT_DOCUMENTS_FOLDER}/${bookingId}`;
    const filePath = buildDocumentPath(user.id, folder, file.originalname);
    await saveToGcs(THERAPIST_DOCUMENTS_BUCKET, filePath, file);

    return {
        path: filePath,
        bucket: THERAPIST_DOCUMENTS_BUCKET,
        fileName: file.originalname,
        mimeType: file.mimetype,
        fileSize: file.size,
    };
};

/**
 * Signed read URL for a visit's document. Booking participants only.
 *
 * @param {string} visitLogId
 * @param {object} user - req.user
 */
export const getVisitDocumentUrl = async (visitLogId, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    const isTherapist = user.therapistProfile?.id && visit.booking.therapistId === user.therapistProfile.id;
    const isAgency = user.customerProfile?.id && visit.booking.customerId === user.customerProfile.id;
    const isAdmin = user.role === USER_ROLES.ADMIN || user.role === USER_ROLES.SUB_ADMIN;
    if (!isTherapist && !isAgency && !isAdmin) {
        throw new AuthorizationError("You do not have access to this visit", "VISIT_FORBIDDEN");
    }
    if (!visit.documentUrl || !visit.documentBucket) {
        throw new NotFoundError("This visit has no document attached", "VISIT_DOCUMENT_NOT_FOUND");
    }
    const { signedUrl, expiresIn } = await getSignedUrl(visit.documentBucket, visit.documentUrl, 300);
    return {
        url: signedUrl,
        expiresIn,
        fileName: visit.documentFileName,
        mimeType: visit.documentMimeType,
        fileSize: visit.documentFileSize,
    };
};

const loadBookingForSubmit = async (bookingId) => {
    const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: {
            id: true, status: true, therapistId: true, scheduledDate: true,
            therapist: { select: { stripeAccountId: true, stripeOnboardingComplete: true } },
            sessions: {
                orderBy: { sessionNumber: "asc" },
                select: { id: true, sessionNumber: true, status: true, scheduledDate: true, visitLog: { select: { id: true, verificationStatus: true } } },
            },
        },
    });
    if (!booking) throw new NotFoundError("Booking not found", "BOOKING_NOT_FOUND");
    return booking;
};

const assertBookingAcceptsVisits = (booking, therapistProfile) => {
    if (!therapistProfile || booking.therapistId !== therapistProfile.id) {
        throw new AuthorizationError("You are not the therapist on this booking", "BOOKING_FORBIDDEN");
    }
    if (booking.status === BOOKING_STATUS.CANCELLED || booking.status === BOOKING_STATUS.CANCELLATION_REQUESTED) {
        throw new ConflictError("This booking is cancelled or pending cancellation, so visits can't be logged.", "BOOKING_CANCELLED");
    }
    if (!VISIT_SUBMITTABLE_BOOKING_STATUSES.includes(booking.status)) {
        throw new ConflictError(`Visits can't be logged while the booking is ${booking.status}.`, "BOOKING_NOT_ACTIVE");
    }
    if (!booking.therapist.stripeAccountId || !booking.therapist.stripeOnboardingComplete) {
        throw new BadRequestError(
            "You must connect and complete your Stripe account setup before logging a visit.",
            "STRIPE_NOT_CONNECTED"
        );
    }
};

/** Explains why a session already has a visit, or picks the next open one. */
const pickSession = (booking, sessionId) => {
    if (sessionId) {
        const session = booking.sessions.find((s) => s.id === sessionId);
        if (!session) throw new NotFoundError("Session not found on this booking", "SESSION_NOT_FOUND");
        if (session.visitLog) {
            const { verificationStatus } = session.visitLog;
            if (verificationStatus === VISIT_STATUS.NEEDS_CORRECTION) {
                throw new ConflictError("This visit needs a correction — edit it instead of submitting a new one.", "VISIT_NEEDS_CORRECTION");
            }
            if (verificationStatus === VISIT_STATUS.AUTO_RELEASED || verificationStatus === VISIT_STATUS.APPROVED) {
                throw new ConflictError("This visit was already verified and payment released, so it can't be resubmitted.", "VISIT_ALREADY_RELEASED");
            }
            throw new ConflictError("A visit has already been logged for this session.", "VISIT_ALREADY_SUBMITTED");
        }
        if (!LOGGABLE_SESSION_STATUSES.includes(session.status)) {
            throw new ConflictError(`This session is ${session.status} and can't take a visit log.`, "SESSION_NOT_LOGGABLE");
        }
        return session;
    }
    const next = booking.sessions.find((s) => !s.visitLog && LOGGABLE_SESSION_STATUSES.includes(s.status));
    if (!next) throw new ConflictError("Every visit on this booking has already been logged.", "NO_OPEN_SESSIONS");
    return next;
};

/**
 * Therapist logs a visit for a booking session. Moves the session to
 * completed_by_therapist, starts the agency review clock and notifies the agency.
 *
 * @param {string} bookingId
 * @param {{ sessionId?: string, visitTypeId?: string, visitType: string, actualVisitDate: Date,
 *           durationMinutes: number, emrReferenceId?: string|null, notes?: string|null,
 *           document: { path: string, fileName: string, mimeType: string, fileSize: number, bucket?: string },
 *           checkIn?: { latitude: number, longitude: number, at?: Date } }} data
 * @param {{ id: string, therapistProfile: { id: string } }} user
 * @returns {Promise<object>} The created visit log
 */
export const submitVisit = async (bookingId, data, user) => {
    const booking = await loadBookingForSubmit(bookingId);
    assertBookingAcceptsVisits(booking, user.therapistProfile);
    const session = pickSession(booking, data.sessionId);
    assertVisitDateAllowed(data.actualVisitDate);
    assertDocumentOwned(data.document, user.id, bookingId);
    const visitType = await resolveVisitType(data);

    const now = new Date();
    const reviewDeadline = calculateReviewDeadline(data.actualVisitDate, now, VISIT_REVIEW_BUSINESS_DAYS);
    const notes = data.notes?.trim() || null;

    let visit;
    try {
        visit = await prisma.$transaction(async (tx) => {
            const created = await tx.visitLog.create({
                data: {
                    bookingId,
                    sessionId: session.id,
                    ...visitType,
                    actualVisitDate: data.actualVisitDate,
                    expectedVisitDate: session.scheduledDate ?? booking.scheduledDate,
                    durationMinutes: data.durationMinutes,
                    emrReferenceId: data.emrReferenceId || null,
                    notes,
                    ...toDocumentData(data.document),
                    ...toCheckInData(data.checkIn),
                    reviewDeadline,
                    submittedBy: user.id,
                    submittedAt: now,
                },
            });
            // Guarded update: a concurrent complete/cancel on the session makes this fail.
            const { count } = await tx.session.updateMany({
                where: { id: session.id, status: { in: LOGGABLE_SESSION_STATUSES } },
                data: {
                    status: SESSION_STATUS.COMPLETED_BY_THERAPIST,
                    completedAt: now,
                    ...(!session.scheduledDate && { scheduledDate: data.actualVisitDate }),
                },
            });
            if (count !== 1) throw new ConflictError("This session changed while you were logging the visit. Please refresh.", "SESSION_CHANGED");

            await tx.booking.update({
                where: { id: bookingId },
                data: {
                    latestVisitLogId: created.id,
                    ...(booking.status === BOOKING_STATUS.CONFIRMED && { status: BOOKING_STATUS.IN_PROGRESS }),
                },
            });
            await recordVisitAudit(tx, {
                visit: created,
                action: VISIT_AUDIT_ACTIONS.SUBMITTED,
                toStatus: VISIT_STATUS.PENDING,
                actorId: user.id,
                actorRole: ACTOR_ROLE.THERAPIST,
                details: {
                    sessionId: session.id,
                    reviewDeadline,
                    emrReferenceId: created.emrReferenceId,
                    documentFileName: created.documentFileName,
                    checkIn: Boolean(data.checkIn),
                },
            });
            return tx.visitLog.findUnique({ where: { id: created.id }, include: VISIT_INCLUDE });
        }, { timeout: 10000 });
    } catch (err) {
        if (err.code === "P2002") throw new ConflictError("A visit has already been logged for this session.", "VISIT_ALREADY_SUBMITTED");
        throw err;
    }

    notifyVisitEvent(EVENTS.VISIT_SUBMITTED, visit.booking.customer.userId, buildNotificationData(visit, "agency"));
    return serializeVisit(visit);
};

/**
 * Therapist edits a visit the agency sent back for correction. The review
 * clock restarts with a shorter window and the agency is notified.
 *
 * @param {string} visitLogId
 * @param {object} data - Same shape as submitVisit data (sessionId ignored; document optional to keep existing)
 * @param {{ id: string, therapistProfile: { id: string } }} user
 */
export const resubmitVisit = async (visitLogId, data, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    assertTherapistOwnsVisit(visit, user.therapistProfile?.id);
    if (visit.booking.status === BOOKING_STATUS.CANCELLED || visit.booking.status === BOOKING_STATUS.CANCELLATION_REQUESTED) {
        throw new ConflictError("This booking is cancelled or pending cancellation.", "BOOKING_CANCELLED");
    }
    assertVisitStatus(visit, [VISIT_STATUS.NEEDS_CORRECTION], "edit this visit");
    assertVisitDateAllowed(data.actualVisitDate);
    const visitType = await resolveVisitType(data);

    const replacingDocument = Boolean(data.document);
    if (replacingDocument) {
        assertDocumentOwned(data.document, user.id, visit.bookingId);
    } else if (!visit.documentUrl) {
        throw new BadRequestError("A visit document is required.", "VISIT_DOCUMENT_REQUIRED");
    }

    const now = new Date();
    const reviewDeadline = calculateReviewDeadline(data.actualVisitDate, now, VISIT_RESUBMIT_REVIEW_BUSINESS_DAYS);
    const previousDocument = replacingDocument && visit.documentUrl
        ? { bucket: visit.documentBucket, path: visit.documentUrl }
        : null;

    const updated = await prisma.$transaction(async (tx) => {
        const won = await claimVisitTransition(tx, visitLogId, [VISIT_STATUS.NEEDS_CORRECTION], {
            ...visitType,
            actualVisitDate: data.actualVisitDate,
            durationMinutes: data.durationMinutes,
            emrReferenceId: data.emrReferenceId || null,
            notes: data.notes?.trim() || null,
            ...(replacingDocument ? toDocumentData(data.document) : {}),
            ...toCheckInData(data.checkIn),
            verificationStatus: VISIT_STATUS.PENDING,
            reviewDeadline,
            resubmissionCount: { increment: 1 },
            extensionStatus: VISIT_EXTENSION_STATUS.NONE,
            approachingDeadlineNotifiedAt: null,
            agencySupportingDocument: null,
            submittedAt: now,
        });
        if (!won) throw new ConflictError("This visit is no longer awaiting correction. Please refresh.", "VISIT_CHANGED");

        await tx.session.update({
            where: { id: visit.sessionId },
            data: { status: SESSION_STATUS.COMPLETED_BY_THERAPIST, completedAt: now, revisionLastSubmittedAt: now },
        });
        await tx.booking.update({ where: { id: visit.bookingId }, data: { latestVisitLogId: visit.id } });
        await recordVisitAudit(tx, {
            visit,
            action: VISIT_AUDIT_ACTIONS.RESUBMITTED,
            fromStatus: VISIT_STATUS.NEEDS_CORRECTION,
            toStatus: VISIT_STATUS.PENDING,
            actorId: user.id,
            actorRole: ACTOR_ROLE.THERAPIST,
            details: {
                reviewDeadline,
                documentReplaced: replacingDocument,
                documentFileName: replacingDocument ? data.document.fileName : visit.documentFileName,
                previous: { visitType: visit.visitType, actualVisitDate: visit.actualVisitDate, emrReferenceId: visit.emrReferenceId, durationMinutes: visit.durationMinutes },
            },
        });
        return tx.visitLog.findUnique({ where: { id: visitLogId }, include: VISIT_INCLUDE });
    }, { timeout: 10000 });

    if (previousDocument?.bucket && previousDocument?.path && previousDocument.path !== data.document?.path) {
        deleteFileFromStorage(previousDocument.bucket, previousDocument.path).catch((err) =>
            logger.warn("[VisitVerification] Failed to delete replaced visit document", { visitLogId, error: err.message })
        );
    }

    notifyVisitEvent(EVENTS.CORRECTION_RESUBMITTED, updated.booking.customer.userId, buildNotificationData(updated, "agency"));
    return serializeVisit(updated);
};

/**
 * Therapist approves or denies the agency's request for more review time.
 * Approval pushes the deadline out by VISIT_EXTENSION_DAYS.
 *
 * @param {string} visitLogId
 * @param {"APPROVE"|"DENY"} response
 * @param {{ id: string, therapistProfile: { id: string } }} user
 */
export const respondToExtension = async (visitLogId, response, user) => {
    const visit = await loadVisitOrThrow(visitLogId);
    assertTherapistOwnsVisit(visit, user.therapistProfile?.id);
    assertVisitStatus(visit, [VISIT_STATUS.PENDING], "respond to the extension");
    if (visit.extensionStatus !== VISIT_EXTENSION_STATUS.PENDING) {
        throw new ConflictError("There is no pending extension request on this visit.", "NO_PENDING_EXTENSION");
    }

    const approved = response === VISIT_EXTENSION_RESPONSES.APPROVE;
    const newDeadline = approved
        ? new Date(new Date(visit.reviewDeadline).getTime() + VISIT_EXTENSION_DAYS * TIME_MS.TWENTY_FOUR_HOURS)
        : visit.reviewDeadline;

    const updated = await prisma.$transaction(async (tx) => {
        const won = await claimVisitTransition(
            tx,
            visitLogId,
            [VISIT_STATUS.PENDING],
            {
                extensionStatus: approved ? VISIT_EXTENSION_STATUS.APPROVED : VISIT_EXTENSION_STATUS.DENIED,
                extensionRespondedAt: new Date(),
                agencySupportingDocument: null,
                ...(approved && { reviewDeadline: newDeadline, extensionCount: { increment: 1 }, approachingDeadlineNotifiedAt: null }),
            },
            { extensionStatus: VISIT_EXTENSION_STATUS.PENDING }
        );
        if (!won) throw new ConflictError("The extension request is no longer pending. Please refresh.", "VISIT_CHANGED");

        await recordVisitAudit(tx, {
            visit,
            action: approved ? VISIT_AUDIT_ACTIONS.EXTENSION_APPROVED : VISIT_AUDIT_ACTIONS.EXTENSION_DENIED,
            actorId: user.id,
            actorRole: ACTOR_ROLE.THERAPIST,
            details: { previousDeadline: visit.reviewDeadline, reviewDeadline: newDeadline },
        });
        return tx.visitLog.findUnique({ where: { id: visitLogId }, include: VISIT_INCLUDE });
    });

    notifyVisitEvent(
        EVENTS.EXTENSION_RESPONDED,
        updated.booking.customer.userId,
        buildNotificationData(updated, "agency", { response: approved ? "approved" : "denied" })
    );
    return serializeVisit(updated);
};
