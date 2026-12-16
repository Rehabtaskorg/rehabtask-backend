import "dotenv/config";
import { prisma } from "../src/config/prisma.js";
import { seedServiceFeeRates } from "../src/services/serviceFee.service.js";

async function run() {
    const email = process.env.ADMIN_EMAIL;
    if (!email) {
        console.error("ADMIN_EMAIL must be set in .env");
        process.exit(1);
    }

    const admin = await prisma.user.findFirst({ where: { email, role: "admin" }, select: { id: true } });
    if (!admin) {
        console.error(`No admin user found for ${email}. Run prisma/seedAdmin.js first.`);
        process.exit(1);
    }

    const result = await seedServiceFeeRates(admin.id);
    console.log(`Service fee seed complete — created ${result.created} tier rate(s).`);
}

run()
    .catch((err) => {
        console.error("Service fee seed failed:", err);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
