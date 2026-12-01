import express from "express";
import {
    getNotificationsController,
    markAllAsReadController,
    markAsReadController
} from "../controllers/notification.controller.js";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { notificationPreferencesSchema } from "../validators/visit.schema.js";
import { getPreferencesController, updatePreferencesController } from "../controllers/notificationPreference.controller.js";

const router = express.Router();

// GET /api/notifications — user's own notifications (?page, ?limit, ?unreadOnly)
router.get("/", authenticate, getNotificationsController);

// PUT /api/notifications/read-all — mark all as read
router.put("/read-all", authenticate, markAllAsReadController);

// GET/PUT /api/notifications/preferences — email/SMS opt-out (default both on)
router.get("/preferences", authenticate, getPreferencesController);
router.put("/preferences", authenticate, validate(notificationPreferencesSchema), updatePreferencesController);

// PUT /api/notifications/:notificationId/read — mark one as read
router.put("/:notificationId/read", authenticate, markAsReadController);

export default router;