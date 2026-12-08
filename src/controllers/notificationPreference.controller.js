import { getNotificationPreferences, updateNotificationPreferences } from "../services/visitNotification.service.js";

/** GET /notifications/preferences */
export const getPreferencesController = async (req, res, next) => {
    try {
        res.status(200).json({ success: true, data: await getNotificationPreferences(req.user.id) });
    } catch (error) {
        next(error);
    }
};

/** PUT /notifications/preferences */
export const updatePreferencesController = async (req, res, next) => {
    try {
        res.status(200).json({ success: true, data: await updateNotificationPreferences(req.user.id, req.body) });
    } catch (error) {
        next(error);
    }
};
