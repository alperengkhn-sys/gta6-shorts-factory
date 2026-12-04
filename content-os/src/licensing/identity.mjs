import { createHash } from "node:crypto";

export function buildInstallationFingerprint(persistentId, hostMachineId) {
  const install = String(persistentId || "").trim();
  const machine = String(hostMachineId || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(install)) throw new Error("Persistent installation ID is invalid.");
  if (!/^[0-9a-f-]{16,128}$/i.test(machine)) throw new Error("Host machine ID is invalid.");
  return createHash("sha256")
    .update("VI-RUSH-CONTENT-OS-HOST-V1:" + install + ":" + machine)
    .digest("hex");
}
