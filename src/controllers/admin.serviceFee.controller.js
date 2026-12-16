import {
    getServiceFeeRate,
    getServiceFeeRatesWithMeta,
    setServiceFeeRate,
    getServiceFeeHistory,
} from "../services/serviceFee.service.js";
import { logAction } from "../services/audit.service.js";

const getServiceFeeRatesController = async (_req, res, next) => {
    try {
        const rates = await getServiceFeeRatesWithMeta();
        res.status(200).json({ success: true, data: rates });
    } catch (error) {
        next(error);
    }
};

const setServiceFeeRateController = async (req, res, next) => {
    try {
        const adminId = req.user.id;
        const { tier, rate, effectiveFrom } = req.body;

        const oldRate = await getServiceFeeRate(tier);
        const config = await setServiceFeeRate(tier, rate, adminId, effectiveFrom);

        await logAction({
            actorId: adminId,
            action: "service_fee.rate_updated",
            entityType: "service_fee",
            entityId: config.id,
            changes: { tier, rate: { from: oldRate, to: rate }, effectiveFrom: config.effectiveFrom },
        });

        res.status(201).json({ success: true, data: config });
    } catch (error) {
        next(error);
    }
};

const getServiceFeeHistoryController = async (req, res, next) => {
    try {
        const { tier, page, limit } = req.query;
        const result = await getServiceFeeHistory({ tier, page, limit });
        res.status(200).json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
};

export {
    getServiceFeeRatesController,
    setServiceFeeRateController,
    getServiceFeeHistoryController,
};
