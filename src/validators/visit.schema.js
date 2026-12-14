import { z } from "zod";
import {
    VISIT_STATUS, VISIT_VERIFY_ACTIONS, VISIT_EXTENSION_RESPONSES, VISIT_CORRECTION_REASONS,
    VISIT_MIN_DURATION_MINUTES, VISIT_MAX_DURATION_MINUTES, VISIT_DOCUMENT_MIME_TYPES,
} from "../utils/constants.js";

const checkInSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    at: z.coerce.date().optional(),
});

const visitDocumentSchema = z.object({
    path: z.string().trim().min(1).max(500),
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.enum(VISIT_DOCUMENT_MIME_TYPES),
    fileSize: z.coerce.number().int().positive().max(25 * 1024 * 1024),
    bucket: z.string().trim().min(1).max(100).optional(),
});

const visitFields = {
    visitTypeId: z.uuid().optional(),
    visitType: z.string().trim().min(1, "Visit type is required").max(100),
    actualVisitDate: z.coerce.date({ error: "Actual visit date is required" }),
    durationMinutes: z.coerce.number().int()
        .min(VISIT_MIN_DURATION_MINUTES, `Duration must be at least ${VISIT_MIN_DURATION_MINUTES} minutes`)
        .max(VISIT_MAX_DURATION_MINUTES, `Duration can't exceed ${VISIT_MAX_DURATION_MINUTES} minutes`),
    emrReferenceId: z.string().trim().max(100).optional().nullable(),
    // Optional free-text kept for backward compatibility; primary proof is the document.
    notes: z.string().trim().max(2000).optional().nullable(),
    document: visitDocumentSchema,
    checkIn: checkInSchema.optional(),
};

export const submitVisitSchema = z.object({ sessionId: z.uuid().optional(), ...visitFields });

// On correction resubmit the therapist may keep the existing document.
export const resubmitVisitSchema = z.object({
    ...visitFields,
    document: visitDocumentSchema.optional(),
});

export const verifyVisitSchema = z
    .object({
        action: z.enum(Object.values(VISIT_VERIFY_ACTIONS)),
        reason: z.enum(VISIT_CORRECTION_REASONS).optional(),
        notes: z.string().trim().max(1000).optional().nullable(),
        document: visitDocumentSchema.optional(),
    })
    .superRefine((body, ctx) => {
        if (body.action !== VISIT_VERIFY_ACTIONS.REQUEST_CORRECTION) return;
        if (!body.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "A correction reason is required" });
        if (body.reason === "OTHER" && !body.notes) {
            ctx.addIssue({ code: "custom", path: ["notes"], message: "Please describe what needs to change" });
        }
    });

export const requestExtensionSchema = z.object({
    reason: z.string().trim().max(500).optional().nullable(),
    document: visitDocumentSchema.optional(),
});

export const respondExtensionSchema = z.object({
    response: z.enum(Object.values(VISIT_EXTENSION_RESPONSES)),
});

export const agencyVisitsQuerySchema = z.object({
    status: z.enum(Object.values(VISIT_STATUS)).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reconciliationExportQuerySchema = z.object({
    status: z.enum(Object.values(VISIT_STATUS)).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
});

export const visitLogIdParamSchema = z.object({ visitLogId: z.uuid() });
export const bookingIdParamSchema = z.object({ bookingId: z.uuid() });

export const notificationPreferencesSchema = z
    .object({ emailEnabled: z.boolean().optional(), smsEnabled: z.boolean().optional() })
    .refine((v) => v.emailEnabled !== undefined || v.smsEnabled !== undefined, { message: "Nothing to update" });
