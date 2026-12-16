export const MESSAGE_CONTEXT = {
    OFFER: "offer",
    BOOKING: "booking",
    DIRECT: "direct",
};

export const USER_ROLES = {
    CUSTOMER: "customer",
    THERAPIST: "therapist",
    ADMIN: "admin",
    SUB_ADMIN: "sub_admin",
};

export const CUSTOMER_TYPES = {
    AGENCY: "agency",
    INDIVIDUAL: "individual",
};

export const APPROVAL_STATUS = {
    PENDING: "pending",
    REVIEW: "review",
    APPROVED: "approved",
    REJECTED: "rejected",
};

export const BOOKING_STATUS = {
    PENDING: "pending",
    PENDING_PAYMENT: "pending_payment",
    ACCEPTED: "accepted",
    CONFIRMED: "confirmed",
    IN_PROGRESS: "in_progress",
    RESCHEDULE_REQUESTED: "reschedule_requested",
    FINALIZED: "finalized",
    COMPLETED: "completed",
    CANCELLED: "cancelled",
    CANCELLATION_REQUESTED: "cancellation_requested",
};

export const SESSION_STATUS = {
    PENDING_SCHEDULE:           "pending_schedule",
    SCHEDULED:                  "scheduled",
    IN_PROGRESS:                "in_progress",
    COMPLETED_BY_THERAPIST:     "completed_by_therapist",
    CONFIRMED_BY_CUSTOMER:      "confirmed_by_customer",
    MISSED:                     "missed",
    ATTEMPTED:                  "attempted",
    CANCELLED:                  "cancelled",
    COMPLETED:                  "completed",
    IN_REVISION:                "in_revision",
    CANCELLATION_REQUESTED:     "cancellation_requested",
};

export const CONTACT_UNLOCK_BOOKING_STATUSES = [
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.RESCHEDULE_REQUESTED,
    BOOKING_STATUS.CANCELLATION_REQUESTED,
    BOOKING_STATUS.FINALIZED,
    BOOKING_STATUS.COMPLETED,
];

export const OFFER_STATUS = {
    PENDING: "pending",
    ACCEPTED: "accepted",
    REJECTED: "rejected",
    CHANGE_REQUESTED: "change_requested",
    CANCELLED: "cancelled",
};

export const REQUEST_STATUS = {
    CREATED: "created",
    OFFERS_RECEIVED: "offers_received",
    OFFERS_ACCEPTED: "offers_accepted",
    COMPLETED: "completed",
    CANCELLED: "cancelled",
};

export const REOPENABLE_REQUEST_STATUSES = [REQUEST_STATUS.OFFERS_ACCEPTED];

export const PLAN_TYPES = {
    FREE: "free",
    STARTER: "starter",
    PRO: "pro",
    ENTERPRISE: "enterprise",
    UNLIMITED: "unlimited",
};

export const PLAN_LABELS = Object.freeze({
    [PLAN_TYPES.FREE]: "Free",
    [PLAN_TYPES.STARTER]: "Starter",
    [PLAN_TYPES.PRO]: "Pro",
    [PLAN_TYPES.ENTERPRISE]: "Enterprise",
    [PLAN_TYPES.UNLIMITED]: "Unlimited",
});

export const SELLABLE_PLAN_TYPES = Object.freeze([
    PLAN_TYPES.FREE,
    PLAN_TYPES.STARTER,
    PLAN_TYPES.PRO,
    PLAN_TYPES.ENTERPRISE,
]);

export const DEFAULT_SERVICE_FEE_RATES = Object.freeze({
    [PLAN_TYPES.FREE]: 0.15,
    [PLAN_TYPES.STARTER]: 0.13,
    [PLAN_TYPES.PRO]: 0.10,
    [PLAN_TYPES.ENTERPRISE]: 0.07,
    [PLAN_TYPES.UNLIMITED]: 0.07,
});

export const SUBSCRIPTION_STATUS = {
    ACTIVE: "active",
    INACTIVE: "inactive",
    TRIALING: "trialing",
    GRACE_PERIOD: "grace_period",
    PAST_DUE: "past_due",
    CANCELLED: "cancelled",
};

export const REFUND_STATUS = {
    PENDING: "pending",
    COMPLETED: "completed",
    FAILED: "failed",
    CANCELLED: "cancelled",
};

export const BACKGROUND_CHECK_STATUS = {
    PENDING: "pending",
    APPROVED: "approved",
    REJECTED: "rejected",
};

export const TIME_MS = {
    ONE_MINUTE: 60 * 1000,
    FIFTEEN_MIN: 15 * 60 * 1000,
    TEN_MIN: 10 * 60 * 1000,
    ONE_HOUR: 60 * 60 * 1000,
    SIX_HOURS: 6 * 60 * 60 * 1000,
    TWENTY_HOURS: 20 * 60 * 60 * 1000,
    TWENTY_THREE_HOURS: 23 * 60 * 60 * 1000,
    TWENTY_FOUR_HOURS: 24 * 60 * 60 * 1000,
    TWENTY_FIVE_HOURS: 25 * 60 * 60 * 1000,
    FORTY_EIGHT_HOURS: 48 * 60 * 60 * 1000,
    SEVEN_DAYS: 7 * 24 * 60 * 60 * 1000,
    NINETY_DAYS: 90 * 24 * 60 * 60 * 1000,
};

export const REVISION_EXTEND_DAYS = 3;

export const DEFAULT_OFFER_EXPIRY_HOURS = 720;

export const RATE_LIMIT = {
    API_WINDOW_MS: 15 * 60 * 1000,  
    API_MAX_PROD: 100,
    API_MAX_DEV: 10000,

    SENSITIVE_WINDOW_MS: 60 * 60 * 1000,  
    SENSITIVE_MAX_PROD: 10,
    SENSITIVE_MAX_DEV: 1000,

    AUTH_WINDOW_MS: 60 * 60 * 1000, 
    AUTH_MAX_DEV: 1000,

    SOCKET_WINDOW_MS: 15 * 60 * 1000,
    SOCKET_MAX_PROD: 600,
    SOCKET_MAX_DEV: 10000,

    AI_BURST_WINDOW_MS: 60 * 1000,
    AI_BURST_MAX_PROD: 5,
    AI_BURST_MAX_DEV: 1000,

    AI_HOURLY_WINDOW_MS: 60 * 60 * 1000,
    AI_HOURLY_MAX_PROD: 40,
    AI_HOURLY_MAX_DEV: 10000,

    UPLOAD_WINDOW_MS: 60 * 60 * 1000,  
    UPLOAD_MAX_PROD: 20,
    UPLOAD_MAX_DEV: 1000,

    MESSAGE_WINDOW_MS: 60 * 1000,        
    MESSAGE_MAX_PROD: 20,
    MESSAGE_MAX_DEV: 1000,
};

export const COOKIE_MAX_AGE = {
    ONE_HOUR: 60 * 60 * 1000,
    SEVEN_DAYS: 7 * 24 * 60 * 60 * 1000,
};

export const LICENSE_TYPE_TO_SERVICE_TYPE = Object.freeze({
    "Physical Therapist": "Physical Therapy",
    "Physical Therapist Assistant": "Physical Therapy",
    "Occupational Therapist": "Occupational Therapy",
    "Occupational Therapist Assistant": "Occupational Therapy",
    "Speech-Language Pathologist": "Speech Language Pathology (SLP)",
});

export const ASSISTANT_LICENSE_TYPES = Object.freeze([
    "Physical Therapist Assistant",
    "Occupational Therapist Assistant",
]);

export const isAssistantLicenseType = (licenseType) =>
    ASSISTANT_LICENSE_TYPES.includes(licenseType);


export const THERAPIST_DOCUMENTS_BUCKET = process.env.THERAPIST_DOCUMENTS_BUCKET;
export const AGENCY_DOCUMENTS_BUCKET = process.env.AGENCY_DOCUMENTS_BUCKET;
export const INDIVIDUAL_DOCUMENTS_BUCKET = process.env.INDIVIDUAL_DOCUMENTS_BUCKET;
export const PROFILE_IMAGES_BUCKET = process.env.PROFILE_IMAGES_BUCKET;
export const MESSAGE_ATTACHMENTS_BUCKET = process.env.MESSAGE_ATTACHMENTS_BUCKET;

export const IDENTITY_DOCUMENT_TYPES = Object.freeze({
    GOVERNMENT_ID_FRONT: "government_id_front",
    GOVERNMENT_ID_BACK: "government_id_back",
    DRIVERS_LICENSE: "drivers_license",
});

export const COMPLIANCE_DOCUMENT_TYPES = Object.freeze({
    W9: "w9",
    HIPAA_CERTIFICATE: "hipaa_certificate",
});

export const PHOTO_ONLY_DOCUMENT_TYPES = Object.freeze([
    IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_FRONT,
    IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_BACK,
    IDENTITY_DOCUMENT_TYPES.DRIVERS_LICENSE,
]);

export const PHOTO_MIME_TYPES = Object.freeze(["image/jpeg", "image/jpg", "image/png"]);

/** documentType values accepted per onboarding upload category. */
export const DOCUMENT_CATEGORIES = Object.freeze({
    license: ["license"],
    insurance: ["general_liability", "professional_liability", "auto_insurance"],
    identity: Object.values(IDENTITY_DOCUMENT_TYPES),
    compliance: Object.values(COMPLIANCE_DOCUMENT_TYPES),
    agency: ["home_health_license", "medicare_medicaid_cert", "general_liability", "professional_liability"],
    individual: ["therapy_order"],
    /** Misc files uploaded from the profile Documents section (not onboarding slots). */
    profile: ["general"],
});

export const PROFILE_GENERAL_DOCUMENT_TYPE = "general";
export const PROFILE_GENERAL_DOCUMENT_MAX = 10;

/**
 * documentType values safe to expose on public therapist profiles (list + view).
 * Identity and W-9 stay private.
 */
export const THERAPIST_PUBLIC_DOCUMENT_TYPES = Object.freeze([
    "license",
    "general_liability",
    "professional_liability",
    "auto_insurance",
    COMPLIANCE_DOCUMENT_TYPES.HIPAA_CERTIFICATE,
]);

export const THERAPIST_DOCUMENT_TYPE_LABELS = Object.freeze({
    license: "Professional License Certificate",
    general_liability: "General Liability Insurance",
    professional_liability: "Professional Liability Insurance",
    auto_insurance: "Auto Insurance Certificate",
    [COMPLIANCE_DOCUMENT_TYPES.W9]: "W-9 Tax Form",
    [COMPLIANCE_DOCUMENT_TYPES.HIPAA_CERTIFICATE]: "HIPAA Training Certificate",
    [IDENTITY_DOCUMENT_TYPES.DRIVERS_LICENSE]: "Driver's License",
    [IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_FRONT]: "Government ID — Front",
    [IDENTITY_DOCUMENT_TYPES.GOVERNMENT_ID_BACK]: "Government ID — Back",
    general: "General Document",
});

export const THERAPIST_ATTRIBUTE_CATEGORIES = Object.freeze({
    SPECIALTY:    "specialty",
    LANGUAGE:     "language",
    CERTIFICATION:"certification",
    PAST_SETTING: "past_setting",
    POPULATION:   "population",
});

export const THERAPIST_VERIFICATION_FIELDS = Object.freeze({
    LICENSE:   "licenseVerified",
    INSURANCE: "insuranceVerified",
});

export const THERAPIST_SPECIALTIES    = Object.freeze(["Neuro", "Ortho", "Geriatrics", "Pediatrics", "Lymphedema", "Home Health", "Hand Therapy", "Sports Medicine", "Vestibular Rehabilitation", "Women's Health"]);
export const THERAPIST_LANGUAGES      = Object.freeze(["English", "Spanish", "French", "Mandarin", "Cantonese", "Arabic", "Portuguese", "Tagalog", "Korean", "Vietnamese", "Russian", "Hindi", "Haitian Creole", "Polish", "Italian", "Japanese"]);
export const THERAPIST_CERTIFICATIONS = Object.freeze(["LSVT", "NDT", "Wound Care", "VitalStim"]);
export const THERAPIST_PAST_SETTINGS  = Object.freeze(["SNF", "Outpatient", "Acute Care", "Home Health"]);
export const THERAPIST_POPULATIONS    = Object.freeze(["Pediatrics", "Geriatrics", "Neurological", "Post-surgical", "Cardiac", "Oncology", "Orthopedic", "Pulmonary"]);


export const AGREEMENT_VERSION = "v1.0";

export const AGREEMENT_ROLE_SECTIONS = Object.freeze({
    therapist: [1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15],
    customer: [1, 2, 3, 8, 9, 11, 12, 13, 14, 15],
    agency: [1, 2, 3, 7, 10, 11, 12, 13, 14, 15, 16],
});

export const NOTIFICATION_DEDUP_WINDOW_MS = 60 * 1000; // 60 seconds
export const ZIP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const ONE_HOUR_AGO_MS = 60 * 60 * 1000;
export const REPORT_MS_PER_DAY = 1000 * 60 * 60 * 24;

export const MAX_SEARCH_RADIUS_MILES = 100;

export const STRIPE_CAPABILITY = Object.freeze({
    ACTIVE: "active",
    INACTIVE: "inactive",
    PENDING: "pending",
    UNREQUESTED: "unrequested",
});

export const STRIPE_BUSINESS_STRUCTURE = Object.freeze({
    INDIVIDUAL: "individual",
    SOLE_PROPRIETORSHIP: "sole_proprietorship",
    SINGLE_MEMBER_LLC: "single_member_llc",
    MULTI_MEMBER_LLC: "multi_member_llc",
    PRIVATE_CORPORATION: "private_corporation",
});

export const STRIPE_COMPANY_STRUCTURES = new Set([
    STRIPE_BUSINESS_STRUCTURE.SOLE_PROPRIETORSHIP,
    STRIPE_BUSINESS_STRUCTURE.SINGLE_MEMBER_LLC,
    STRIPE_BUSINESS_STRUCTURE.MULTI_MEMBER_LLC,
    STRIPE_BUSINESS_STRUCTURE.PRIVATE_CORPORATION,
]);
export const MAX_VISIT_TITLE_LENGTH = 100;
export const PRODUCT_DESCRIPTION_MIN_LENGTH = 10;
export const PRODUCT_DESCRIPTION_MAX_LENGTH = 500;

export const US_STATE_CODES = [
    "AL","AK","AZ","AR","CA","CO","CT","DC","DE","FL","GA","HI","ID","IL","IN","IA",
    "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
    "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
    "VA","WA","WV","WI","WY",
];
// ─── EMR Visit Verification ────────────────────────────────────────────────
// Mirrors the VisitVerificationStatus / VisitExtensionStatus Prisma enums.
export const VISIT_STATUS = Object.freeze({
    PENDING: "PENDING_AGENCY_VERIFICATION",
    NEEDS_CORRECTION: "NEEDS_CORRECTION",
    APPROVED: "APPROVED",
    AUTO_RELEASED: "AUTO_RELEASED",
    CANCELLED: "CANCELLED",
});

export const VISIT_EXTENSION_STATUS = Object.freeze({
    NONE: "NONE",
    PENDING: "PENDING",
    APPROVED: "APPROVED",
    DENIED: "DENIED",
});

export const VISIT_VERIFY_ACTIONS = Object.freeze({
    APPROVE: "APPROVE",
    REQUEST_CORRECTION: "REQUEST_CORRECTION",
});

export const VISIT_EXTENSION_RESPONSES = Object.freeze({
    APPROVE: "APPROVE",
    DENY: "DENY",
});

export const VISIT_CORRECTION_REASONS = Object.freeze([
    "WRONG_VISIT_DATE",
    "WRONG_VISIT_TYPE",
    "MISSING_EMR_REFERENCE",
    "EMR_NOTE_NOT_FOUND",
    "DURATION_MISMATCH",
    "INCOMPLETE_NOTES",
    "OTHER",
]);

/** Audit-trail action names written to visit_verification_logs. */
export const VISIT_AUDIT_ACTIONS = Object.freeze({
    SUBMITTED: "VISIT_SUBMITTED",
    RESUBMITTED: "VISIT_RESUBMITTED",
    APPROVED: "VISIT_APPROVED",
    CORRECTION_REQUESTED: "CORRECTION_REQUESTED",
    EXTENSION_REQUESTED: "EXTENSION_REQUESTED",
    EXTENSION_APPROVED: "EXTENSION_APPROVED",
    EXTENSION_DENIED: "EXTENSION_DENIED",
    AUTO_RELEASED: "VISIT_AUTO_RELEASED",
    CANCELLED: "VISIT_CANCELLED",
    PAYOUT_RELEASED: "PAYOUT_RELEASED",
    PAYOUT_FAILED: "PAYOUT_FAILED",
});

/** Event names used by visitNotification.service (notification matrix). */
export const VISIT_NOTIFICATION_EVENTS = Object.freeze({
    VISIT_SUBMITTED: "VISIT_SUBMITTED",
    CORRECTION_REQUESTED: "CORRECTION_REQUESTED",
    CORRECTION_RESUBMITTED: "CORRECTION_RESUBMITTED",
    EXTENSION_REQUESTED: "EXTENSION_REQUESTED",
    EXTENSION_RESPONDED: "EXTENSION_RESPONDED",
    APPROACHING_DEADLINE: "APPROACHING_DEADLINE",
    APPROVED_RELEASED: "APPROVED_RELEASED",
    AUTO_RELEASED: "AUTO_RELEASED",
});

/** Agency review window, counted in business days (Mon–Fri, UTC). */
export const VISIT_REVIEW_BUSINESS_DAYS = 3;
/** Window given back to the agency after a corrected visit is resubmitted. */
export const VISIT_RESUBMIT_REVIEW_BUSINESS_DAYS = 2;
export const VISIT_EXTENSION_DAYS = 3;
export const VISIT_MAX_EXTENSIONS = 2;
/**
 * Agency deadline reminder milestones (hours remaining), most urgent last.
 * Cron sends email + SMS once per milestone; only the tightest unsent milestone
 * that remaining time has crossed is sent per run (avoids catch-up spam).
 */
export const VISIT_DEADLINE_REMINDER_HOURS = Object.freeze([48, 24, 3]);
/** @deprecated Use VISIT_DEADLINE_REMINDER_HOURS. Kept for any external imports. */
export const VISIT_APPROACHING_DEADLINE_MS = TIME_MS.TWENTY_FOUR_HOURS;
/** A visit can't be logged more than this far in the past. */
export const VISIT_MAX_BACKDATE_DAYS = 60;
export const VISIT_MIN_DURATION_MINUTES = 5;
export const VISIT_MAX_DURATION_MINUTES = 480;
/** @deprecated Notes replaced by visit document upload; kept for legacy rows. */
export const VISIT_MIN_NOTES_LENGTH = 10;
export const VISIT_DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;
export const VISIT_DOCUMENT_MIME_TYPES = Object.freeze([
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
]);
export const VISIT_DOCUMENTS_FOLDER = "visit-documents";
export const VISIT_SUPPORTING_DOCUMENTS_FOLDER = "visit-supporting-documents";
/** Booking states in which a therapist may log a visit. */
export const VISIT_SUBMITTABLE_BOOKING_STATUSES = Object.freeze([
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.IN_PROGRESS,
]);
