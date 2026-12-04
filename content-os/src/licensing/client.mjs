import { PRODUCT } from "../plans.mjs";

export class LicenseClient {
  constructor({ baseUrl, productCode = PRODUCT.code, fetchImpl = fetch, intervalMs = 5 * 60 * 1000 }) {
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.productCode = productCode;
    this.fetchImpl = fetchImpl;
    this.intervalMs = intervalMs;
    this.cached = null;
    this.checkedAt = 0;
  }

  async verify(licenseKey, installationId, force = false) {
    if (!this.baseUrl) throw new Error("LICENSE_SERVER_URL is not configured.");
    if (!licenseKey || !installationId) throw new Error("A license key and persistent installation ID are required.");
    if (!force && this.cached && Date.now() - this.checkedAt < this.intervalMs) return this.cached;
    const response = await this.fetchImpl(this.baseUrl + "/api/licenses/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        license_key: licenseKey,
        installation_id: installationId,
        product_code: this.productCode,
        product_version: PRODUCT.version
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) {
      this.cached = { ok: false, reason: data.reason || "license_server_rejected" };
      this.checkedAt = Date.now();
      return this.cached;
    }
    this.cached = { ok: true, plan: String(data.plan || "").toLowerCase(), customer: data.customer_label || "", expiresAt: data.expires_at || null };
    this.checkedAt = Date.now();
    return this.cached;
  }
}
