import { z } from "zod";
import { IDENTITY_DOCUMENT_TYPES, US_STATE_CODES } from "../utils/constants.js";
import { THERAPIST_ATTRIBUTE_FIELDS } from "./therapistAttributes.schema.js";

const usPhoneSchema = z
    .string()
    .regex(/^\+1\d{10}$/, "Phone must be in format +1XXXXXXXXXX");

const NAME_PATTERN = /^[\p{L}\s'.-]+$/u;

const optionalNameSchema = (label) =>
    z.preprocess(
        (value) => (typeof value === "string" && !value.trim() ? undefined : value),
        z
            .string()
            .trim()
            .max(255, `${label} must be 255 characters or less`)
            .regex(NAME_PATTERN, `${label} can only contain letters, spaces, hyphens and apostrophes`)
            .optional()
            .nullable()
    );

const requiredRate = ({ requiredMessage, min, minMessage }) =>
    z.preprocess(
        (value) => {
            if (value == null) return undefined;
            if (typeof value === "string" && value.trim() === "") return undefined;
            return value;
        },
        z.coerce
            .number({ error: requiredMessage })
            .min(min, minMessage)
            .max(10000, "Must be $10,000 or less")
    );

const optionalRate = ({ min, minMessage }) =>
    z.preprocess(
        (value) => {
            if (value == null) return null;
            if (typeof value === "string" && value.trim() === "") return null;
            return value;
        },
        z.coerce
            .number()
            .min(min, minMessage)
            .max(10000, "Must be $10,000 or less")
            .nullable()
    );

const optionalShortText = (label) =>
    z.preprocess(
        (value) => (typeof value === "string" && !value.trim() ? undefined : value),
        z.string().trim().max(100, `${label} must be 100 characters or less`).optional().nullable()
    );

export const personalInfoSchema = z.object({
    dateOfBirth: z
        .string()
        .date("Date of birth must be a valid date (YYYY-MM-DD)")
        .refine((val) => {
            const dob = new Date(val);
            const now = new Date();
            const age = now.getFullYear() - dob.getFullYear();
            return age >= 18 && age <= 100;
        }, { message: "Therapist must be between 18 and 100 years old" }),

    phone: usPhoneSchema,

    addressLine1: z.string().min(1, "Address is required").max(255),
    addressLine2: z.string().max(255).optional().nullable(),
    city: z.string().min(1, "City is required").max(100),
    state: z
        .string()
        .length(2, "State must be a 2-letter code")
        .refine((val) => US_STATE_CODES.includes(val.toUpperCase()), {
            message: "Please provide a valid US state",
        })
        .transform((val) => val.toUpperCase()),
    zipCode: z
        .string()
        .regex(/^\d{5}$/, "ZIP code must be exactly 5 digits"),

    latitude: z.number().min(-90).max(90).optional().nullable(),
    longitude: z.number().min(-180).max(180).optional().nullable(),

    emergencyContactName: optionalNameSchema("Emergency contact name"),
    emergencyContactPhone: usPhoneSchema.optional().nullable(),
});

export const professionalProfileSchema = z.object({
    yearsOfExperience: z
        .number()
        .int()
        .min(0, "Years of experience must be 0 or greater")
        .max(50, "Years of experience seems invalid"),

    primaryLicenseType: z
        .string()
        .min(1, "Primary license type is required")
        .max(100, "License type too long"),

    ...THERAPIST_ATTRIBUTE_FIELDS,

    yearsInHomeHealth: z
        .number()
        .int()
        .min(0)
        .max(50)
        .optional()
        .nullable(),

    professionalSummary: z
        .string()
        .trim()
        .max(2000, "Professional summary must not exceed 2000 characters")
        .refine((val) => val === "" || val.length >= 100, "Must be at least 100 characters if provided")
        .optional()
        .or(z.literal("")),

    emr: z
        .array(z.string().trim().min(1).max(100, "Each EMR system must be 100 characters or less"))
        .max(5, "You can list up to 5 EMR systems")
        .optional(),

    profilePhotoUrl: z.preprocess(
        (value) => (value == null ? "" : value),
        z
            .string()
            .trim()
            .min(1, "A professional headshot is required")
            .url("Invalid profile photo URL")
    ),
})

export const credentialsSchema = z.object({
    licenseNumber: z
        .string()
        .min(3, "License number must be at least 3 characters")
        .max(100, "License number too long"),

    licenseState: z
        .string()
        .length(2, "License state must be 2-letter code")
        .regex(/^[A-Z]{2}$/, "Invalid state code"),

    npiNumber: z
        .string()
        .regex(/^\d{10}$/, "NPI must be exactly 10 digits")
        .or(z.literal(""))
        .optional()
        .nullable(),

    additionalLicenseStates: z
        .array(
            z.string()
                .length(2, "State code must be 2 letters")
                .refine((val) => US_STATE_CODES.includes(val.toUpperCase()), {
                    message: "Invalid US state code",
                })
        )
        .max(50, "Too many states selected")
        .optional()
        .default([]),

    licenseDocuments: z
        .array(z.object({
            path: z.string(),
            fileName: z.string(),
            fileSize: z.number(),
            documentType: z.string(),
            mimeType: z.string().optional(),
        }))
        .min(1, "At least one license document is required")
        .max(5, "Maximum 5 license documents allowed"),

    ratePerVisit: requiredRate({
        requiredMessage: "Rate per visit is required",
        min: 1,
        minMessage: "Rate per visit is required",
    }),
    attemptedVisitRate: requiredRate({
        requiredMessage: "Attempted visit rate is required",
        min: 0,
        minMessage: "Attempted visit rate must be 0 or greater",
    }),
    evaluationRate: optionalRate({
        min: 1,
        minMessage: "Evaluation rate must be at least $1",
    }),
    travelFee: z.coerce
        .number()
        .min(0, "Travel fee must be 0 or greater")
        .max(500, "Travel fee must be $500 or less")
        .nullable()
        .optional()
        .transform(val => (val === 0 ? null : val)),
}).refine(
    (data) => data.attemptedVisitRate <= data.ratePerVisit,
    {
        message: "Attempted visit rate cannot be greater than your session rate",
        path: ["attemptedVisitRate"],
    }
)

// Availability Schema
const timeBlockSchema = z.object({
    startTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
    endTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format"),
}).refine(block => block.endTime > block.startTime, {
    error: "End time must be after start time",
    path: ["endTime"],
});

const daySchema = z.object({
    enabled: z.boolean(),
    timeBlocks: z.array(timeBlockSchema),
}).superRefine((day, ctx) => {
    if (day.enabled && day.timeBlocks.length === 0) {
        ctx.addIssue({
            code: "custom",
            message: "Enabled days must have at least one time block",
            path: ["timeBlocks"],
        });
    }
});

// WorkArea sub-schema for geocoded ZIP code data from frontend
const workAreaSchema = z.object({
    zipCode: z.string().regex(/^\d{5}$/, "ZIP code must be 5 digits").or(z.literal("")).optional().default(""),
    city: z.string().min(1, "City is required").max(100, "City name too long"),
    state: z.string().min(1, "State is required").max(50, "State name too long"),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radiusMiles: z.number().int().min(1).max(100).default(25),
});

export const availabilitySchema = z.object({
    schedule: z.object({
        monday: daySchema,
        tuesday: daySchema,
        wednesday: daySchema,
        thursday: daySchema,
        friday: daySchema,
        saturday: daySchema,
        sunday: daySchema,
    }).refine(schedule => Object.values(schedule).some(day => day.enabled), {
        error: "At least one day must be enabled",
    }),

    availableFrom: z.string().datetime({ offset: true }).optional().nullable(),
    caseloadCapacity: z.number().int().min(1).max(999).optional().nullable(),

    workAreas: z.array(workAreaSchema).min(1, "At least one work area is required"),
})

export const hipaaSchema = z.object({
    attested: z.literal(true, { error: "HIPAA attestation is required" }),
    document: z.object({
        path: z.string().min(1),
        fileName: z.string().min(1),
        fileSize: z.number().positive(),
        documentType: z.literal("hipaa_certificate"),
        mimeType: z.string().optional(),
    }).optional().nullable(),
})

const insuranceDocumentSchema = z.object({
    path: z.string(),
    fileName: z.string(),
    fileSize: z.number(),
    documentType: z.enum(["general_liability", "professional_liability", "auto_insurance"]),
    mimeType: z.string().optional(),
});

export const insuranceSchema = z.object({
    doesHomeVisits: z.boolean(),
    documents: z.array(insuranceDocumentSchema),
}).refine(
    (data) => data.documents.some((d) => d.documentType === "general_liability"),
    { message: "General Liability insurance is required", path: ["documents"] }
).refine(
    (data) => data.documents.some((d) => d.documentType === "professional_liability"),
    { message: "Professional Liability insurance is required", path: ["documents"] }
).refine(
    (data) => !data.doesHomeVisits || data.documents.some((d) => d.documentType === "auto_insurance"),
    { message: "Auto Insurance is required because you indicated you perform home visits", path: ["documents"] }
);

const identityDocumentSchema = z.object({
    path: z.string().min(1, "Document path is required"),
    fileName: z.string().min(1, "File name is required"),
    fileSize: z.number().positive("File size must be greater than zero"),
    documentType: z.enum([
        IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_FRONT,
        IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_BACK,
        IDENTITY_DOCUMENT_TYPES.DRIVERS_LICENSE,
    ]),
    mimeType: z.string().optional(),
});

export const identitySchema = z.object({
    documents: z.array(identityDocumentSchema),
}).refine(
    (data) => data.documents.some((d) => d.documentType === IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_FRONT),
    { message: "Government ID (front) is required", path: ["documents"] }
).refine(
    (data) => data.documents.some((d) => d.documentType === IDENTITY_DOCUMENT_TYPES.DRIVERS_LICENSE),
    { message: "Driver's license is required", path: ["documents"] }
);


export const backgroundCheckSchema = z.object({
    consent: z
        .boolean()
        .refine(val => val === true, {
            error: "Consent is required to proceed",
        }),

    signature: z
        .string()
        .min(2, "Signature is required")
        .max(255, "Signature too long"),
});

const agencyDocumentSchema = z.object({
    path: z.string().min(1, "Document path is required"),
    fileName: z.string().min(1),
    fileSize: z.number().positive(),
    documentType: z.enum(["home_health_license", "medicare_medicaid_cert", "general_liability", "professional_liability", "w9"]),
    mimeType: z.string().optional(),
});

export const agencyUploadDocumentsSchema = z.object({
    documents: z.array(agencyDocumentSchema).min(1, "At least one document is required"),
}).refine(
    (data) => data.documents.some((d) => d.documentType === "home_health_license"),
    { message: "State Home Health License is required", path: ["documents"] }
).refine(
    (data) => data.documents.some((d) => d.documentType === "general_liability"),
    { message: "General Liability Insurance is required", path: ["documents"] }
).refine(
    (data) => data.documents.some((d) => d.documentType === "professional_liability"),
    { message: "Professional Liability Insurance is required", path: ["documents"] }
);

export const agencySignComplianceSchema = z.object({
    documentType: z.enum(["service_agreement", "hipaa_baa"]),
    signature: z.string().min(2, "Signature is required").max(255, "Signature too long"),
});

export const agencyBusinessProfileSchema = z.object({
    dbaName: z.string().max(255).optional().nullable(),
    ein: z
        .string()
        .regex(/^\d{2}-\d{7}$/, "EIN must be in format XX-XXXXXXX")
        .optional()
        .nullable(),
    billingEmail: z
        .string()
        .email("Billing email must be a valid email address"),
    addressLine1: z.string().min(1, "Business address is required").max(255),
    addressLine2: z.string().max(255).optional().nullable(),
    city: z.string().min(1, "City is required").max(100),
    state: z
        .string()
        .length(2, "State must be a 2-letter code")
        .refine((val) => US_STATE_CODES.includes(val.toUpperCase()), {
            message: "Please provide a valid US state",
        })
        .transform((val) => val.toUpperCase()),
    zipCode: z.string().regex(/^\d{5}$/, "ZIP code must be exactly 5 digits"),
});

export const individualPersonalInfoSchema = z.object({
    dateOfBirth: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date of birth must be in YYYY-MM-DD format")
        .refine((val) => {
            const date = new Date(val);
            const now = new Date();
            const age = now.getFullYear() - date.getFullYear();
            return !isNaN(date.getTime()) && age >= 18 && age <= 100;
        }, "Individual must be between 18 and 100 years old"),
    addressLine1: z.string().min(1, "Address is required").max(255),
    addressLine2: z.string().max(255).optional().nullable(),
    city: z.string().min(1, "City is required").max(100),
    state: z
        .string()
        .length(2, "State must be a 2-letter code")
        .refine((val) => US_STATE_CODES.includes(val.toUpperCase()), {
            message: "Please provide a valid US state",
        })
        .transform((val) => val.toUpperCase()),
    zipCode: z.string().regex(/^\d{5}$/, "ZIP code must be exactly 5 digits"),
});

export const individualMedicalInfoSchema = z.object({
    primaryDiagnosis: z.string().min(1, "Primary diagnosis is required").max(255),
    referringProviderName: z.string().max(255).optional().nullable(),
});

export const individualSignConsentSchema = z.object({
    documentType: z.enum(["hipaa_consent", "treatment_consent"]),
    signature: z.string().min(2, "Signature is required").max(255, "Signature too long"),
    representativeName: z.string().max(255).optional().nullable(),
    representativeRelationship: z.string().max(100).optional().nullable(),
    representativeAuthority: z.string().max(100).optional().nullable(),
}).refine(
    (data) => {
        const hasAny = !!(data.representativeName || data.representativeRelationship || data.representativeAuthority);
        const hasAll = !!(data.representativeName && data.representativeRelationship && data.representativeAuthority);
        return !hasAny || hasAll;
    },
    {
        message: "All representative fields (name, relationship, authority) are required when signing on behalf of another person.",
        path: ["representativeName"],
    }
);

export const resubmitApplicationSchema = z.object({
    note: z.string().trim().max(500).nullish(),
});
