import {
    submitVisit, resubmitVisit, respondToExtension,
    uploadVisitDocument, getVisitDocumentUrl,
    verifyVisit, requestExtension,
    uploadAgencySupportingDocument, getVisitSupportingDocumentUrl,
    listBookingVisits, getVisitDetail, listAgencyVisits, exportReconciliationCsv,
} from "../services/visitVerification/index.js";

/** Wraps a handler so every controller gets try/catch + next(err). */
const handle = (fn) => async (req, res, next) => {
    try {
        await fn(req, res);
    } catch (error) {
        next(error);
    }
};

const ok = (res, data, status = 200, message) => res.status(status).json({ success: true, data, ...(message && { message }) });

/** POST /bookings/:bookingId/visit-documents — therapist uploads visit supporting document */
export const uploadVisitDocumentController = handle(async (req, res) => {
    const document = await uploadVisitDocument(req.params.bookingId, req.file, req.user);
    ok(res, document, 201, "Visit document uploaded");
});

/** GET /visits/:visitLogId/document — signed URL for the attached visit document */
export const getVisitDocumentController = handle(async (req, res) => {
    ok(res, await getVisitDocumentUrl(req.params.visitLogId, req.user));
});

/** POST /visits/:visitLogId/supporting-documents — agency attachment for correction / extension */
export const uploadAgencySupportingDocumentController = handle(async (req, res) => {
    const document = await uploadAgencySupportingDocument(req.params.visitLogId, req.file, req.user);
    ok(res, document, 201, "Supporting document uploaded");
});

/** GET /visits/:visitLogId/supporting-document — agency correction / extension attachment */
export const getVisitSupportingDocumentController = handle(async (req, res) => {
    ok(res, await getVisitSupportingDocumentUrl(req.params.visitLogId, req.user));
});

/** POST /bookings/:bookingId/visits — therapist logs a visit */
export const submitVisitController = handle(async (req, res) => {
    const visit = await submitVisit(req.params.bookingId, req.body, req.user);
    ok(res, visit, 201, "Visit submitted for agency verification");
});

/** GET /bookings/:bookingId/visits — therapist or agency */
export const listBookingVisitsController = handle(async (req, res) => {
    ok(res, await listBookingVisits(req.params.bookingId, req.user));
});

/** GET /visits/:visitLogId */
export const getVisitController = handle(async (req, res) => {
    ok(res, await getVisitDetail(req.params.visitLogId, req.user));
});

/** PUT /visits/:visitLogId — therapist edits after a correction request */
export const resubmitVisitController = handle(async (req, res) => {
    ok(res, await resubmitVisit(req.params.visitLogId, req.body, req.user), 200, "Corrected visit resubmitted");
});

/** POST /visits/:visitLogId/verify — agency APPROVE / REQUEST_CORRECTION */
export const verifyVisitController = handle(async (req, res) => {
    ok(res, await verifyVisit(req.params.visitLogId, req.body, req.user));
});

/** POST /visits/:visitLogId/request-extension — agency */
export const requestExtensionController = handle(async (req, res) => {
    ok(res, await requestExtension(req.params.visitLogId, req.body, req.user), 200, "Extension requested");
});

/** POST /visits/:visitLogId/respond-extension — therapist */
export const respondExtensionController = handle(async (req, res) => {
    ok(res, await respondToExtension(req.params.visitLogId, req.body.response, req.user));
});

/** GET /agencies/visits — agency verification queue */
export const listAgencyVisitsController = handle(async (req, res) => {
    ok(res, await listAgencyVisits(req.user.customerProfile.id, req.query));
});

/** GET /agencies/reconciliation/export — CSV download */
export const exportReconciliationController = handle(async (req, res) => {
    const csv = await exportReconciliationCsv(req.user.customerProfile.id, req.query);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="visit-reconciliation-${stamp}.csv"`);
    res.status(200).send(csv);
});
