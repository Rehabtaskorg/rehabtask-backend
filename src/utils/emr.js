const OTHER = "Other";

export const toEmrSystems = (emr, emrOther) => {
    const resolved = emr === OTHER ? emrOther : emr;
    const value = resolved?.trim();
    return value ? [value] : [];
};
