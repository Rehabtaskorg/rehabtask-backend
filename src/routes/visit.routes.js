import express from "express";
import { USER_ROLES } from "../utils/constants.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate, validateMultiple } from "../middleware/validate.js";
import { uploadDocument as uploadDocumentMiddleware, handleMulterError } from "../middleware/upload.middleware.js";
import {
    submitVisitSchema, resubmitVisitSchema, verifyVisitSchema, requestExtensionSchema, respondExtensionSchema,
    agencyVisitsQuerySchema, reconciliationExportQuerySchema, visitLogIdParamSchema, bookingIdParamSchema,
} from "../validators/visit.schema.js";
import {
    submitVisitController, listBookingVisitsController, getVisitController, resubmitVisitController,
    uploadVisitDocumentController, getVisitDocumentController,
    uploadAgencySupportingDocumentController, getVisitSupportingDocumentController,
    verifyVisitController, requestExtensionController, respondExtensionController,
    listAgencyVisitsController, exportReconciliationController,
} from "../controllers/visit.controller.js";

// Mounted at the API root: these paths span /bookings, /visits and /agencies.
// Middleware is attached per route (never router.use) so requests meant for
// other routers pass through untouched.
const router = express.Router();

const therapist = [authenticate, authorize([USER_ROLES.THERAPIST])];
const agency = [authenticate, authorize([USER_ROLES.CUSTOMER])];
const withVisit = (body) => validateMultiple({ params: visitLogIdParamSchema, body });

router.post(
    "/bookings/:bookingId/visit-documents",
    ...therapist,
    validate(bookingIdParamSchema, "params"),
    uploadDocumentMiddleware,
    handleMulterError,
    uploadVisitDocumentController
);
router.post("/bookings/:bookingId/visits", ...therapist, validateMultiple({ params: bookingIdParamSchema, body: submitVisitSchema }), submitVisitController);
router.get("/bookings/:bookingId/visits", authenticate, validate(bookingIdParamSchema, "params"), listBookingVisitsController);

router.get("/visits/:visitLogId", authenticate, validate(visitLogIdParamSchema, "params"), getVisitController);
router.get("/visits/:visitLogId/document", authenticate, validate(visitLogIdParamSchema, "params"), getVisitDocumentController);
router.get("/visits/:visitLogId/supporting-document", authenticate, validate(visitLogIdParamSchema, "params"), getVisitSupportingDocumentController);
router.post(
    "/visits/:visitLogId/supporting-documents",
    ...agency,
    validate(visitLogIdParamSchema, "params"),
    uploadDocumentMiddleware,
    handleMulterError,
    uploadAgencySupportingDocumentController
);
router.put("/visits/:visitLogId", ...therapist, withVisit(resubmitVisitSchema), resubmitVisitController);
router.post("/visits/:visitLogId/verify", ...agency, withVisit(verifyVisitSchema), verifyVisitController);
router.post("/visits/:visitLogId/request-extension", ...agency, withVisit(requestExtensionSchema), requestExtensionController);
router.post("/visits/:visitLogId/respond-extension", ...therapist, withVisit(respondExtensionSchema), respondExtensionController);

router.get("/agencies/visits", ...agency, validate(agencyVisitsQuerySchema, "query"), listAgencyVisitsController);
router.get("/agencies/reconciliation/export", ...agency, validate(reconciliationExportQuerySchema, "query"), exportReconciliationController);

export default router;
