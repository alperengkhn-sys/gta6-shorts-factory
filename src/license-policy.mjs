export const LICENSE_PRODUCT_CODE = "VI-RUSH-FACTORY";

export function licenseState(license, now = Date.now()) {
  if (!license || String(license.status || "").toLowerCase() !== "active") {
    return "revoked";
  }
  const expiry = license.expires_at == null || license.expires_at === ""
    ? null
    : Date.parse(String(license.expires_at).replace(" ", "T") + (String(license.expires_at).includes("T") ? "" : "Z"));
  if (expiry !== null && (!Number.isFinite(expiry) || expiry <= now)) return "expired";
  return "active";
}

export function canAllocateActivation(activeCount, maxActivations) {
  const active = Math.max(0, Number(activeCount) || 0);
  const maximum = Math.max(1, Number(maxActivations) || 1);
  return active < maximum;
}
