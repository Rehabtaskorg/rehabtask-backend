import express from "express";
import { validate } from "../../middleware/validate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { setServiceFeeRateSchema, adminListServiceFeeHistoryQuerySchema } from "../../validators/admin.schema.js";
import {
    getServiceFeeRatesController,
    setServiceFeeRateController,
    getServiceFeeHistoryController,
} from "../../controllers/admin.serviceFee.controller.js";
import { adminOrSubAdmin, adminOnly } from "./adminMiddleware.js";

const router = express.Router();

router.get("/service-fees/rates", ...adminOrSubAdmin, requirePermission("commission"), getServiceFeeRatesController);
router.get("/service-fees/history", ...adminOrSubAdmin, requirePermission("commission"), validate(adminListServiceFeeHistoryQuerySchema, "query"), getServiceFeeHistoryController);
router.post("/service-fees/rates", ...adminOnly, validate(setServiceFeeRateSchema), setServiceFeeRateController);

export default router;
