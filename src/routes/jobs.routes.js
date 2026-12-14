import { Router } from "express";
import { schedulerAuth } from "../middleware/schedulerAuth.js";
import {
    triggerSessionReminders,
    triggerExpireOffers,
    triggerAutoConfirm,
    triggerPaymentReminders,
    triggerSubscriptionCron,
    triggerExpiredRefunds,
    triggerRetryPendingRefunds,
    triggerCancellationExpiry,
    triggerSessionCancellationExpiry,
    triggerPurgeWebhookEvents,
    triggerReviewExpirySms,
    triggerRevisionExpirySms,
    triggerPendingPaymentExpiry,
    triggerVisitAutoRelease,
    triggerVisitDeadlineReminders,
} from "../controllers/jobs.controller.js";

const router = Router();

router.use(schedulerAuth);

router.post("/session-reminders", triggerSessionReminders);
router.post("/expire-offers", triggerExpireOffers);
router.post("/auto-confirm", triggerAutoConfirm);
router.post("/payment-reminders", triggerPaymentReminders);
router.post("/subscription-cron", triggerSubscriptionCron);
router.post("/expired-refunds", triggerExpiredRefunds);
router.post("/retry-pending-refunds", triggerRetryPendingRefunds);
router.post("/cancellation-expiry", triggerCancellationExpiry);
router.post("/session-cancellation-expiry", triggerSessionCancellationExpiry);
router.post("/purge-webhook-events", triggerPurgeWebhookEvents);
router.post("/review-expiry-sms", triggerReviewExpirySms);
router.post("/revision-expiry-sms", triggerRevisionExpirySms);
router.post("/pending-payment-expiry", triggerPendingPaymentExpiry);
// Cloud Scheduler: visit-auto-release every 15 min;
// visit-deadline-reminders every 15 min (48h / 24h / 3h agency reminders).
router.post("/visit-auto-release", triggerVisitAutoRelease);
router.post("/visit-deadline-reminders", triggerVisitDeadlineReminders);

export default router;
