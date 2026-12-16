import { prisma } from "../config/prisma.js";
import {
    THERAPIST_DOCUMENTS_BUCKET,
    AGENCY_DOCUMENTS_BUCKET,
    INDIVIDUAL_DOCUMENTS_BUCKET,
    APPROVAL_STATUS,
    PROFILE_GENERAL_DOCUMENT_TYPE,
    PROFILE_GENERAL_DOCUMENT_MAX,
    CUSTOMER_TYPES,
} from "../utils/constants.js";
import { NotFoundError, BadRequestError } from "../utils/errors.js";
import { logAction } from "./audit.service.js";
import { logger } from "../config/logger.js";
import { saveToGcs, buildDocumentPath, checkUploadRateLimit } from "./upload.service.js";

/**
 * Upload a miscellaneous "general" document from the profile Documents section.
 * Available once the user has a profile (not gated on onboarding mutable status).
 *
 * @param {{ userId: string, file: import("multer").File, uploadIp?: string|null }} params
 */
export const uploadProfileGeneralDocument = async ({ userId, file, uploadIp = null }) => {
    if (!file) throw new BadRequestError("A file is required", "FILE_REQUIRED");

    const user = await prisma.user.findUnique({
        where: { id: userId },
        include: {
            therapistProfile: { select: { id: true } },
            customerProfile: { select: { id: true, customerType: true } },
        },
    });
    if (!user) throw new NotFoundError("User not found");

    const isTherapist = Boolean(user.therapistProfile);
    const profile = user.therapistProfile ?? user.customerProfile;
    if (!profile) throw new NotFoundError("Profile not found");

    await checkUploadRateLimit(userId);

    const ownerWhere = isTherapist
        ? { therapistId: profile.id }
        : user.customerProfile.customerType === CUSTOMER_TYPES.AGENCY
            ? { agencyId: profile.id }
            : { customerId: profile.id };

    const activeGeneral = await prisma.licenseDocument.count({
        where: {
            ...ownerWhere,
            documentType: PROFILE_GENERAL_DOCUMENT_TYPE,
            isDeleted: false,
        },
    });
    if (activeGeneral >= PROFILE_GENERAL_DOCUMENT_MAX) {
        throw new BadRequestError(
            `You can upload up to ${PROFILE_GENERAL_DOCUMENT_MAX} general documents. Remove one before uploading another.`,
            "GENERAL_DOCUMENT_LIMIT"
        );
    }

    const isAgency = !isTherapist && user.customerProfile.customerType === CUSTOMER_TYPES.AGENCY;
    const bucket = isTherapist
        ? THERAPIST_DOCUMENTS_BUCKET
        : isAgency
            ? AGENCY_DOCUMENTS_BUCKET
            : INDIVIDUAL_DOCUMENTS_BUCKET;
    const folder = isTherapist ? "profile" : isAgency ? "agency-profile" : "individual-profile";
    const filePath = buildDocumentPath(userId, folder, file.originalname);
    await saveToGcs(bucket, filePath, file);

    const ownerLink = isTherapist
        ? { therapistId: profile.id }
        : isAgency
            ? { agencyId: profile.id }
            : { customerId: profile.id };

    const document = await prisma.licenseDocument.create({
        data: {
            ...ownerLink,
            userId,
            documentUrl: filePath,
            bucket,
            documentType: PROFILE_GENERAL_DOCUMENT_TYPE,
            fileName: file.originalname,
            mimeType: file.mimetype,
            fileSize: file.size,
            status: APPROVAL_STATUS.PENDING,
            uploadIp,
            isDeleted: false,
        },
    });

    logAction({
        actorId: userId,
        action: "document.profile_general_uploaded",
        entityType: "license_document",
        entityId: document.id,
        changes: { documentType: PROFILE_GENERAL_DOCUMENT_TYPE, fileName: document.fileName },
    }).catch((err) => logger.error("[ProfileDocument] audit failed", { error: err.message }));

    return {
        id: document.id,
        path: filePath,
        fileName: document.fileName,
        fileSize: document.fileSize,
        mimeType: document.mimeType,
        documentType: document.documentType,
        status: document.status,
        uploadedAt: document.uploadedAt,
    };
};
