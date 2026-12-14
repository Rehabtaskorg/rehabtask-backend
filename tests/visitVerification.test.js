import assert from "node:assert/strict";
import test from "node:test";
import { calculateReviewDeadline, addBusinessDays, formatRemaining, nextDeadlineReminderHours } from "../src/utils/visitDeadline.js";
import { TIME_MS } from "../src/utils/constants.js";
import { submitVisitSchema, verifyVisitSchema, respondExtensionSchema, resubmitVisitSchema } from "../src/validators/visit.schema.js";

const iso = (d) => d.toISOString();

test("review deadline counts business days from submission", () => {
    // Mon 10:00 → Thu 10:00
    assert.equal(iso(calculateReviewDeadline("2026-11-23T09:00:00Z", "2026-11-23T10:00:00Z", 3)), "2026-11-26T10:00:00.000Z");
});

test("review deadline skips the weekend", () => {
    // Thu 10:00 + 3 business days → Tue 10:00
    assert.equal(iso(calculateReviewDeadline("2026-11-26T08:00:00Z", "2026-11-26T10:00:00Z", 3)), "2026-12-01T10:00:00.000Z");
});

test("a weekend submission starts the clock on Monday 00:00 UTC", () => {
    // Sat → Mon 00:00 → Thu 00:00
    assert.equal(iso(calculateReviewDeadline("2026-11-27T15:00:00Z", "2026-11-28T18:00:00Z", 3)), "2026-12-03T00:00:00.000Z");
});

test("late logging still gives the agency a full window (smart start)", () => {
    const deadline = calculateReviewDeadline("2026-11-02T10:00:00Z", "2026-11-23T10:00:00Z", 3);
    assert.equal(iso(deadline), "2026-11-26T10:00:00.000Z");
});

test("the clock never starts before the visit itself", () => {
    // Visit timestamp later than submission (device clock skew) → start from visit
    assert.equal(iso(calculateReviewDeadline("2026-11-23T10:03:00Z", "2026-11-23T10:00:00Z", 1)), "2026-11-24T10:03:00.000Z");
});

test("addBusinessDays handles Friday", () => {
    assert.equal(iso(addBusinessDays(new Date("2026-11-27T12:00:00Z"), 1)), "2026-11-30T12:00:00.000Z");
});

test("formatRemaining", () => {
    const now = new Date("2026-11-23T00:00:00Z");
    assert.equal(formatRemaining(new Date("2026-11-25T04:00:00Z"), now), "2 days 4 hours");
    assert.equal(formatRemaining(new Date("2026-11-23T01:00:00Z"), now), "1 hour");
    assert.equal(formatRemaining(new Date("2026-11-23T00:10:00Z"), now), "10 minutes");
    assert.equal(formatRemaining(new Date("2026-11-22T00:00:00Z"), now), "overdue");
    assert.equal(formatRemaining(null, now), null);
});

test("deadline reminders pick the tightest unsent milestone", () => {
    assert.equal(nextDeadlineReminderHours(47 * TIME_MS.ONE_HOUR, []), 48);
    assert.equal(nextDeadlineReminderHours(30 * TIME_MS.ONE_HOUR, [48]), null); // between 48h and 24h
    assert.equal(nextDeadlineReminderHours(20 * TIME_MS.ONE_HOUR, [48]), 24);
    assert.equal(nextDeadlineReminderHours(2 * TIME_MS.ONE_HOUR, []), 3); // skip stale 48/24 when already urgent
    assert.equal(nextDeadlineReminderHours(2 * TIME_MS.ONE_HOUR, [48, 24]), 3);
    assert.equal(nextDeadlineReminderHours(2 * TIME_MS.ONE_HOUR, [48, 24, 3]), null);
    assert.equal(nextDeadlineReminderHours(50 * TIME_MS.ONE_HOUR, []), null);
    assert.equal(nextDeadlineReminderHours(0, []), null);
});

const validDocument = {
    path: "user-1/visit-documents/booking-1/note.pdf",
    fileName: "note.pdf",
    mimeType: "application/pdf",
    fileSize: 12345,
};

const validVisit = {
    visitType: "PT Follow-up",
    actualVisitDate: "2026-11-23T10:00:00Z",
    durationMinutes: "45",
    document: validDocument,
};

test("submit schema accepts a minimal visit with document and coerces types", () => {
    const parsed = submitVisitSchema.parse(validVisit);
    assert.equal(parsed.durationMinutes, 45);
    assert.ok(parsed.actualVisitDate instanceof Date);
    assert.equal(parsed.document.fileName, "note.pdf");
});

test("submit schema requires duration and a visit document", () => {
    assert.equal(submitVisitSchema.safeParse({ ...validVisit, durationMinutes: undefined }).success, false);
    assert.equal(submitVisitSchema.safeParse({ ...validVisit, document: undefined }).success, false);
    assert.equal(submitVisitSchema.safeParse({ ...validVisit, document: { ...validDocument, mimeType: "text/plain" } }).success, false);
});

test("resubmit schema allows omitting document to keep the existing one", () => {
    const { document: _ignored, ...withoutDoc } = validVisit;
    assert.equal(resubmitVisitSchema.safeParse(withoutDoc).success, true);
    assert.equal(resubmitVisitSchema.safeParse(validVisit).success, true);
});

test("verify schema: correction needs a reason, OTHER needs notes", () => {
    assert.equal(verifyVisitSchema.safeParse({ action: "APPROVE" }).success, true);
    assert.equal(verifyVisitSchema.safeParse({ action: "REQUEST_CORRECTION" }).success, false);
    assert.equal(verifyVisitSchema.safeParse({ action: "REQUEST_CORRECTION", reason: "OTHER" }).success, false);
    assert.equal(verifyVisitSchema.safeParse({ action: "REQUEST_CORRECTION", reason: "OTHER", notes: "Wrong patient" }).success, true);
    assert.equal(verifyVisitSchema.safeParse({ action: "REQUEST_CORRECTION", reason: "WRONG_VISIT_DATE" }).success, true);
});

test("respond-extension schema only allows APPROVE/DENY", () => {
    assert.equal(respondExtensionSchema.safeParse({ response: "APPROVE" }).success, true);
    assert.equal(respondExtensionSchema.safeParse({ response: "MAYBE" }).success, false);
});
