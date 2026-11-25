import { z } from "zod";

const MAX_PER_CATEGORY = 20;
const MAX_ATTR_LENGTH = 100;

/** Accept curated options or free-text "Other" values entered during onboarding. */
const attributeList = (requiredMessage) => {
    const schema = z
        .array(
            z
                .string()
                .trim()
                .min(1, "Value cannot be empty")
                .max(MAX_ATTR_LENGTH, `Must be ${MAX_ATTR_LENGTH} characters or fewer`)
        )
        .max(MAX_PER_CATEGORY, `Select ${MAX_PER_CATEGORY} or fewer`);

    return requiredMessage ? schema.min(1, requiredMessage) : schema.optional().default([]);
};

export const THERAPIST_ATTRIBUTE_FIELDS = {
    specialties: attributeList("At least one specialty is required"),
    languages: attributeList(),
    certifications: attributeList(),
    pastSettings: attributeList(),
    populationExperience: attributeList(),
};

export const updateAttributesSchema = z.object(THERAPIST_ATTRIBUTE_FIELDS);
