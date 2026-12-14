import { TIME_MS, VISIT_DEADLINE_REMINDER_HOURS } from "./constants.js";

const SATURDAY = 6;
const SUNDAY = 0;

const isWeekend = (date) => {
    const day = date.getUTCDay();
    return day === SATURDAY || day === SUNDAY;
};

/** Next Monday 00:00 UTC on or after `date` when `date` is on a weekend. */
const skipWeekend = (date) => {
    const shifted = new Date(date);
    while (isWeekend(shifted)) {
        shifted.setUTCDate(shifted.getUTCDate() + 1);
        shifted.setUTCHours(0, 0, 0, 0);
    }
    return shifted;
};

/**
 * Add N business days (Mon–Fri, UTC) to a date, keeping the time of day.
 *
 * @param {Date} start
 * @param {number} businessDays
 * @returns {Date}
 */
export const addBusinessDays = (start, businessDays) => {
    const result = new Date(start);
    let remaining = businessDays;
    while (remaining > 0) {
        result.setUTCDate(result.getUTCDate() + 1);
        if (!isWeekend(result)) remaining -= 1;
    }
    return result;
};

/**
 * Agency review deadline with "smart start":
 *  1. The clock starts at the LATER of the visit date and the submission time —
 *     a visit logged days after it happened still gets a full review window,
 *     and a visit can never be reviewed before it took place.
 *  2. A start that falls on a weekend moves to Monday 00:00 UTC, so a Friday
 *     night submission doesn't burn the agency's window over the weekend.
 *  3. The window is counted in business days.
 *
 * @param {Date|string} actualVisitDate
 * @param {Date|string} submittedAt
 * @param {number} businessDays
 * @returns {Date}
 */
export const calculateReviewDeadline = (actualVisitDate, submittedAt, businessDays) => {
    const visit = new Date(actualVisitDate).getTime();
    const submitted = new Date(submittedAt).getTime();
    const start = skipWeekend(new Date(Math.max(visit, submitted)));
    return addBusinessDays(start, businessDays);
};

/**
 * Milliseconds until the deadline (negative when overdue, null when unset).
 *
 * @param {Date|string|null} deadline
 * @param {Date} [now]
 * @returns {number|null}
 */
export const msUntilDeadline = (deadline, now = new Date()) =>
    deadline ? new Date(deadline).getTime() - now.getTime() : null;

/**
 * Human-readable remaining time, e.g. "2 days 4 hours", "35 minutes", "overdue".
 *
 * @param {Date|string|null} deadline
 * @param {Date} [now]
 * @returns {string|null}
 */
export const formatRemaining = (deadline, now = new Date()) => {
    const ms = msUntilDeadline(deadline, now);
    if (ms === null) return null;
    if (ms <= 0) return "overdue";
    const days = Math.floor(ms / TIME_MS.TWENTY_FOUR_HOURS);
    const hours = Math.floor((ms % TIME_MS.TWENTY_FOUR_HOURS) / TIME_MS.ONE_HOUR);
    if (days > 0) return `${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours} hour${hours === 1 ? "" : "s"}` : ""}`;
    if (hours > 0) return `${hours} hour${hours === 1 ? "" : "s"}`;
    const minutes = Math.max(1, Math.floor(ms / TIME_MS.ONE_MINUTE));
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
};

/**
 * Tightest unsent agency deadline-reminder milestone (hours) that remaining
 * time has already crossed. Returns null when nothing is due.
 *
 * @param {number} remainingMs
 * @param {number[]} [alreadySent]
 * @param {readonly number[]} [milestones]
 * @returns {number|null}
 */
export const nextDeadlineReminderHours = (
    remainingMs,
    alreadySent = [],
    milestones = VISIT_DEADLINE_REMINDER_HOURS
) => {
    if (!(remainingMs > 0)) return null;
    const due = milestones.filter(
        (hours) => remainingMs <= hours * TIME_MS.ONE_HOUR && !alreadySent.includes(hours)
    );
    return due.length ? Math.min(...due) : null;
};
