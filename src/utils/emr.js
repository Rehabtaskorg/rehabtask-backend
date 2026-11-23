const OTHER = "Other";

export const normalizeEmrSystems = (values) => {
    if (!Array.isArray(values)) return [];
    const seen = new Set();
    const result = [];
    for (const raw of values) {
        const value = typeof raw === "string" ? raw.trim() : "";
        if (!value) continue;
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(value);
    }
    return result;
};

export const emrWritePayload = (values) => {
    const emrSystems = normalizeEmrSystems(values);
    const [first] = emrSystems;
    return {
        emrSystems,
        emr: first ? OTHER : null,
        emrOther: first ?? null,
    };
};
