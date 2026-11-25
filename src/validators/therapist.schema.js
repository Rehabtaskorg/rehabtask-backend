import { z } from "zod";
import { US_STATE_CODES } from "../utils/constants.js";

const emrField = z
    .array(z.string().trim().min(1).max(100, "Each EMR system must be 100 characters or less"))
    .max(5, "You can list up to 5 EMR systems")
    .optional();

export const updateProfileSchema = z.object({
    fullName: z
        .string()
        .min(2, "Full name must be at least 2 characters")
        .max(255, "Full name must be 255 characters or less")
        .optional(),
    phone: z
        .string()
        .regex(/^\+1\d{10}$/, "Phone must be in format +1XXXXXXXXXX")
        .optional(),
    smsOptIn: z.boolean().optional(),
    professionalSummary: z
        .string()
        .max(2000, "Professional summary must be 2000 characters or less")
        .refine((val) => val === "" || val.length >= 100, "Must be at least 100 characters if provided")
        .optional()
        .or(z.literal("")),
    specialization: z
        .string()
        .max(500, "Specialization must be 500 characters or less")
        .optional()
        .nullable(),
    emr: emrField,
    profilePhotoUrl: z.string().url("Invalid URL format").nullable().optional(),
    ratePerVisit: z.coerce
        .number()
        .min(0, "Rate must be 0 or greater")
        .max(10000, "Rate must be $10,000 or less")
        .nullable()
        .optional()
        .transform(val => val === 0 ? null : val),
    attemptedVisitRate: z.coerce
        .number()
        .min(0, "Attempted visit rate must be 0 or greater")
        .max(10000, "Attempted visit rate must be $10,000 or less")
        .nullable()
        .optional()
        .transform(val => (val === 0 ? null : val)),
    evaluationRate: z.coerce
        .number()
        .min(0, "Evaluation rate must be 0 or greater")
        .max(10000, "Evaluation rate must be $10,000 or less")
        .nullable()
        .optional()
        .transform(val => (val === 0 ? null : val)),
    travelFee: z.coerce
        .number()
        .min(0, "Travel fee must be 0 or greater")
        .max(10000, "Travel fee must be $10,000 or less")
        .nullable()
        .optional()
        .transform(val => (val === 0 ? null : val)),
    yearsOfExperience: z.coerce
        .number()
        .int()
        .min(0, "Must be 0 or greater")
        .max(50, "Must be 50 or less")
        .optional(),
    addressLine1: z
        .string()
        .min(1, "Address is required")
        .max(255, "Address must be 255 characters or less")
        .optional(),
    addressLine2: z
        .string()
        .max(255, "Address line 2 must be 255 characters or less")
        .optional()
        .nullable(),
    city: z
        .string()
        .min(1, "City is required")
        .max(100, "City must be 100 characters or less")
        .optional(),
    state: z
        .string()
        .length(2, "State must be a 2-letter code")
        .refine((val) => US_STATE_CODES.includes(val.toUpperCase()), {
            message: "Please provide a valid US state",
        })
        .transform((val) => val.toUpperCase())
        .optional(),
    zipCode: z
        .string()
        .regex(/^\d{5}$/, "ZIP code must be exactly 5 digits")
        .optional(),
    emergencyContactName: z
        .string()
        .max(255, "Emergency contact name must be 255 characters or less")
        .optional()
        .nullable(),
    emergencyContactPhone: z
        .string()
        .regex(/^\+1\d{10}$/, "Phone must be in format +1XXXXXXXXXX")
        .optional()
        .nullable(),
    doesHomeVisits: z.boolean().optional(),
    yearsInHomeHealth: z
        .number()
        .int("Years in home health must be a whole number")
        .min(0, "Years in home health must be 0 or greater")
        .max(50, "Years in home health must be 50 or less")
        .optional()
        .nullable(),
    availableFrom: z
        .string()
        .datetime({ offset: true }, "Available-from must be an ISO 8601 date")
        .optional()
        .nullable(),
    caseloadCapacity: z
        .number()
        .int("Max patients per week must be a whole number")
        .min(1, "Max patients per week must be at least 1")
        .max(999, "Max patients per week must be 999 or less")
        .optional()
        .nullable(),
}).passthrough();

export const updateWorkAreasSchema = z.object({
    workAreas: z
        .array(
            z.object({
                zipCode: z
                    .string()
                    .regex(/^\d{5}$/, "ZIP code must be 5 digits")
                    .or(z.literal(""))
                    .optional()
                    .default(""),
                city: z
                    .string()
                    .min(1, "City is required")
                    .max(100, "City must be 100 characters or less"),
                state: z
                    .string()
                    .min(1, "State is required")
                    .max(50, "State must be 50 characters or less"),
                latitude: z.number().min(-90).max(90, "Latitude must be between -90 and 90"),
                longitude: z.number().min(-180).max(180, "Longitude must be between -180 and 180"),
                radiusMiles: z
                    .number()
                    .int("Radius must be a whole number")
                    .min(1, "Radius must be at least 1 mile")
                    .max(100, "Radius must be 100 miles or less")
                    .optional()
                    .default(25),
            })
        )
        .min(0),
});

export const updateAvailabilitySchema = z.object({
    schedule: z.record(
        z.enum([
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
        ]),
        z.object({
            enabled: z.boolean(),
            timeBlocks: z.array(
                z.object({
                    startTime: z.string(),
                    endTime: z.string(),
                })
            ),
        })
    ),
});

export const searchTherapistsSchema = z.object({
    latitude: z
        .string()
        .transform((val) => parseFloat(val))
        .pipe(z.number().min(-90).max(90))
        .optional(),
    longitude: z
        .string()
        .transform((val) => parseFloat(val))
        .pipe(z.number().min(-180).max(180))
        .optional(),
    radiusMiles: z
        .string()
        .optional()
        .default("50")
        .transform((val) => parseInt(val, 10))
        .pipe(z.number().int().min(1).max(500)),
    primaryLicenseType: z.string().max(500).optional(),
    sortBy: z.enum(["relevance", "rating", "experience", "newest"]).optional(),
    page: z
        .string()
        .optional()
        .default("1")
        .transform((val) => parseInt(val, 10))
        .pipe(z.number().int().min(1)),
    limit: z
        .string()
        .optional()
        .default("20")
        .transform((val) => parseInt(val, 10))
        .pipe(z.number().int().min(1).max(50)),
});

export const therapistIdParamSchema = z.object({
    therapistId: z.string().min(1, "Invalid therapist ID"),
});

export const publicTherapistDocumentParamSchema = z.object({
    therapistId: z.string().uuid("Invalid therapist ID"),
    documentId: z.string().uuid("Invalid document ID"),
});

export const reviewsPaginationSchema = z.object({
    page: z
        .string()
        .optional()
        .default("1")
        .transform((val) => parseInt(val, 10))
        .pipe(z.number().int().min(1)),
    limit: z
        .string()
        .optional()
        .default("10")
        .transform((val) => parseInt(val, 10))
        .pipe(z.number().int().min(1).max(50)),
})