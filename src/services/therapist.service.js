import { APPROVAL_STATUS, PROFILE_IMAGES_BUCKET, SESSION_STATUS, THERAPIST_ATTRIBUTE_CATEGORIES, THERAPIST_DOCUMENT_TYPE_LABELS, THERAPIST_PUBLIC_DOCUMENT_TYPES, USER_ROLES } from "../utils/constants.js";
import { hasContactAccessByUserId } from "../utils/therapistContactAccess.js";
import { prisma, withAdminAccess } from "../config/prisma.js";
import { NotFoundError, BadRequestError, ValidationError, AuthorizationError } from "../utils/errors.js";
import { haversineDistance } from "../utils/distance.js";
import { geocodeZipCode, geocodeAddress, assertCoherenceOrLog } from "./geocoding.service.js";
import { logger } from "../config/logger.js";
import { THERAPIST_FIELD_POLICY, partitionByPolicy } from "../utils/fieldPolicy.js";
import { buildReReviewPayload, buildReviewRestartPayload, recordReReview } from "../utils/reReview.js";
import { deleteFileFromStorage, getProfilePhotoPath } from "./upload.service.js";
import { getSignedUrl } from "./storage.service.js";
import { normalizeEmrSystems } from "../utils/emr.js";

export const getTherapistProfile = async (userId) => {
    const [therapist, completedSessionCount, reviewStats] = await Promise.all([
        prisma.therapistProfile.findUnique({
            where: { userId },
            include: {
                user: { select: { email: true } },
                attributes: true,
                workAreas: true,
                availability: true,
                licenseDocuments: {
                    where: { isDeleted: false },
                    orderBy: { uploadedAt: "desc" },
                },
            },
        }),
        prisma.session.count({
            where: {
                status: SESSION_STATUS.CONFIRMED_BY_CUSTOMER,
                booking: { therapist: { userId } },
            },
        }),
        prisma.review.aggregate({
            where: { therapist: { userId } },
            _avg: { rating: true },
            _count: { rating: true },
        }),
    ]);

    if (!therapist) throw new NotFoundError("Therapist profile not found");

    const attrsByCategory = {};
    for (const attr of therapist.attributes) {
        if (!attrsByCategory[attr.category]) attrsByCategory[attr.category] = [];
        attrsByCategory[attr.category].push(attr.value);
    }

    return {
        ...therapist,
        user: undefined,
        emr: therapist.emr ?? [],
        email: therapist.user?.email ?? null,
        specialties: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.SPECIALTY] ?? [],
        languages: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.LANGUAGE] ?? [],
        certifications: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.CERTIFICATION] ?? [],
        pastSettings: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.PAST_SETTING] ?? [],
        populationExperience: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.POPULATION] ?? [],
        stats: {
            completedVisits: completedSessionCount,
            averageRating: reviewStats._avg.rating
                ? Math.round(reviewStats._avg.rating * 10) / 10
                : null,
            reviewCount: reviewStats._count.rating,
            memberSince: therapist.createdAt,
        },
    };
}

const ADDRESS_FIELDS = ["addressLine1", "addressLine2", "city", "state", "zipCode"];

export const updateTherapistProfile = async (userId, data) => {
    const therapist = await prisma.therapistProfile.findUnique({
        where: { userId },
    });

    if (!therapist) throw new NotFoundError("Therapist profile not found");

    if (!therapist.onboardingComplete) {
        throw new BadRequestError(
            "Please complete onboarding before updating your profile"
        );
    }

    const { writable, reReviewTiers, locked, blocked, unknown } =
        partitionByPolicy(data, THERAPIST_FIELD_POLICY, therapist.approvalStatus);

    if (locked.length > 0 || unknown.length > 0) {
        throw new ValidationError(
            "One or more fields cannot be set directly",
            [...locked, ...unknown].map((field) => ({
                field,
                message: locked.includes(field)
                    ? "This field is managed by the system and cannot be changed"
                    : "Unknown field",
            }))
        );
    }

    if (blocked.length > 0) {
        throw new AuthorizationError(
            `These fields cannot be changed while your application is under review: ${blocked.join(", ")}`
        );
    }

    // Cap guard: attemptedVisitRate cannot exceed ratePerVisit.
    if (writable.attemptedVisitRate != null) {
        const effectiveRate = writable.ratePerVisit !== undefined
            ? writable.ratePerVisit
            : (therapist.ratePerVisit != null ? parseFloat(therapist.ratePerVisit) : null);
        if (effectiveRate == null) {
            throw new BadRequestError(
                "Set your session rate before setting an attempted visit rate."
            );
        }
        if (writable.attemptedVisitRate > effectiveRate) {
            throw new BadRequestError(
                "Attempted visit rate cannot be greater than your session rate."
            );
        }
    }

    // Re-geocode only when an address component is actually part of this update.
    const touchesAddress = ADDRESS_FIELDS.some((f) => writable[f] !== undefined);
    if (touchesAddress) {
        const merged = {
            addressLine1: writable.addressLine1 ?? therapist.addressLine1,
            city: writable.city ?? therapist.city,
            state: writable.state ?? therapist.state,
            zipCode: writable.zipCode ?? therapist.zipCode,
        };
        const full = [merged.addressLine1, merged.city, merged.state, merged.zipCode]
            .filter(Boolean).join(", ");
        const geo = await geocodeAddress(full);
        assertCoherenceOrLog(
            `therapistProfile.${therapist.id}`,
            writable.latitude ?? therapist.latitude,
            writable.longitude ?? therapist.longitude,
            geo.latitude, geo.longitude, 10
        );
        writable.latitude = geo.latitude;
        writable.longitude = geo.longitude;
    }

    const reReviewPayload = buildReReviewPayload(reReviewTiers);
    const reviewRestartPayload = buildReviewRestartPayload(
        therapist.approvalStatus,
        writable,
        THERAPIST_FIELD_POLICY
    );

    if (writable.emr !== undefined) {
        writable.emr = normalizeEmrSystems(writable.emr);
    }

    const updated = await withAdminAccess(async (tx) => {
        return tx.therapistProfile.update({
            where: { userId },
            data: { ...writable, ...reReviewPayload, ...reviewRestartPayload },
        });
    });

    if (
        writable.profilePhotoUrl !== undefined &&
        therapist.profilePhotoUrl &&
        therapist.profilePhotoUrl !== writable.profilePhotoUrl
    ) {
        const supersededPath = getProfilePhotoPath(therapist.profilePhotoUrl);
        if (supersededPath) {
            deleteFileFromStorage(PROFILE_IMAGES_BUCKET, supersededPath);
        }
    }

    if (reReviewTiers.size > 0) {
        recordReReview({
            actorId: userId,
            entityType: "therapist_profile",
            entityId: therapist.id,
            changedFields: Object.keys(writable),
            tiers: reReviewTiers,
        }).catch((err) =>
            logger.error("[TherapistService] recordReReview failed", { error: err.message })
        );
    }

    return updated;
}

export const updateTherapistAttributes = async (userId, data) => {
    const therapist = await prisma.therapistProfile.findUnique({
        where: { userId },
        select: { id: true, onboardingComplete: true },
    });

    if (!therapist) throw new NotFoundError("Therapist profile not found");

    if (!therapist.onboardingComplete) {
        throw new BadRequestError(
            "Please complete onboarding before updating your clinical profile"
        );
    }

    const categoryMap = {
        [THERAPIST_ATTRIBUTE_CATEGORIES.SPECIALTY]: data.specialties,
        [THERAPIST_ATTRIBUTE_CATEGORIES.LANGUAGE]: data.languages,
        [THERAPIST_ATTRIBUTE_CATEGORIES.CERTIFICATION]: data.certifications,
        [THERAPIST_ATTRIBUTE_CATEGORIES.PAST_SETTING]: data.pastSettings,
        [THERAPIST_ATTRIBUTE_CATEGORIES.POPULATION]: data.populationExperience,
    };

    await prisma.$transaction(async (tx) => {
        for (const [category, values] of Object.entries(categoryMap)) {
            if (values === undefined) continue;

            await tx.therapistAttribute.deleteMany({
                where: { therapistId: therapist.id, category },
            });

            if (values.length > 0) {
                await tx.therapistAttribute.createMany({
                    data: values.map((value) => ({
                        therapistId: therapist.id,
                        category,
                        value,
                    })),
                    skipDuplicates: true,
                });
            }
        }
    }, { timeout: 15000 });

    return {
        specialties: data.specialties ?? [],
        languages: data.languages ?? [],
        certifications: data.certifications ?? [],
        pastSettings: data.pastSettings ?? [],
        populationExperience: data.populationExperience ?? [],
    };
};

export const updateWorkAreas = async (therapistId, workAreas) => {
    const geocoded = await Promise.all(
        workAreas.map(async (area) => {
            // ZIP may be empty when therapist selects by city/address — skip geocode, trust frontend coordinates
            if (!area.zipCode) return area;
            const geo = await geocodeZipCode(area.zipCode);
            assertCoherenceOrLog(`workArea.${area.zipCode}`, area.latitude, area.longitude, geo.latitude, geo.longitude, 10);
            return { ...area, ...geo };
        })
    );

    const result = await prisma.$transaction(async (tx) => {
        await tx.workArea.deleteMany({ where: { therapistId } });

        await tx.workArea.createMany({
            data: geocoded.map((area) => ({
                therapistId,
                zipCode: area.zipCode,
                city: area.city,
                state: area.state,
                latitude: area.latitude,
                longitude: area.longitude,
                radiusMiles: area.radiusMiles ?? 25,
            })),
        });

        return tx.workArea.findMany({ where: { therapistId } });
    }, { timeout: 15000 });

    // Log-only: flag work areas outside the therapist's licensed states. Never
    // blocks the save — this is a visibility check for follow-up, not enforcement.
    const profile = await prisma.therapistProfile.findUnique({
        where: { id: therapistId },
        select: { licenseState: true, additionalLicenseStates: true },
    });

    if (profile) {
        const licensed = new Set(
            [profile.licenseState, ...(profile.additionalLicenseStates ?? [])].filter(Boolean)
        );
        const unlicensed = [...new Set(
            result.map((a) => a.state).filter((s) => s && !licensed.has(s))
        )];

        if (unlicensed.length > 0) {
            logger.warn("[TherapistService] Work area outside licensed states", {
                therapistId,
                unlicensedStates: unlicensed,
                licensedStates: [...licensed],
            });
        }
    }

    return result;
}

export const updateAvailability = async (userId, scheduleData) => {
    const therapist = await prisma.therapistProfile.findUnique({
        where: { userId },
    });

    if (!therapist) throw new NotFoundError("Therapist profile not found");

    // Delete existing availability
    await prisma.availability.deleteMany({
        where: { therapistId: therapist.id }
    });

    // Create new availability records (same pattern as onboarding.service.js)
    const daysOfWeek = [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
    ];

    const availabilityRecords = daysOfWeek
        .filter((day) => scheduleData[day]?.enabled)
        .map((day) => ({
            therapistId: therapist.id,
            dayOfWeek: day,
            isEnabled: true,
            timeBlocks: scheduleData[day].timeBlocks,
        }));

    if (availabilityRecords.length > 0) {
        await prisma.availability.createMany({
            data: availabilityRecords,
        });
    }

    const updatedAvailability = await prisma.availability.findMany({
        where: { therapistId: therapist.id }
    });

    return updatedAvailability;
};

export const searchTherapists = async ({
    latitude,
    longitude,
    radiusMiles = 50,
    primaryLicenseType,
    sortBy,
    page = 1,
    limit = 20,
}) => {
    const hasLocation = latitude !== undefined && longitude !== undefined;

    let therapists;
    let total;

    const where = {
        approvalStatus: APPROVAL_STATUS.APPROVED,
        onboardingComplete: true,
        user: { isActive: true },
    };

    // Multi-value license type filter (comma-separated)
    if (primaryLicenseType) {
        const types = primaryLicenseType.split(",").map((t) => t.trim()).filter(Boolean);
        if (types.length === 1) {
            where.primaryLicenseType = { equals: types[0], mode: "insensitive" };
        } else if (types.length > 1) {
            where.OR = types.map((t) => ({
                primaryLicenseType: { equals: t, mode: "insensitive" },
            }));
        }
    }

    // Determine sort order for non-geo queries
    const getOrderBy = () => {
        switch (sortBy) {
            case "experience":
                return { yearsOfExperience: "desc" };
            case "newest":
                return { createdAt: "desc" };
            // "rating" and "relevance" are handled post-query (computed fields)
            default:
                return { createdAt: "desc" };
        }
    };

    if (hasLocation) {
        const allTherapists = await prisma.therapistProfile.findMany({
            where,
            include: {
                workAreas: true,
                reviews: { select: { rating: true } },
            },
        });

        // Filter by radius overlap: search point within any work area circle
        const geoFiltered = allTherapists.filter((therapist) =>
            therapist.workAreas.some((area) => {
                const distance = haversineDistance(
                    latitude,
                    longitude,
                    parseFloat(area.latitude),
                    parseFloat(area.longitude)
                );
                return distance <= area.radiusMiles && distance <= radiusMiles;
            })
        );

        geoFiltered.forEach((therapist) => {
            therapist._minDistance = Math.min(
                ...therapist.workAreas.map((area) =>
                    haversineDistance(
                        latitude,
                        longitude,
                        parseFloat(area.latitude),
                        parseFloat(area.longitude)
                    )
                )
            );
        });

        // Apply sorting on the geo-filtered set
        sortTherapists(geoFiltered, sortBy);

        total = geoFiltered.length;

        // Manual pagination on the geo-filtered set
        const start = (page - 1) * limit;
        therapists = geoFiltered.slice(start, start + limit);
    } else {
        // No location — return all approved therapists, paginated
        // For rating sort, we fetch all and sort post-query (computed field)
        if (sortBy === "rating" || sortBy === "relevance") {
            const allTherapists = await prisma.therapistProfile.findMany({
                where,
                include: {
                    workAreas: true,
                    reviews: { select: { rating: true } },
                },
            });

            sortTherapists(allTherapists, sortBy);

            total = allTherapists.length;
            const start = (page - 1) * limit;
            therapists = allTherapists.slice(start, start + limit);
        } else {
            const [therapists_result, total_result] = await Promise.all([
                prisma.therapistProfile.findMany({
                    where,
                    include: {
                        workAreas: true,
                        reviews: { select: { rating: true } },
                    },
                    skip: (page - 1) * limit,
                    take: limit,
                    orderBy: getOrderBy(),
                }),
                prisma.therapistProfile.count({ where }),
            ]);

            therapists = therapists_result;
            total = total_result;
        }
    }

    // Map to public response shape with aggregated review stats
    const result = therapists.map((t) => {
        const reviewCount = t.reviews.length;
        const averageRating =
            reviewCount > 0
                ? parseFloat(
                    (
                        t.reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
                    ).toFixed(2)
                )
                : null;

        return {
            id: t.id,
            userId: t.userId,
            fullName: t.fullName,
            specialization: t.specialization,
            profilePhotoUrl: t.profilePhotoUrl,
            hipaaAttested: t.hipaaAttested,
            yearsOfExperience: t.yearsOfExperience,
            primaryLicenseType: t.primaryLicenseType,
            professionalSummary: t.professionalSummary,
            ratePerVisit: t.ratePerVisit,
            attemptedVisitRate: t.attemptedVisitRate,
            workAreas: t.workAreas.map((wa) => ({
                city: wa.city,
                state: wa.state,
                latitude: wa.latitude,
                longitude: wa.longitude,
            })),
            averageRating,
            reviewCount,
        };
    });

    return {
        therapists: result,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

/**
 * Sort therapists in-place by the given sort criteria.
 * Handles computed fields (rating) that can't be sorted at the DB level.
 */
function sortTherapists(therapists, sortBy) {
    const getAvgRating = (t) => {
        if (!t.reviews || t.reviews.length === 0) return 0;
        return t.reviews.reduce((sum, r) => sum + r.rating, 0) / t.reviews.length;
    };

    switch (sortBy) {
        case "relevance":
            if (therapists.length > 0 && therapists[0]._minDistance !== undefined) {
                therapists.sort((a, b) => (a._minDistance || 0) - (b._minDistance || 0));
            } else {
                therapists.sort((a, b) => getAvgRating(b) - getAvgRating(a));
            }
            break;
        case "rating":
            therapists.sort((a, b) => getAvgRating(b) - getAvgRating(a));
            break;
        case "experience":
            therapists.sort((a, b) => (b.yearsOfExperience || 0) - (a.yearsOfExperience || 0));
            break;
        case "newest":
            therapists.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            break;
        default:
            therapists.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            break;
    }
}

export const getTherapistPublicProfile = async (therapistId, viewerUserId = null, viewerRole = null) => {
    const [therapist, completedVisitCount, canViewContact] = await Promise.all([
        prisma.therapistProfile.findUnique({
            where: { id: therapistId },
            include: {
                user: { select: { isActive: true, email: true } },
                attributes: true,
                workAreas: true,
                availability: true,
                reviews: { select: { rating: true } },
                licenseDocuments: {
                    where: {
                        isDeleted: false,
                        documentType: { in: [...THERAPIST_PUBLIC_DOCUMENT_TYPES] },
                    },
                    orderBy: { uploadedAt: "desc" },
                    select: {
                        id: true,
                        documentType: true,
                        fileName: true,
                        fileSize: true,
                        mimeType: true,
                        uploadedAt: true,
                    },
                },
            },
        }),
        prisma.session.count({
            where: {
                status: SESSION_STATUS.CONFIRMED_BY_CUSTOMER,
                booking: { therapist: { id: therapistId } },
            },
        }),
        hasContactAccessByUserId(viewerUserId, therapistId),
    ]);

    if (!therapist || therapist.approvalStatus !== APPROVAL_STATUS.APPROVED || therapist.user?.isActive === false) {
        throw new NotFoundError("Therapist not found");
    }

    const reviewCount = therapist.reviews.length;
    const averageRating =
        reviewCount > 0
            ? parseFloat(
                (
                    therapist.reviews.reduce((sum, r) => sum + r.rating, 0) /
                    reviewCount
                ).toFixed(2)
            )
            : null;

    const attrsByCategory = {};
    for (const attr of therapist.attributes) {
        if (!attrsByCategory[attr.category]) attrsByCategory[attr.category] = [];
        attrsByCategory[attr.category].push(attr.value);
    }

    const documents = therapist.licenseDocuments.map((doc) => ({
        id: doc.id,
        documentType: doc.documentType,
        title: THERAPIST_DOCUMENT_TYPE_LABELS[doc.documentType] || doc.documentType,
        fileName: doc.fileName,
        fileSize: doc.fileSize,
        mimeType: doc.mimeType,
        uploadedAt: doc.uploadedAt,
    }));

    return {
        id: therapist.id,
        userId: therapist.userId,
        fullName: therapist.fullName,
        canViewContact,
        ...(canViewContact && { phone: therapist.phone }),
        ...(canViewContact && { email: therapist.user?.email }),
        profilePhotoUrl: therapist.profilePhotoUrl,
        yearsOfExperience: therapist.yearsOfExperience,
        yearsInHomeHealth: therapist.yearsInHomeHealth,
        primaryLicenseType: therapist.primaryLicenseType,
        ...(viewerRole === USER_ROLES.CUSTOMER && { npiNumber: therapist.npiNumber }),
        professionalSummary: therapist.professionalSummary,
        emr: therapist.emr ?? [],
        ratePerVisit: therapist.ratePerVisit,
        attemptedVisitRate: therapist.attemptedVisitRate,
        evaluationRate: therapist.evaluationRate,
        travelFee: therapist.travelFee,
        availableFrom: therapist.availableFrom,
        hipaaAttested: therapist.hipaaAttested,
        licenseVerified: therapist.licenseVerified,
        insuranceVerified: therapist.insuranceVerified,
        memberSince: therapist.createdAt,
        specialties: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.SPECIALTY] ?? [],
        languages: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.LANGUAGE] ?? [],
        certifications: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.CERTIFICATION] ?? [],
        pastSettings: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.PAST_SETTING] ?? [],
        populationExperience: attrsByCategory[THERAPIST_ATTRIBUTE_CATEGORIES.POPULATION] ?? [],
        workAreas: therapist.workAreas.map((wa) => ({
            id: wa.id,
            zipCode: wa.zipCode,
            city: wa.city,
            state: wa.state,
            latitude: wa.latitude,
            longitude: wa.longitude,
            radiusMiles: wa.radiusMiles,
        })),
        availability: therapist.availability,
        documents,
        stats: {
            completedVisits: completedVisitCount,
            averageRating,
            reviewCount,
            memberSince: therapist.createdAt,
        },
        averageRating,
        reviewCount,
    };
};

const PUBLIC_DOCUMENT_SIGNED_URL_TTL_SECONDS = 60;

/**
 * Issue a short-lived signed URL for a public-safe therapist document.
 * Only license / insurance / HIPAA certificate files on approved profiles.
 *
 * @param {string} therapistId
 * @param {string} documentId
 * @returns {Promise<{signedUrl: string, expiresIn: number, fileName: string, fileSize: number, title: string}>}
 */
export const getTherapistPublicDocumentSignedUrl = async (therapistId, documentId) => {
    const document = await prisma.licenseDocument.findFirst({
        where: {
            id: documentId,
            therapistId,
            isDeleted: false,
            documentType: { in: [...THERAPIST_PUBLIC_DOCUMENT_TYPES] },
            therapist: {
                approvalStatus: APPROVAL_STATUS.APPROVED,
                user: { isActive: true },
            },
        },
        select: {
            fileName: true,
            fileSize: true,
            documentType: true,
            bucket: true,
            documentUrl: true,
        },
    });

    if (!document) {
        throw new NotFoundError("Document not found");
    }

    const { signedUrl } = await getSignedUrl(
        document.bucket,
        document.documentUrl,
        PUBLIC_DOCUMENT_SIGNED_URL_TTL_SECONDS
    );

    return {
        signedUrl,
        expiresIn: PUBLIC_DOCUMENT_SIGNED_URL_TTL_SECONDS,
        fileName: document.fileName,
        fileSize: document.fileSize,
        title: THERAPIST_DOCUMENT_TYPE_LABELS[document.documentType] || document.documentType,
    };
};

export const getTherapistReviews = async (therapistId, page = 1, limit = 10) => {
    const therapist = await prisma.therapistProfile.findUnique({
        where: { id: therapistId },
        include: { user: { select: { isActive: true } } },
    });

    if (!therapist || therapist.approvalStatus !== APPROVAL_STATUS.APPROVED || therapist.user?.isActive === false) {
        throw new NotFoundError("Therapist not found");
    }

    const where = { therapistId };

    const [reviews, total] = await Promise.all([
        prisma.review.findMany({
            where,
            include: {
                customer: {
                    select: {
                        fullName: true
                    },
                },
            },
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit,
        }),
        prisma.review.count({ where }),
    ]);

    return {
        reviews,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getPlatformStats = async () => {
    const [therapistCount, sessionCount, avgRating, distinctCities, distinctStates] = await Promise.all([
        prisma.therapistProfile.count({
            where: { approvalStatus: APPROVAL_STATUS.APPROVED, onboardingComplete: true, user: { isActive: true } },
        }),
        prisma.session.count({
            where: { status: SESSION_STATUS.CONFIRMED_BY_CUSTOMER },
        }),
        prisma.review.aggregate({ _avg: { rating: true } }),
        prisma.workArea.findMany({
            where: { therapist: { approvalStatus: APPROVAL_STATUS.APPROVED, onboardingComplete: true, user: { isActive: true } } },
            distinct: ["city"],
            select: { city: true },
        }),
        prisma.workArea.findMany({
            where: { therapist: { approvalStatus: APPROVAL_STATUS.APPROVED, onboardingComplete: true, user: { isActive: true } } },
            distinct: ["state"],
            select: { state: true },
        }),
    ]);

    return {
        therapists: therapistCount,
        sessionsCompleted: sessionCount,
        averageRating: avgRating._avg.rating ? parseFloat(avgRating._avg.rating.toFixed(1)) : 4.8,
        citiesCovered: distinctCities.length,
        statesCovered: distinctStates.length,
    };
};
