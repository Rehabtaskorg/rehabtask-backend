import { prisma } from "../config/prisma.js";
import { BadRequestError } from "../utils/errors.js";
import { logger } from "../config/logger.js";
import { DEFAULT_SERVICE_FEE_RATES, PLAN_TYPES, SELLABLE_PLAN_TYPES } from "../utils/constants.js";

const CONFIGURABLE_TIERS = SELLABLE_PLAN_TYPES;

const fallbackRate = (tier) => DEFAULT_SERVICE_FEE_RATES[tier] ?? DEFAULT_SERVICE_FEE_RATES[PLAN_TYPES.FREE];

export const getServiceFeeRate = async (tier) => {
    const config = await prisma.serviceFeeConfig.findFirst({
        where: { tier, effectiveFrom: { lte: new Date() } },
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    });
    if (config) return parseFloat(config.rate);

    const rate = fallbackRate(tier);
    logger.warn("[ServiceFeeService] No DB rate found, using default", { tier, default: rate });
    return rate;
};

export const getServiceFeeRatesWithMeta = async () => {
    const configs = await prisma.serviceFeeConfig.findMany({
        where: { tier: { in: CONFIGURABLE_TIERS }, effectiveFrom: { lte: new Date() } },
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
        distinct: ["tier"],
        include: { createdByAdmin: { select: { id: true, email: true } } },
    });

    const byTier = new Map(configs.map((c) => [c.tier, c]));

    return CONFIGURABLE_TIERS.map((tier) => {
        const config = byTier.get(tier);
        return {
            tier,
            rate: config ? parseFloat(config.rate) : fallbackRate(tier),
            effectiveFrom: config?.effectiveFrom ?? null,
            createdByAdmin: config?.createdByAdmin ?? null,
            isDefault: !config,
        };
    });
};

export const setServiceFeeRate = async (tier, rate, adminId, effectiveFrom) => {
    if (!CONFIGURABLE_TIERS.includes(tier)) {
        throw new BadRequestError(`Invalid tier. Expected one of: ${CONFIGURABLE_TIERS.join(", ")}`);
    }
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > 1) {
        throw new BadRequestError("Service fee rate must be a number between 0 and 1 (e.g. 0.13 for 13%)");
    }

    const effective = effectiveFrom ? new Date(effectiveFrom) : new Date();
    if (isNaN(effective.getTime())) {
        throw new BadRequestError("Invalid effectiveFrom date");
    }

    const config = await prisma.serviceFeeConfig.create({
        data: { tier, rate, effectiveFrom: effective, createdByAdminId: adminId },
        include: { createdByAdmin: { select: { id: true, email: true } } },
    });

    logger.info("[ServiceFeeService] Service fee rate updated", { tier, rate, effectiveFrom: effective, byAdmin: adminId });
    return config;
};

export const seedServiceFeeRates = async (adminId) => {
    if (!adminId) throw new BadRequestError("adminId is required to seed service fee rates");

    const existing = await prisma.serviceFeeConfig.findMany({
        where: { tier: { in: CONFIGURABLE_TIERS } },
        distinct: ["tier"],
        select: { tier: true },
    });
    const seeded = new Set(existing.map((c) => c.tier));

    const toCreate = CONFIGURABLE_TIERS
        .filter((tier) => !seeded.has(tier))
        .map((tier) => ({ tier, rate: DEFAULT_SERVICE_FEE_RATES[tier], createdByAdminId: adminId }));

    if (toCreate.length === 0) {
        logger.info("[ServiceFeeService] Seed skipped — all tiers already configured");
        return { created: 0 };
    }

    await prisma.serviceFeeConfig.createMany({ data: toCreate });
    logger.info("[ServiceFeeService] Seeded service fee rates", { tiers: toCreate.map((t) => t.tier) });
    return { created: toCreate.length };
};

export const getServiceFeeHistory = async ({ page = 1, limit = 20, tier } = {}) => {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 20));
    const where = tier ? { tier } : {};

    const [configs, total] = await Promise.all([
        prisma.serviceFeeConfig.findMany({
            where,
            orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
            include: { createdByAdmin: { select: { id: true, email: true } } },
            skip: (safePage - 1) * safeLimit,
            take: safeLimit,
        }),
        prisma.serviceFeeConfig.count({ where }),
    ]);

    return { configs, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) } };
};
