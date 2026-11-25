import twilio from "twilio";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { prisma } from "../config/prisma.js";

const getClient = () => twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);

const SMS_OPT_OUT_NOTICE = "\nReply STOP to opt out.";

/**
 * @returns {boolean}
 */
const smsEnabled = () => {
    if (env.NODE_ENV === "test") return false;
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_MESSAGING_SERVICE_SID) {
        logger.warn("[SmsService] Twilio credentials not configured — SMS disabled");
        return false;
    }
    return true;
};

/**
 * Low-level send. Callers must already have verified smsOptIn and phone.
 * Appends STOP disclosure required by Twilio's Messaging Policy for toll-free traffic.
 * Sends via Messaging Service SID (not bare phone number) to enable Advanced Opt-Out.
 *
 * @param {{ to: string, body: string, requireDelivery?: boolean }} params
 * @returns {Promise<{sid: string, status: string}|null>}
 */
export const sendSms = async ({ to, body, requireDelivery = false }) => {
    const compliantBody = `${body}${SMS_OPT_OUT_NOTICE}`;

    if (!smsEnabled()) {
        logger.info("[SmsService] Skipping — credentials not configured or NODE_ENV=test");
        if (requireDelivery) throw new Error("Twilio SMS is not configured");
        return null;
    }

    if (!to.startsWith("+1")) {
        logger.warn("[SmsService] SMS BLOCKED – UNSUPPORTED COUNTRY", { to });
        if (requireDelivery) throw new Error("SMS destination must be a valid +1 phone number");
        return null;
    }

    const message = await getClient().messages.create({
        messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
        to,
        body: compliantBody,
    });

    logger.info("[SmsService] SMS sent", { sid: message.sid, status: message.status });
    return { sid: message.sid, status: message.status };
};

/**
 * Load phone + smsOptIn when callers pass a partial profile (e.g. SAFE_SELECT
 * without smsOptIn). Prefer the in-memory values when both fields are present.
 *
 * @param {"customer"|"therapist"} role
 * @param {{ id?: string, phone?: string|null, smsOptIn?: boolean|null }|null|undefined} profile
 * @returns {Promise<{ phone: string|null, smsOptIn: boolean }|null>}
 */
const resolveSmsProfile = async (role, profile) => {
    if (!profile) return null;

    if (typeof profile.smsOptIn === "boolean" && profile.phone !== undefined) {
        return { phone: profile.phone, smsOptIn: profile.smsOptIn };
    }

    if (!profile.id) {
        logger.warn("[SmsService] resolveSmsProfile missing profile.id — cannot refetch", { role });
        return {
            phone: profile.phone ?? null,
            smsOptIn: Boolean(profile.smsOptIn),
        };
    }

    if (role === "customer") {
        return prisma.customerProfile.findUnique({
            where: { id: profile.id },
            select: { phone: true, smsOptIn: true },
        });
    }

    return prisma.therapistProfile.findUnique({
        where: { id: profile.id },
        select: { phone: true, smsOptIn: true },
    });
};

/**
 * Fire-and-forget dispatch for inline request/response triggers.
 * Never throws — callers are not async-aware.
 *
 * @param {{ phone: string|null|undefined, smsOptIn: boolean|null|undefined }} profile
 * @param {string} body
 * @param {string} triggerName
 */
const dispatch = (profile, body, triggerName) => {
    if (!profile?.smsOptIn || !profile?.phone) {
        logger.info(`[SmsService] ${triggerName} skipped`, {
            hasPhone: Boolean(profile?.phone),
            smsOptIn: Boolean(profile?.smsOptIn),
        });
        return;
    }
    sendSms({ to: profile.phone, body }).catch((err) =>
        logger.error(`[SmsService] ${triggerName} failed`, { error: err.message })
    );
};

/**
 * Resolve customer contact from DB if needed, then fire-and-forget SMS.
 * @param {{ id?: string, phone?: string|null, smsOptIn?: boolean|null }|null|undefined} customerProfile
 * @param {string} body
 * @param {string} triggerName
 */
const dispatchCustomer = (customerProfile, body, triggerName) => {
    resolveSmsProfile("customer", customerProfile)
        .then((resolved) => dispatch(resolved, body, triggerName))
        .catch((err) =>
            logger.error(`[SmsService] ${triggerName} resolve failed`, { error: err.message })
        );
};

/**
 * Resolve therapist contact from DB if needed, then fire-and-forget SMS.
 * @param {{ id?: string, phone?: string|null, smsOptIn?: boolean|null }|null|undefined} therapistProfile
 * @param {string} body
 * @param {string} triggerName
 */
const dispatchTherapist = (therapistProfile, body, triggerName) => {
    resolveSmsProfile("therapist", therapistProfile)
        .then((resolved) => dispatch(resolved, body, triggerName))
        .catch((err) =>
            logger.error(`[SmsService] ${triggerName} resolve failed`, { error: err.message })
        );
};

/**
 * Awaitable dispatch for scheduled jobs that need to know whether the send
 * succeeded before writing state (e.g. reviewExpirySmsSentAt).
 * Resolves to true if sent, false if skipped (no consent/phone). Throws on Twilio error.
 *
 * @param {{ phone: string|null|undefined, smsOptIn: boolean|null|undefined }} profile
 * @param {string} body
 * @param {string} [triggerName="dispatchAwaitable"]
 * @returns {Promise<boolean>}
 */
const dispatchAwaitable = async (profile, body, triggerName = "dispatchAwaitable") => {
    if (!profile?.smsOptIn || !profile?.phone) {
        logger.info(`[SmsService] ${triggerName} skipped`, {
            hasPhone: Boolean(profile?.phone),
            smsOptIn: Boolean(profile?.smsOptIn),
        });
        return false;
    }
    await sendSms({ to: profile.phone, body });
    return true;
};


/**
 * Sync a STOP or START keyword event from Twilio's inbound webhook back to the DB.
 * Finds the matching CustomerProfile or TherapistProfile by phone and updates smsOptIn.
 * Safe to call multiple times — idempotent.
 *
 * @param {string} phone - E.164 phone number from Twilio's `From` field
 * @param {boolean} optIn - true for START, false for STOP
 * @returns {Promise<void>}
 */
export const syncTwilioOptStatus = async (phone, optIn) => {
    const [customerResult, therapistResult] = await Promise.allSettled([
        prisma.customerProfile.updateMany({ where: { phone }, data: { smsOptIn: optIn } }),
        prisma.therapistProfile.updateMany({ where: { phone }, data: { smsOptIn: optIn } }),
    ]);

    const customerCount = customerResult.status === "fulfilled" ? customerResult.value.count : 0;
    const therapistCount = therapistResult.status === "fulfilled" ? therapistResult.value.count : 0;
    const total = customerCount + therapistCount;

    if (total === 0) {
        logger.warn("[SmsService] Twilio opt status sync — no profile found for phone", { optIn });
    } else {
        logger.info("[SmsService] Twilio opt status synced", { optIn, customerCount, therapistCount });
    }
};

// ─── Therapist triggers ────────────────────────────────────────────────────
// SMS bodies: static copy, dates, and URLs only. Never free text, patient identifiers, or clinical detail (no Twilio BAA).

/**
 * Customer sent a direct request to this therapist.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 * @param {string} requestId
 */
export const smsTherDirectOfferReceived = (therapistProfile, requestId) => {
    dispatchTherapist(
        therapistProfile,
        `You have a new direct service request on RehabTask. Open the app to review and respond: ${env.FRONTEND_URL}/therapist/requests/${requestId}`,
        "therDirectOfferReceived"
    );
};

/**
 * A public request within the therapist's work area and discipline was posted.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 * @param {string} requestId
 */
export const smsTherNearbyRequestAvailable = (therapistProfile, requestId) => {
    dispatchTherapist(
        therapistProfile,
        `A new request is available near you on RehabTask. Open the app to review and submit an offer: ${env.FRONTEND_URL}/therapist/requests/${requestId}`,
        "therNearbyRequestAvailable"
    );
};

/**
 * Customer accepted the therapist's offer.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 * @param {string} bookingId
 */
export const smsTherOfferAccepted = (therapistProfile, bookingId) => {
    dispatchTherapist(
        therapistProfile,
        `Your offer was accepted on RehabTask. View the booking: ${env.FRONTEND_URL}/therapist/bookings/${bookingId}`,
        "therOfferAccepted"
    );
};

/**
 * Payment released to therapist after session confirmed.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 */
export const smsTherPaymentReleased = (therapistProfile) => {
    dispatchTherapist(
        therapistProfile,
        `Your payment for a completed session has been released. Check your RehabTask account: ${env.FRONTEND_URL}/therapist/earnings`,
        "therPaymentReleased"
    );
};

/**
 * New unread chat message for therapist.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 */
export const smsTherNewMessage = (therapistProfile) => {
    dispatchTherapist(
        therapistProfile,
        `You have a new message on RehabTask. Open the app to reply: ${env.FRONTEND_URL}/therapist/messages`,
        "therNewMessage"
    );
};

/**
 * Customer requested a revision on a session the therapist submitted.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 * @param {string} bookingId
 */
export const smsTherRevisionRequested = (therapistProfile, bookingId) => {
    dispatchTherapist(
        therapistProfile,
        `A customer has requested an extension on your session on RehabTask. Please review and set your due date: ${env.FRONTEND_URL}/therapist/bookings/${bookingId}`,
        "therRevisionRequested"
    );
};

/**
 * Therapist's revision deadline is within 24h. Called by revisionExpirySms cron.
 * Uses dispatchAwaitable so the job can stamp revisionExpirySmsSentAt after send.
 * @param {{ phone: string, smsOptIn: boolean }} therapistProfile
 * @param {string} bookingId
 * @returns {Promise<boolean>}
 */
export const smsTherRevisionExpiringSoon = async (therapistProfile, bookingId) => {
    const resolved = await resolveSmsProfile("therapist", therapistProfile);
    return dispatchAwaitable(
        resolved,
        `Reminder: your extension deadline expires in 24 hours on RehabTask. Please resubmit your session work: ${env.FRONTEND_URL}/therapist/bookings/${bookingId}`,
        "therRevisionExpiringSoon"
    );
};

// ─── Customer triggers ─────────────────────────────────────────────────────

/**
 * Therapist submitted an offer on the customer's request.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} requestId
 */
export const smsCustOfferReceived = (customerProfile, requestId) => {
    dispatchCustomer(
        customerProfile,
        `A therapist has submitted an offer on your RehabTask request. Review it now: ${env.FRONTEND_URL}/customer/requests/${requestId}`,
        "custOfferReceived"
    );
};

/**
 * Therapist marked a session complete — customer needs to review.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} bookingId
 */
export const smsCustWorkSubmittedForReview = (customerProfile, bookingId) => {
    dispatchCustomer(
        customerProfile,
        `Your therapist has submitted a session for review on RehabTask. Please confirm or request an extension within 72 hours: ${env.FRONTEND_URL}/customer/bookings/${bookingId}`,
        "custWorkSubmittedForReview"
    );
};

/**
 * Warning: 24 hours until the review window closes and payment auto-releases.
 * Called by the review-expiry-sms Cloud Scheduler job — awaitable so the job
 * can stamp reviewExpirySmsSentAt only after a confirmed send attempt.
 * Returns true if sent, false if skipped (opted out / no phone). Throws on Twilio error.
 *
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} bookingId
 * @returns {Promise<boolean>}
 */
export const smsCustWorkReviewExpiring = async (customerProfile, bookingId) => {
    const resolved = await resolveSmsProfile("customer", customerProfile);
    return dispatchAwaitable(
        resolved,
        `Reminder: your session review window closes in 24 hours on RehabTask. Payment will release automatically if no action is taken: ${env.FRONTEND_URL}/customer/bookings/${bookingId}`,
        "custWorkReviewExpiring"
    );
};

/**
 * New unread chat message for customer.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 */
export const smsCustNewMessage = (customerProfile) => {
    dispatchCustomer(
        customerProfile,
        `You have a new message on RehabTask. Open the app to reply: ${env.FRONTEND_URL}/customer/messages`,
        "custNewMessage"
    );
};

/**
 * Therapist acknowledged the revision request and committed to a due date.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} bookingId
 * @param {Date} dueBy
 */
export const smsCustRevisionResponded = (customerProfile, bookingId, dueBy) => {
    const formattedDate = new Date(dueBy).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    dispatchCustomer(
        customerProfile,
        `Your therapist will have your extension ready by ${formattedDate} on RehabTask: ${env.FRONTEND_URL}/customer/bookings/${bookingId}`,
        "custRevisionResponded"
    );
};

/**
 * Therapist extended their revision deadline.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} bookingId
 * @param {Date} newDueBy
 */
export const smsCustRevisionExtended = (customerProfile, bookingId, newDueBy) => {
    const formattedDate = new Date(newDueBy).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    dispatchCustomer(
        customerProfile,
        `Your therapist has extended their due date to ${formattedDate} on RehabTask: ${env.FRONTEND_URL}/customer/bookings/${bookingId}`,
        "custRevisionExtended"
    );
};

/**
 * Customer notified their therapist's revision deadline is within 24h.
 * Same idempotency stamp as smsTherRevisionExpiringSoon — one stamp covers both sends.
 * @param {{ phone: string, smsOptIn: boolean }} customerProfile
 * @param {string} bookingId
 * @returns {Promise<boolean>}
 */
export const smsCustRevisionExpiringSoon = async (customerProfile, bookingId) => {
    const resolved = await resolveSmsProfile("customer", customerProfile);
    return dispatchAwaitable(
        resolved,
        `Your therapist's extension deadline expires in 24 hours on RehabTask. Check your booking for updates: ${env.FRONTEND_URL}/customer/bookings/${bookingId}`,
        "custRevisionExpiringSoon"
    );
};