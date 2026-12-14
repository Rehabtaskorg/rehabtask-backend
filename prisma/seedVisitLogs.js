// Seeds a handful of visit logs against existing bookings so the therapist
// and agency verification screens have data. Local/dev only.
//
//   npm run prisma:seed:visits
//
// Picks up to 3 confirmed/in-progress bookings with an open session and logs
// one visit each in a different state: pending, overdue-pending (so the
// auto-release job has work) and needs-correction.
import "dotenv/config";
import { prisma } from "../src/config/prisma.js";
import { BOOKING_STATUS, SESSION_STATUS, TIME_MS, VISIT_STATUS, VISIT_REVIEW_BUSINESS_DAYS } from "../src/utils/constants.js";
import { calculateReviewDeadline } from "../src/utils/visitDeadline.js";

if (process.env.NODE_ENV === "production") {
    console.error("Refusing to seed visit logs in production.");
    process.exit(1);
}

const SCENARIOS = [
    { label: "pending", status: VISIT_STATUS.PENDING, daysAgo: 1, overdue: false },
    { label: "overdue", status: VISIT_STATUS.PENDING, daysAgo: 8, overdue: true },
    { label: "needs-correction", status: VISIT_STATUS.NEEDS_CORRECTION, daysAgo: 2, overdue: false },
];

const seed = async () => {
    const bookings = await prisma.booking.findMany({
        where: {
            status: { in: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.IN_PROGRESS] },
            sessions: { some: { status: SESSION_STATUS.SCHEDULED, visitLog: { is: null } } },
        },
        include: {
            therapist: { select: { userId: true } },
            sessions: { where: { status: SESSION_STATUS.SCHEDULED, visitLog: { is: null } }, orderBy: { sessionNumber: "asc" }, take: 1 },
        },
        take: SCENARIOS.length,
    });

    if (!bookings.length) {
        console.log("No confirmed/in-progress bookings with a scheduled session — nothing to seed.");
        return;
    }

    for (const [i, booking] of bookings.entries()) {
        const scenario = SCENARIOS[i];
        const session = booking.sessions[0];
        const actualVisitDate = new Date(Date.now() - scenario.daysAgo * TIME_MS.TWENTY_FOUR_HOURS);
        const reviewDeadline = scenario.overdue
            ? new Date(Date.now() - TIME_MS.ONE_HOUR)
            : calculateReviewDeadline(actualVisitDate, new Date(), VISIT_REVIEW_BUSINESS_DAYS);
        const needsCorrection = scenario.status === VISIT_STATUS.NEEDS_CORRECTION;

        await prisma.$transaction(async (tx) => {
            const visit = await tx.visitLog.create({
                data: {
                    bookingId: booking.id,
                    sessionId: session.id,
                    visitType: booking.visitType ?? "PT Follow-up Visit",
                    visitTypeId: booking.visitTypeId,
                    actualVisitDate,
                    expectedVisitDate: session.scheduledDate ?? booking.scheduledDate,
                    durationMinutes: 45,
                    emrReferenceId: `EMR-SEED-${String(i + 1).padStart(4, "0")}`,
                    notes: null,
                    documentUrl: `seed/${booking.therapist.userId}/visit-documents/${booking.id}/seeded-note.pdf`,
                    documentBucket: "seed-bucket",
                    documentFileName: `seeded-visit-note-${i + 1}.pdf`,
                    documentMimeType: "application/pdf",
                    documentFileSize: 12345,
                    verificationStatus: scenario.status,
                    reviewDeadline,
                    submittedBy: booking.therapist.userId,
                    ...(needsCorrection && { correctionReason: "MISSING_EMR_REFERENCE", correctionNotes: "EMR note not found for this date.", correctionRequestedAt: new Date() }),
                },
            });
            await tx.session.update({
                where: { id: session.id },
                data: { status: needsCorrection ? SESSION_STATUS.IN_REVISION : SESSION_STATUS.COMPLETED_BY_THERAPIST, completedAt: actualVisitDate },
            });
            await tx.booking.update({ where: { id: booking.id }, data: { latestVisitLogId: visit.id, status: BOOKING_STATUS.IN_PROGRESS } });
            await tx.visitVerificationLog.create({
                data: { visitLogId: visit.id, bookingId: booking.id, action: "VISIT_SUBMITTED", toStatus: VISIT_STATUS.PENDING, actorId: booking.therapist.userId, actorRole: "therapist", details: { seeded: true } },
            });
            console.log(`Seeded ${scenario.label} visit ${visit.id} on booking ${booking.id}`);
        });
    }
};

seed()
    .catch((err) => {
        console.error("Visit log seed failed:", err);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
