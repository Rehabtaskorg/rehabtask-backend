import { z } from "zod";

export const createCheckoutSchema = z.object({
    planType: z.enum(["starter", "pro", "enterprise"], {
        required_error: "Plan type is required",
        invalid_type_error: "Plan type must be 'starter', 'pro', or 'enterprise'",
    }),
});