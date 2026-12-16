ALTER TYPE "SubscriptionPlan" ADD VALUE IF NOT EXISTS 'starter' BEFORE 'pro';

CREATE TABLE "service_fee_configs" (
    "id" UUID NOT NULL,
    "tier" "SubscriptionPlan" NOT NULL,
    "rate" DECIMAL(5,4) NOT NULL,
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_admin_id" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_fee_configs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "service_fee_configs_tier_effective_from_idx" ON "service_fee_configs"("tier", "effective_from");
CREATE INDEX "service_fee_configs_created_by_admin_id_effective_from_idx" ON "service_fee_configs"("created_by_admin_id", "effective_from");

ALTER TABLE "service_fee_configs"
    ADD CONSTRAINT "service_fee_configs_created_by_admin_id_fkey"
    FOREIGN KEY ("created_by_admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
    ADD COLUMN "therapist_gross" DECIMAL(10,2),
    ADD COLUMN "service_fee" DECIMAL(10,2),
    ADD COLUMN "service_fee_rate" DECIMAL(5,4),
    ADD COLUMN "commission_rate" DECIMAL(5,4),
    ADD COLUMN "subscription_tier" "SubscriptionPlan",
    ADD COLUMN "stripe_charge_id" VARCHAR(255);
