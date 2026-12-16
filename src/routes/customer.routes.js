import express from "express";
import { USER_ROLES } from "../utils/constants.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { updateCustomerProfileSchema } from "../validators/customer.schema.js";
import {
    getCustomerProfileController,
    updateCustomerProfileController,
    uploadCustomerProfileDocumentController,
} from "../controllers/customer.controller.js";
import { uploadDocument as uploadDocumentMiddleware, handleMulterError } from "../middleware/upload.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize([USER_ROLES.CUSTOMER]));

router.get("/profile", getCustomerProfileController);
router.put("/profile", validate(updateCustomerProfileSchema), updateCustomerProfileController);
router.post(
    "/profile/documents",
    uploadDocumentMiddleware,
    handleMulterError,
    uploadCustomerProfileDocumentController
);

export default router;
