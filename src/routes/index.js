import express from "express";

import jobsRoutes from "./jobs.routes.js";
import authRoutes from "./auth.routes.js";
import requestRoutes from "./request.routes.js";
import offerRoutes from "./offer.routes.js";
import bookingRoutes from "./booking.routes.js";
import sessionRoutes from "./session.routes.js";
import paymentRoutes from "./payment.routes.js";
import onboardingRoutes from "./onboarding.routes.js";
import messageRoutes from "./message.routes.js";

import therapistRoutes from "./therapist.routes.js";
import therapistPublicRoutes from "./therapistPublic.routes.js";
import reviewRoutes from "./review.routes.js";
import faqRoutes from "./faq.routes.js";
import disputeRoutes from "./dispute.routes.js";
import adminRoutes from "./admin/index.js";
import agencyRoutes from "./agency.routes.js";
import agencyOnboardingRoutes from "./agency.onboarding.routes.js";
import individualOnboardingRoutes from "./individual.onboarding.routes.js";
import notificationRoutes from "./notification.routes.js";
import aiRoutes from "./ai.routes.js";
import requestOptionRoutes from "./requestOption.routes.js";
import subscriptionRoutes from "./subscription.routes.js";
import visitTypeRoutes from "./visitType.routes.js";
import publicRequestRoutes from "./publicRequest.routes.js";
import customerRoutes from "./customer.routes.js";
import visitRoutes from "./visit.routes.js";

const router = express.Router();

router.use("/internal/jobs", jobsRoutes);
router.use("/auth", authRoutes);
router.use("/requests", requestRoutes);
router.use("/offers", offerRoutes);
router.use("/bookings", bookingRoutes);
router.use("/sessions", sessionRoutes);
router.use("/payments", paymentRoutes);
router.use("/therapist/onboarding", onboardingRoutes);
router.use("/messages", messageRoutes);

router.use("/therapist", therapistRoutes);
router.use("/therapists", therapistPublicRoutes);
router.use("/reviews", reviewRoutes);
router.use("/faqs", faqRoutes);
router.use("/disputes", disputeRoutes);
router.use("/admin", adminRoutes);
router.use("/agency", agencyRoutes);
router.use("/agency/onboarding", agencyOnboardingRoutes);
router.use("/individual/onboarding", individualOnboardingRoutes);
router.use("/notifications", notificationRoutes);
router.use("/ai", aiRoutes);
router.use("/request-options", requestOptionRoutes);
router.use("/subscriptions", subscriptionRoutes);
router.use("/visit-types", visitTypeRoutes);
router.use("/public", publicRequestRoutes);
router.use("/customers", customerRoutes);
// Visit verification spans /bookings/:id/visits, /visits/* and /agencies/*.
router.use("/", visitRoutes);

export default router;