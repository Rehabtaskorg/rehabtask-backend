import { prisma } from "../../config/prisma.js";
import { NotFoundError, AuthorizationError } from "../../utils/errors.js";
import { USER_ROLES, VISIT_STATUS } from "../../utils/constants.js";
import { VISIT_INCLUDE, serializeVisit } from "./visitVerification.helpers.js";

const DETAIL_INCLUDE = {
    ...VISIT_INCLUDE,
    submitter: { select: { therapistProfile: { select: { fullName: true } } } },
    verifier: { select: { customerProfile: { select: { fullName: true, agencyName: true } } } },
    verificationLogs: { orderBy: { createdAt: "asc" } },
};

/** Booking participants only: the booking's therapist or its customer/agency. */
const assertBookingParticipant = (booking, user) => {
    const isTherapist = user.role === USER_ROLES.THERAPIST && booking.therapistId === user.therapistProfile?.id;
    const isCustomer = user.role === USER_ROLES.CUSTOMER && booking.customerId === user.customerProfile?.id;
    const isAdmin = user.role === USER_ROLES.ADMIN || user.role === USER_ROLES.SUB_ADMIN;
    if (!isTherapist && !isCustomer && !isAdmin) {
        throw new AuthorizationError("You do not have access to this booking", "BOOKING_FORBIDDEN");
    }
};

/**
 * All visit logs on a booking (multi-visit support), with audit history.
 *
 * @param {string} bookingId
 * @param {object} user - req.user
 * @returns {Promise<object[]>}
 */
export const listBookingVisits = async (bookingId, user) => {
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true, therapistId: true, customerId: true } });
    if (!booking) throw new NotFoundError("Booking not found", "BOOKING_NOT_FOUND");
    assertBookingParticipant(booking, user);

    const visits = await prisma.visitLog.findMany({
        where: { bookingId },
        include: DETAIL_INCLUDE,
        orderBy: { actualVisitDate: "asc" },
    });
    return visits.map(serializeVisit);
};

/**
 * One visit with its full audit history.
 *
 * @param {string} visitLogId
 * @param {object} user - req.user
 */
export const getVisitDetail = async (visitLogId, user) => {
    const visit = await prisma.visitLog.findUnique({ where: { id: visitLogId }, include: DETAIL_INCLUDE });
    if (!visit) throw new NotFoundError("Visit not found", "VISIT_NOT_FOUND");
    assertBookingParticipant(visit.booking, user);
    return serializeVisit(visit);
};

/**
 * Agency verification queue. Pending visits are ordered by soonest deadline.
 *
 * @param {string} customerProfileId
 * @param {{ status?: string, page: number, limit: number }} filters
 * @returns {Promise<{ visits: object[], total: number, page: number, limit: number, counts: Record<string, number> }>}
 */
export const listAgencyVisits = async (customerProfileId, { status, page, limit }) => {
    const where = { booking: { customerId: customerProfileId }, ...(status && { verificationStatus: status }) };
    const [visits, total, grouped] = await Promise.all([
        prisma.visitLog.findMany({
            where,
            include: DETAIL_INCLUDE,
            orderBy: status === VISIT_STATUS.PENDING ? [{ reviewDeadline: "asc" }] : [{ submittedAt: "desc" }],
            skip: (page - 1) * limit,
            take: limit,
        }),
        prisma.visitLog.count({ where }),
        prisma.visitLog.groupBy({
            by: ["verificationStatus"],
            where: { booking: { customerId: customerProfileId } },
            _count: { _all: true },
        }),
    ]);
    const counts = Object.fromEntries(grouped.map((g) => [g.verificationStatus, g._count._all]));
    return { visits: visits.map(serializeVisit), total, page, limit, counts };
};

const CSV_COLUMNS = [
    ["Visit ID", (v) => v.id],
    ["Booking ID", (v) => v.bookingId],
    ["Session #", (v) => v.session?.sessionNumber ?? ""],
    ["Patient", (v) => v.booking.patient?.fullName ?? ""],
    ["Patient ID", (v) => v.booking.patient?.id ?? ""],
    ["Therapist", (v) => v.booking.therapist?.fullName ?? ""],
    ["Visit Type", (v) => v.visitType],
    ["Expected Visit Date", (v) => v.expectedVisitDate?.toISOString() ?? ""],
    ["Actual Visit Date", (v) => v.actualVisitDate.toISOString()],
    ["Duration (min)", (v) => v.durationMinutes],
    ["EMR", (v) => v.booking?.offer?.request?.emr ?? ""],
    ["EMR Reference ID", (v) => v.emrReferenceId ?? ""],
    ["Document", (v) => v.documentFileName ?? ""],
    ["Status", (v) => v.verificationStatus],
    ["Submitted At", (v) => v.submittedAt.toISOString()],
    ["Review Deadline", (v) => v.reviewDeadline?.toISOString() ?? ""],
    ["Verified At", (v) => v.verifiedAt?.toISOString() ?? ""],
    ["Released At", (v) => v.releasedAt?.toISOString() ?? ""],
    ["Visit Rate", (v) => v.booking.rate?.toString() ?? ""],
    ["Correction Reason", (v) => v.correctionReason ?? ""],
    ["Extensions", (v) => v.extensionCount],
    ["Resubmissions", (v) => v.resubmissionCount],
];

/** RFC 4180 quoting + spreadsheet formula-injection guard. */
const csvCell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/**
 * Reconciliation CSV of the agency's visit logs.
 *
 * @param {string} customerProfileId
 * @param {{ from?: Date, to?: Date, status?: string }} filters - Date range applies to actual visit date
 * @returns {Promise<string>}
 */
export const exportReconciliationCsv = async (customerProfileId, { from, to, status }) => {
    const visits = await prisma.visitLog.findMany({
        where: {
            booking: { customerId: customerProfileId },
            ...(status && { verificationStatus: status }),
            ...((from || to) && { actualVisitDate: { ...(from && { gte: from }), ...(to && { lte: to }) } }),
        },
        include: VISIT_INCLUDE,
        orderBy: { actualVisitDate: "asc" },
    });
    const header = CSV_COLUMNS.map(([label]) => csvCell(label)).join(",");
    const rows = visits.map((v) => CSV_COLUMNS.map(([, get]) => csvCell(get(v))).join(","));
    return [header, ...rows].join("\r\n") + "\r\n";
};
