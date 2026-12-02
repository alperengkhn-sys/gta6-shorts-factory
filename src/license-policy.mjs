export const LICENSE_PRODUCT_CODE = "VI-RUSH-FACTORY";

export function licenseState(license, now = Date.now()) {
  if (!license || String(license.status || "").toLowerCase() !== "active") {
    return "revoked";
  }
  const rawExpiry = license.expires_at == null ? "" : String(license.expires_at).trim();
  const normalizedExpiry = /^\\d{4}-\\d{2}-\\d{2}$/.test(rawExpiry)
    ? rawExpiry + "T23:59:59Z"
    : rawExpiry.replace(" ", "T") + (rawExpiry && !/[zZ]|[+-]\\d{2}:?\\d{2}$/.test(rawExpiry) ? "Z" : "");
  const expiry = rawExpiry ? Date.parse(normalizedExpiry) : null;
  if (expiry !== null && (!Number.isFinite(expiry) || expiry <= now)) return "expired";
  return "active";
}

export function canAllocateActivation(activeCount, maxActivations) {
  const active = Math.max(0, Number(activeCount) || 0);
  const maximum = Math.max(1, Number(maxActivations) || 1);
  return active < maximum;
}
