import { prisma } from "../config/prisma.js";
import { logger } from "../config/logger.js";
import { sendMail } from "../config/mailer.js";
import { sendSms } from "./sms.service.js";
import { createNotification } from "./notification.service.js";
import { VISIT_NOTIFICATION_EVENTS as EVENTS } from "../utils/constants.js";

const CHANNEL = Object.freeze({ EMAIL: "EMAIL", SMS: "SMS", IN_APP: "IN_APP" });
const DELIVERY = Object.freeze({ SENT: "SENT", FAILED: "FAILED", SKIPPED: "SKIPPED" });

/**
 * Notification matrix: who gets which channel for each visit event.
 * `subject`/`text` receive the payload documented on notifyVisitEvent.
 */
const EVENT_CONFIG = {
    [EVENTS.VISIT_SUBMITTED]: {
        inApp: true,
        subject: (d) => `New visit submitted – Booking #${d.shortId}`,
        text: (d) => `New visit submitted${d.patientName ? ` for ${d.patientName}` : ""} (booking #${d.shortId}). Please review by ${d.deadlineLabel}.`,
    },
    [EVENTS.CORRECTION_REQUESTED]: {
        inApp: true,
        subject: (d) => `Correction requested – Booking #${d.shortId}`,
        text: (d) => `The agency requested a correction on your visit (booking #${d.shortId}): ${d.reason}. Please update it.`,
    },
    [EVENTS.CORRECTION_RESUBMITTED]: {
        inApp: false,
        subject: (d) => `Corrected visit resubmitted – Booking #${d.shortId}`,
        text: (d) => `The therapist resubmitted a corrected visit (booking #${d.shortId}). Please review by ${d.deadlineLabel}.`,
    },
    [EVENTS.EXTENSION_REQUESTED]: {
        inApp: true,
        subject: (d) => `Agency requested more review time – Booking #${d.shortId}`,
        text: (d) => `The agency requested a review extension on booking #${d.shortId}${d.reason ? `: ${d.reason}` : ""}. Please approve or deny.`,
    },
    [EVENTS.EXTENSION_RESPONDED]: {
        inApp: true,
        subject: (d) => `Extension ${d.response} – Booking #${d.shortId}`,
        text: (d) => `The therapist ${d.response} your extension request on booking #${d.shortId}. Review deadline: ${d.deadlineLabel}.`,
    },
    [EVENTS.APPROACHING_DEADLINE]: {
        inApp: true,
        subject: (d) => `${d.hoursRemaining} hours left to verify visit – Booking #${d.shortId}`,
        text: (d) => {
            const patient = d.patientName ? ` for ${d.patientName}` : "";
            return (
                `Reminder: only ${d.hoursRemaining} hours remain to review the visit${patient} (booking #${d.shortId}). ` +
                `Please verify it before ${d.deadlineLabel}. ` +
                `If the countdown reaches 0 with no action, the visit will be automatically approved and payment will be released to the therapist.`
            );
        },
        // Keep SMS short for carrier limits while still stating hours + auto-release.
        sms: (d) =>
            `${d.hoursRemaining}h left to verify booking #${d.shortId}. ` +
            `If you take no action by the deadline, the visit is auto-approved and payment is released. `,
    },
    [EVENTS.APPROVED_RELEASED]: {
        inApp: true,
        subject: () => "Visit approved & payment released",
        text: (d) => `Your visit on booking #${d.shortId} was approved and payment has been released.`,
    },
    [EVENTS.AUTO_RELEASED]: {
        inApp: true,
        subject: () => "Visit auto-released",
        text: (d) => `The review deadline passed for booking #${d.shortId}, so the visit was auto-approved and payment released.`,
    },
};

const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const detailRows = (data) =>
    [
        ["Booking", `#${data.shortId}`],
        ["Patient", data.patientName],
        ["Visit date", data.visitDateLabel],
        ["EMR reference", data.emrReferenceId],
        ["Time remaining", data.remaining],
    ]
        .filter(([, value]) => value)
        .map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b">${label}</td><td style="padding:4px 0">${escapeHtml(value)}</td></tr>`)
        .join("");

const renderEmailHtml = (message, data) => `
<div style="font-family:Arial,sans-serif;color:#0A2540;max-width:560px">
  <p>Hello,</p>
  <p>${escapeHtml(message)}</p>
  <table style="font-size:14px;margin:12px 0">${detailRows(data)}</table>
  <p><a href="${escapeHtml(data.link)}" style="display:inline-block;background:#0A2540;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">View details</a></p>
  <p style="color:#64748b;font-size:12px">RehabTask</p>
</div>`;

const writeLog = async (userId, eventType, channel, status, payload, errorMessage = null) => {
    try {
        await prisma.notificationLog.create({
            data: { userId, eventType, channel, status, payload, errorMessage },
        });
    } catch (err) {
        logger.error("[VisitNotification] Failed to write notification log", { eventType, channel, error: err.message });
    }
};

const loadRecipient = (userId) =>
    prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            email: true,
            notificationPreference: true,
            customerProfile: { select: { phone: true, smsOptIn: true } },
            therapistProfile: { select: { phone: true, smsOptIn: true } },
        },
    });

/**
 * Runs one channel: skip → log SKIPPED, success → SENT, throw → FAILED.
 * Never throws.
 */
const runChannel = async ({ userId, event, channel, payload, skipReason, send }) => {
    if (skipReason) {
        await writeLog(userId, event, channel, DELIVERY.SKIPPED, payload, skipReason);
        return;
    }
    try {
        const result = await send();
        // sendSms returns null when the provider is disabled (not configured,
        // NODE_ENV=test, non-US number); sendMail returns success:false with a
        // "skipped" error in test. Those are deliberate skips, not failures.
        if (result === null || (result?.success === false && /skipped/i.test(result.error ?? ""))) {
            await writeLog(userId, event, channel, DELIVERY.SKIPPED, payload, result?.error ?? "Provider disabled in this environment");
            return;
        }
        // sendMail reports real failures as { success: false } rather than throwing.
        if (result?.success === false) throw new Error(result.error || "Delivery failed");
        await writeLog(userId, event, channel, DELIVERY.SENT, payload);
    } catch (err) {
        logger.error(`[VisitNotification] ${channel} failed`, { event, userId, error: err.message });
        await writeLog(userId, event, channel, DELIVERY.FAILED, payload, err.message);
    }
};

const deliver = async (event, userId, data) => {
    const config = EVENT_CONFIG[event];
    if (!config) {
        logger.warn("[VisitNotification] Unknown event", { event });
        return;
    }
    const user = await loadRecipient(userId);
    if (!user) return;

    const prefs = user.notificationPreference ?? { emailEnabled: true, smsEnabled: true };
    const profile = user.therapistProfile ?? user.customerProfile;
    const message = config.text(data);
    const smsBody = config.sms ? config.sms(data) : message;
    const payload = { ...data, message };

    const smsSkipReason =
        !prefs.smsEnabled ? "Disabled in notification preferences"
            : !profile?.phone ? "No phone number on file"
                : !profile.smsOptIn ? "User has not opted in to SMS"
                    : null;

    const tasks = [
        runChannel({
            userId, event, channel: CHANNEL.EMAIL, payload,
            skipReason: !prefs.emailEnabled ? "Disabled in notification preferences" : !user.email ? "No email on file" : null,
            send: () => sendMail({ to: user.email, subject: config.subject(data), html: renderEmailHtml(message, data), text: `${message}\n${data.link}` }),
        }),
        runChannel({
            userId, event, channel: CHANNEL.SMS, payload, skipReason: smsSkipReason,
            send: () => sendSms({ to: profile.phone, body: `RehabTask: ${smsBody}${data.link}` }),
        }),
    ];

    if (config.inApp) {
        tasks.push(
            createNotification({
                userId,
                type: `visit.${event.toLowerCase()}`,
                title: config.subject(data),
                message,
                entityType: "visit_log",
                entityId: data.visitLogId,
                metadata: { bookingId: data.bookingId, link: data.link },
                skipDedup: true,
            })
        );
    }

    await Promise.allSettled(tasks);
};

/**
 * Fire-and-forget notification for a visit-verification event. Sends email,
 * SMS and (where the matrix says so) in-app, honoring the recipient's
 * user_notification_preferences. Every attempt is written to
 * notification_logs. Never throws and never blocks the caller.
 *
 * @param {string} event - One of VISIT_NOTIFICATION_EVENTS
 * @param {string|null|undefined} userId - Recipient user id
 * @param {{ visitLogId: string, bookingId: string, shortId: string, link: string,
 *           patientName?: string|null, visitDateLabel?: string, emrReferenceId?: string|null,
 *           deadlineLabel?: string, remaining?: string|null, reason?: string, response?: string }} data
 * @returns {Promise<void>}
 */
export const notifyVisitEvent = (event, userId, data) => {
    if (!userId) return Promise.resolve();
    return deliver(event, userId, data).catch((err) =>
        logger.error("[VisitNotification] Delivery crashed", { event, userId, error: err.message })
    );
};

/**
 * Read the caller's notification preferences (defaults: both channels on).
 *
 * @param {string} userId
 * @returns {Promise<{ emailEnabled: boolean, smsEnabled: boolean }>}
 */
export const getNotificationPreferences = async (userId) => {
    const prefs = await prisma.userNotificationPreference.findUnique({ where: { userId } });
    return { emailEnabled: prefs?.emailEnabled ?? true, smsEnabled: prefs?.smsEnabled ?? true };
};

/**
 * Upsert the caller's notification preferences.
 *
 * @param {string} userId
 * @param {{ emailEnabled?: boolean, smsEnabled?: boolean }} changes
 * @returns {Promise<{ emailEnabled: boolean, smsEnabled: boolean }>}
 */
export const updateNotificationPreferences = async (userId, changes) => {
    const saved = await prisma.userNotificationPreference.upsert({
        where: { userId },
        create: { userId, ...changes },
        update: changes,
    });
    return { emailEnabled: saved.emailEnabled, smsEnabled: saved.smsEnabled };
};
