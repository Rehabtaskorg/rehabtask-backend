/**
 * Local-only mock data seeder.
 *
 * Usage:
 *   npm run prisma:seed:mock
 *
 * Idempotent: re-running skips records tagged with MOCK_TAG emails / markers.
 * Creates loginable Firebase Identity Platform users when ADC is available;
 * otherwise attaches mock profiles to existing local users where possible.
 */
import "dotenv/config";
import { randomUUID } from "crypto";
import { prisma } from "../src/config/prisma.js";
import { getIdentityPlatformAuth } from "../src/config/identityPlatform.js";

// ADC user credentials need an explicit quota project for Identity Toolkit.
if (!process.env.GOOGLE_CLOUD_QUOTA_PROJECT && process.env.GCP_PROJECT_ID) {
    process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GCP_PROJECT_ID;
}

const MOCK_PASSWORD = "Test1234!";
const MOCK_TAG = "[mock]";

const DAYS = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d;
};

const MOCK_USERS = {
    agency: {
        email: "agency.mock@rehabtask.local",
        role: "customer",
        fullName: "Agency Mock Admin",
        customerType: "agency",
        agencyName: "Gaabor Mock Agency",
        phone: "+13125550101",
    },
    individual: {
        email: "individual.mock@rehabtask.local",
        role: "customer",
        fullName: "Test Doe",
        customerType: "individual",
        phone: "+13125550102",
    },
    therapistPt: {
        email: "therapist.pt.mock@rehabtask.local",
        role: "therapist",
        fullName: "Ardyyy Test",
        phone: "+13126854387",
        primaryLicenseType: "Physical Therapist",
        specialization: "Home Health PT",
    },
    therapistOt: {
        email: "therapist.ot.mock@rehabtask.local",
        role: "therapist",
        fullName: "Aura Doe",
        phone: "+13125550104",
        primaryLicenseType: "Occupational Therapist",
        specialization: "Home Health OT",
    },
    therapistPta: {
        email: "therapist.pta.mock@rehabtask.local",
        role: "therapist",
        fullName: "PTA Assistant Mock",
        phone: "+13125550105",
        primaryLicenseType: "Physical Therapist Assistant",
        specialization: "PTA Follow-up",
    },
};

async function ensureAuthUser({ email, password, role, fullName }) {
    const auth = getIdentityPlatformAuth();
    try {
        const existing = await auth.getUserByEmail(email);
        await auth.updateUser(existing.uid, {
            password,
            emailVerified: true,
            displayName: fullName,
            disabled: false,
        });
        return existing.uid;
    } catch (err) {
        if (err?.code !== "auth/user-not-found") throw err;
        const created = await auth.createUser({
            email,
            password,
            emailVerified: true,
            displayName: fullName,
            disabled: false,
        });
        try {
            await auth.setCustomUserClaims(created.uid, { role });
        } catch {
            // Tenant claims optional for local login
        }
        return created.uid;
    }
}

async function ensureDbUser({ uid, email, role }) {
    const byEmail = await prisma.user.findUnique({ where: { email } });
    if (byEmail) {
        return prisma.user.update({
            where: { email },
            data: { emailVerified: true, isActive: true, role },
        });
    }
    const byId = await prisma.user.findUnique({ where: { id: uid } });
    if (byId) {
        return prisma.user.update({
            where: { id: uid },
            data: { email, emailVerified: true, isActive: true, role },
        });
    }
    return prisma.user.create({
        data: {
            id: uid,
            email,
            passwordHash: "",
            role,
            emailVerified: true,
            isActive: true,
        },
    });
}

async function ensureAgencyCustomer(userId, spec) {
    const existing = await prisma.customerProfile.findUnique({ where: { userId } });
    if (existing) {
        return prisma.customerProfile.update({
            where: { userId },
            data: {
                customerType: "agency",
                fullName: spec.fullName,
                agencyName: spec.agencyName,
                phone: spec.phone,
                smsOptIn: true,
                addressLine1: "233 S Wacker Dr",
                city: "Chicago",
                state: "IL",
                zipCode: "60606",
                location: "Chicago, IL",
                onboardingComplete: true,
                onboardingStep: 99,
                approvalStatus: "approved",
                approvedAt: new Date(),
            },
        });
    }
    return prisma.customerProfile.create({
        data: {
            userId,
            customerType: "agency",
            fullName: spec.fullName,
            agencyName: spec.agencyName,
            phone: spec.phone,
            smsOptIn: true,
            addressLine1: "233 S Wacker Dr",
            city: "Chicago",
            state: "IL",
            zipCode: "60606",
            location: "Chicago, IL",
            onboardingComplete: true,
            onboardingStep: 99,
            approvalStatus: "approved",
            approvedAt: new Date(),
        },
    });
}

async function ensureIndividualCustomer(userId, spec) {
    const existing = await prisma.customerProfile.findUnique({ where: { userId } });
    if (existing) {
        return prisma.customerProfile.update({
            where: { userId },
            data: {
                customerType: "individual",
                fullName: spec.fullName,
                phone: spec.phone,
                smsOptIn: true,
                addressLine1: "200 E Randolph St",
                city: "Chicago",
                state: "IL",
                zipCode: "60601",
                location: "Chicago, IL",
                dateOfBirth: new Date("1996-09-23"),
                onboardingComplete: true,
                onboardingStep: 99,
                approvalStatus: "approved",
                approvedAt: new Date(),
            },
        });
    }
    return prisma.customerProfile.create({
        data: {
            userId,
            customerType: "individual",
            fullName: spec.fullName,
            phone: spec.phone,
            smsOptIn: true,
            addressLine1: "200 E Randolph St",
            city: "Chicago",
            state: "IL",
            zipCode: "60601",
            location: "Chicago, IL",
            dateOfBirth: new Date("1996-09-23"),
            onboardingComplete: true,
            onboardingStep: 99,
            approvalStatus: "approved",
            approvedAt: new Date(),
        },
    });
}

async function ensureTherapist(userId, spec) {
    const existing = await prisma.therapistProfile.findUnique({ where: { userId } });
    const base = {
        fullName: spec.fullName,
        phone: spec.phone,
        smsOptIn: true,
        addressLine1: "350 N Orleans St",
        city: "Chicago",
        state: "IL",
        zipCode: "60654",
        latitude: 41.8885,
        longitude: -87.6364,
        primaryLicenseType: spec.primaryLicenseType,
        specialization: spec.specialization,
        professionalSummary: `${MOCK_TAG} Experienced ${spec.primaryLicenseType} available for home health visits in Chicago.`,
        yearsOfExperience: 8,
        yearsInHomeHealth: 5,
        licenseNumber: existing?.licenseNumber || `MOCK-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`,
        licenseState: "IL",
        ratePerVisit: 95,
        evaluationRate: 125,
        attemptedVisitRate: 45,
        travelFee: 15,
        doesHomeVisits: true,
        onboardingComplete: true,
        onboardingStep: 99,
        approvalStatus: "approved",
        approvedAt: new Date(),
        hipaaAttested: true,
        hipaaAttestedAt: new Date(),
        licenseVerified: true,
        insuranceVerified: true,
        backgroundCheckStatus: "completed",
        availableFrom: new Date(),
        caseloadCapacity: 20,
        planTier: "pro",
    };

    const therapist = existing
        ? await prisma.therapistProfile.update({ where: { userId }, data: base })
        : await prisma.therapistProfile.create({ data: { userId, ...base } });

    const workAreaCount = await prisma.workArea.count({ where: { therapistId: therapist.id } });
    if (workAreaCount === 0) {
        await prisma.workArea.create({
            data: {
                therapistId: therapist.id,
                zipCode: "60606",
                city: "Chicago",
                state: "IL",
                latitude: 41.8818,
                longitude: -87.6298,
                radiusMiles: 25,
            },
        });
    }

    return therapist;
}

async function ensureSubscription(customerId) {
    const existing = await prisma.subscription.findFirst({
        where: { customerId, status: "active" },
    });
    if (existing) return existing;
    return prisma.subscription.create({
        data: {
            customerId,
            planType: "pro",
            status: "active",
            visitLimit: 100,
            jobPostingLimit: 25,
            sessionsUsed: 0,
            currentPeriodStart: DAYS(-5),
            currentPeriodEnd: DAYS(25),
        },
    });
}

async function ensurePatients(agencyId) {
    const names = [
        { fullName: "Test Doe", phone: "+10000000000", dob: "1996-09-23", gender: "female" },
        { fullName: "Jordan Blake", phone: "+13125550111", dob: "1988-03-12", gender: "male" },
        { fullName: "Casey Nguyen", phone: "+13125550112", dob: "1975-11-02", gender: "female" },
    ];

    const patients = [];
    for (const p of names) {
        let patient = await prisma.patient.findFirst({
            where: { agencyId, fullName: p.fullName },
        });
        if (!patient) {
            patient = await prisma.patient.create({
                data: {
                    agencyId,
                    fullName: p.fullName,
                    phone: p.phone,
                    email: `${p.fullName.toLowerCase().replace(/\s+/g, ".")}@example.com`,
                    gender: p.gender,
                    dateOfBirth: new Date(p.dob),
                    certificationStart: DAYS(-15),
                    certificationEnd: DAYS(45),
                    addressLine1: "123 Mock St",
                    city: "Chicago",
                    state: "IL",
                    zipCode: "60606",
                    latitude: 41.882,
                    longitude: -87.63,
                    isActive: true,
                },
            });
        }
        patients.push(patient);
    }
    return patients;
}

async function getVisitType(code) {
    return prisma.visitType.findUnique({ where: { code } });
}

async function createRequestOfferBooking({
    customerId,
    patientId,
    therapist,
    serviceType,
    visitTypeCode,
    status,
    sessionStatus,
    withPayment = true,
    description,
}) {
    const visitType = await getVisitType(visitTypeCode);
    const marker = `${MOCK_TAG} ${description}`;

    const existing = await prisma.therapyRequest.findFirst({
        where: { customerId, description: marker },
        include: { offers: { include: { booking: true } } },
    });
    if (existing?.offers?.[0]?.booking) {
        return existing.offers[0].booking;
    }

    const request = existing || await prisma.therapyRequest.create({
        data: {
            customerId,
            patientId: patientId || null,
            serviceType,
            description: marker,
            specialInstructions: "EVV IN KINNSER — ring doorbell twice",
            preferredDate: DAYS(3),
            location: "Chicago, IL 60606",
            latitude: 41.8819,
            longitude: -87.6278,
            status: status === "confirmed" || status === "in_progress" || status === "completed"
                ? "offers_accepted"
                : status === "pending_offer"
                    ? "created"
                    : "offers_received",
            visitTypeId: visitType?.id || null,
            visitType: visitType ? `${visitType.name} (${visitType.code})` : null,
            emr: "KanTime",
            visitsPerWeek: 2,
            numberOfWeeks: 4,
            requestType: "PUBLIC",
        },
    });

    if (status === "pending_offer") return null;

    let offer = existing?.offers?.[0];
    if (!offer) {
        offer = await prisma.offer.create({
            data: {
                requestId: request.id,
                therapistId: therapist.id,
                rate: 95,
                attemptedVisitRate: 45,
                sessionType: "in_person",
                proposedDate: DAYS(2),
                description: `${MOCK_TAG} Available for this case`,
                status: status === "open_offer" ? "pending" : "accepted",
                expiresAt: DAYS(5),
                visitTypeId: visitType?.id || null,
                visitsPerWeek: 2,
                numberOfWeeks: 4,
            },
        });
    }

    if (status === "open_offer") return null;

    const bookingStatus = status;
    let booking = offer.booking;
    if (!booking) {
        booking = await prisma.booking.create({
            data: {
                offerId: offer.id,
                customerId,
                patientId: patientId || null,
                therapistId: therapist.id,
                scheduledDate: DAYS(2),
                rate: 95,
                attemptedVisitRate: 45,
                sessionType: "in_person",
                status: bookingStatus,
                visitTypeId: visitType?.id || null,
                visitsPerWeek: 2,
                numberOfWeeks: 2,
            },
        });
    }

    const sessionCount = await prisma.session.count({ where: { bookingId: booking.id } });
    if (sessionCount === 0) {
        await prisma.session.createMany({
            data: [
                {
                    bookingId: booking.id,
                    sessionNumber: 1,
                    visitTitle: "Visit 1",
                    scheduledDate: DAYS(2),
                    status: sessionStatus,
                },
                {
                    bookingId: booking.id,
                    sessionNumber: 2,
                    visitTitle: "Visit 2",
                    scheduledDate: DAYS(5),
                    status: sessionStatus === "confirmed_by_customer" ? "scheduled" : "pending_schedule",
                },
                {
                    bookingId: booking.id,
                    sessionNumber: 3,
                    visitTitle: "Visit 3",
                    scheduledDate: null,
                    status: "pending_schedule",
                },
                {
                    bookingId: booking.id,
                    sessionNumber: 4,
                    visitTitle: "Visit 4",
                    scheduledDate: null,
                    status: "pending_schedule",
                },
            ],
        });
    }

    if (withPayment) {
        const payment = await prisma.payment.findUnique({ where: { bookingId: booking.id } });
        if (!payment) {
            const amount = 95 * 4;
            const platformFee = amount * 0.1;
            await prisma.payment.create({
                data: {
                    bookingId: booking.id,
                    customerId,
                    therapistId: therapist.id,
                    amount,
                    platformFee,
                    therapistPayout: amount - platformFee,
                    status: bookingStatus === "completed" ? "released" : "escrowed",
                    escrowedAt: DAYS(-1),
                    releasedAt: bookingStatus === "completed" ? new Date() : null,
                    stripePaymentIntentId: `pi_mock_${booking.id.slice(0, 8)}`,
                },
            });
        }
    }

    return booking;
}

async function enrichExistingAccounts() {
    // Complete the existing therapist so local login is usable
    const existingTherapistUser = await prisma.user.findFirst({
        where: { role: "therapist" },
        include: { therapistProfile: true },
    });
    if (existingTherapistUser?.therapistProfile) {
        await ensureTherapist(existingTherapistUser.id, {
            fullName: existingTherapistUser.therapistProfile.fullName || "Allen Rabino",
            phone: existingTherapistUser.therapistProfile.phone || "+13125550999",
            primaryLicenseType: existingTherapistUser.therapistProfile.primaryLicenseType || "Physical Therapist",
            specialization: existingTherapistUser.therapistProfile.specialization || "Home Health PT",
        });
        console.log(`Enriched existing therapist: ${existingTherapistUser.email}`);
    }

    const existingAgency = await prisma.customerProfile.findFirst({
        where: { customerType: "agency" },
        include: { user: true },
    });
    if (existingAgency) {
        await prisma.customerProfile.update({
            where: { id: existingAgency.id },
            data: {
                approvalStatus: "approved",
                onboardingComplete: true,
                agencyName: existingAgency.agencyName || "Gaabor Mock Agency",
            },
        });
        await ensureSubscription(existingAgency.id);
        console.log(`Enriched existing agency: ${existingAgency.user.email}`);
        return existingAgency;
    }
    return null;
}

async function createMockAccount(spec) {
    const uid = await ensureAuthUser({
        email: spec.email,
        password: MOCK_PASSWORD,
        role: spec.role,
        fullName: spec.fullName,
    });
    await ensureDbUser({ uid, email: spec.email, role: spec.role });
    return uid;
}

/** DB-only fallback when Firebase Admin cannot create loginable users. */
async function createDbOnlyAccount(spec) {
    const existing = await prisma.user.findUnique({ where: { email: spec.email } });
    const uid = existing?.id || `mock_${spec.role}_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    await ensureDbUser({ uid, email: spec.email, role: spec.role });
    return uid;
}

async function main() {
    console.log("Seeding local mock data...\n");

    // Visit types should already exist; ensure assistant codes are customer-visible
    await prisma.visitType.updateMany({
        where: { code: { in: ["PTFA", "OTFA"] } },
        data: { customerVisible: true },
    });

    const existingAgency = await enrichExistingAccounts();

    let agencyProfile = existingAgency;
    let individualProfile = null;
    let therapistPt = null;
    let therapistOt = null;
    let therapistPta = null;
    let loginableMocks = false;

    try {
        getIdentityPlatformAuth();
        const agencyUid = await createMockAccount(MOCK_USERS.agency);
        agencyProfile = await ensureAgencyCustomer(agencyUid, MOCK_USERS.agency);
        await ensureSubscription(agencyProfile.id);

        const individualUid = await createMockAccount(MOCK_USERS.individual);
        individualProfile = await ensureIndividualCustomer(individualUid, MOCK_USERS.individual);
        await ensureSubscription(individualProfile.id);

        const ptUid = await createMockAccount(MOCK_USERS.therapistPt);
        therapistPt = await ensureTherapist(ptUid, MOCK_USERS.therapistPt);

        const otUid = await createMockAccount(MOCK_USERS.therapistOt);
        therapistOt = await ensureTherapist(otUid, MOCK_USERS.therapistOt);

        const ptaUid = await createMockAccount(MOCK_USERS.therapistPta);
        therapistPta = await ensureTherapist(ptaUid, MOCK_USERS.therapistPta);
        loginableMocks = true;
    } catch (err) {
        console.warn("\nFirebase mock users unavailable — seeding against existing local accounts.");
        console.warn(`Reason: ${err.message}\n`);

        if (!agencyProfile) {
            const agencyUid = await createDbOnlyAccount(MOCK_USERS.agency);
            agencyProfile = await ensureAgencyCustomer(agencyUid, MOCK_USERS.agency);
            await ensureSubscription(agencyProfile.id);
        }

        const individualUser = await prisma.user.findFirst({
            where: { role: "customer", customerProfile: { customerType: "individual" } },
            include: { customerProfile: true },
        });
        if (individualUser?.customerProfile) {
            individualProfile = await ensureIndividualCustomer(individualUser.id, {
                ...MOCK_USERS.individual,
                fullName: individualUser.customerProfile.fullName || MOCK_USERS.individual.fullName,
            });
            await ensureSubscription(individualProfile.id);
        }

        // Extra therapists as DB-only (browseable in admin / relations; not loginable)
        const ptUid = await createDbOnlyAccount(MOCK_USERS.therapistPt);
        therapistPt = await ensureTherapist(ptUid, MOCK_USERS.therapistPt);
        const otUid = await createDbOnlyAccount(MOCK_USERS.therapistOt);
        therapistOt = await ensureTherapist(otUid, MOCK_USERS.therapistOt);
        const ptaUid = await createDbOnlyAccount(MOCK_USERS.therapistPta);
        therapistPta = await ensureTherapist(ptaUid, MOCK_USERS.therapistPta);
    }

    // Prefer the first real/loginable approved therapist for bookings used in UI testing
    const loginableTherapist = await prisma.therapistProfile.findFirst({
        where: {
            approvalStatus: "approved",
            user: { email: { not: { endsWith: "@rehabtask.local" } } },
        },
        orderBy: { createdAt: "asc" },
    });

    const bookingTherapist = loginableTherapist || therapistPt;
    const offerTherapist = therapistOt || bookingTherapist;
    const browseTherapist = therapistPta || bookingTherapist;

    if (!bookingTherapist) {
        throw new Error("No therapist available to attach mock bookings.");
    }

    const patients = await ensurePatients(agencyProfile.id);
    const [patient1, patient2] = patients;

    // Reset prior mock requests so therapist ownership stays correct on re-seed
    await prisma.therapyRequest.deleteMany({
        where: { description: { startsWith: MOCK_TAG } },
    });

    // Open request with no offers yet
    await createRequestOfferBooking({
        customerId: agencyProfile.id,
        patientId: patient1.id,
        therapist: bookingTherapist,
        serviceType: "Physical Therapy",
        visitTypeCode: "PTF",
        status: "pending_offer",
        sessionStatus: "scheduled",
        description: "Open PT request awaiting offers",
    });

    // Open offer waiting on customer (from OT mock / secondary therapist)
    await createRequestOfferBooking({
        customerId: agencyProfile.id,
        patientId: patient2.id,
        therapist: offerTherapist,
        serviceType: "Occupational Therapy",
        visitTypeCode: "OTF",
        status: "open_offer",
        sessionStatus: "scheduled",
        description: "OT request with pending offer",
    });

    // Confirmed booking with patient info (matches QA screenshots)
    await createRequestOfferBooking({
        customerId: agencyProfile.id,
        patientId: patient1.id,
        therapist: bookingTherapist,
        serviceType: "Physical Therapy",
        visitTypeCode: "PTF",
        status: "confirmed",
        sessionStatus: "scheduled",
        description: "Confirmed PT booking with patient",
    });

    // Booking awaiting customer confirmation after therapist completed
    await createRequestOfferBooking({
        customerId: agencyProfile.id,
        patientId: patient2.id,
        therapist: bookingTherapist,
        serviceType: "Physical Therapy",
        visitTypeCode: "PTFA",
        status: "in_progress",
        sessionStatus: "completed_by_therapist",
        description: "In progress — awaiting customer confirmation / extension",
    });

    if (individualProfile) {
        await createRequestOfferBooking({
            customerId: individualProfile.id,
            patientId: null,
            therapist: browseTherapist,
            serviceType: "Physical Therapy",
            visitTypeCode: "PTF",
            status: "confirmed",
            sessionStatus: "scheduled",
            description: "Individual customer confirmed booking",
        });
    }

    const summary = {
        users: await prisma.user.count(),
        therapists: await prisma.therapistProfile.count(),
        customers: await prisma.customerProfile.count(),
        patients: await prisma.patient.count(),
        requests: await prisma.therapyRequest.count(),
        offers: await prisma.offer.count(),
        bookings: await prisma.booking.count(),
        sessions: await prisma.session.count(),
    };

    console.log("\nMock seed complete.");
    console.log(summary);
    if (loginableMocks) {
        console.log("\nLoginable mock accounts (password):", MOCK_PASSWORD);
        console.log("- Agency:      ", MOCK_USERS.agency.email);
        console.log("- Individual:  ", MOCK_USERS.individual.email);
        console.log("- Therapist PT:", MOCK_USERS.therapistPt.email);
        console.log("- Therapist OT:", MOCK_USERS.therapistOt.email);
        console.log("- Therapist PTA:", MOCK_USERS.therapistPta.email);
    } else {
        console.log("\nUse your existing local logins for UI testing:");
        console.log("- Agency customer: judyf346@gmail.com");
        console.log("- Therapist:       rabinoallen83@gmail.com");
        console.log("Mock therapists/bookings were attached in the DB (Firebase create was unavailable).");
    }
}

main()
    .catch((err) => {
        console.error("Mock seed failed:", err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
