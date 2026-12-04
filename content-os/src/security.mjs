import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import net from "node:net";

function encryptionKey() {
  const raw = String(process.env.ENCRYPTION_KEY || "").trim();
  if (!raw) throw new Error("ENCRYPTION_KEY is required before storing API credentials.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY must be base64 for exactly 32 random bytes.");
  return key;
}

export function encryptSecret(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(payload) {
  const [version, ivRaw, tagRaw, dataRaw] = String(payload || "").split(".");
  if (version !== "v1" || !ivRaw || !tagRaw || !dataRaw) throw new Error("Encrypted credential format is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivRaw, "base64url"));
  decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataRaw, "base64url")), decipher.final()]).toString("utf8");
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

function isPrivateIPv4(ip) {
  const n = ip.split(".").map(Number);
  if (n.length !== 4 || n.some(x => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  const [a, b] = n;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

function isBlockedIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) {
    const value = ip.toLowerCase();
    return value === "::" || value === "::1" || value.startsWith("fe8") || value.startsWith("fe9") ||
      value.startsWith("fea") || value.startsWith("feb") || value.startsWith("fc") ||
      value.startsWith("fd") || value.startsWith("::ffff:127.") || value.startsWith("::ffff:10.");
  }
  return true;
}

export async function assertPublicHttpsUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("Source API URL is invalid."); }
  if (url.protocol !== "https:") throw new Error("External API sources must use HTTPS.");
  if (url.username || url.password) throw new Error("Do not embed credentials in a URL.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host === "metadata.google.internal" || host === "169.254.169.254") {
    throw new Error("Private and metadata hosts are blocked.");
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new Error("Private and reserved IP addresses are blocked.");
    return url;
  }
  const records = await lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some(record => isBlockedIp(record.address))) {
    throw new Error("The API host resolves to a private or reserved address.");
  }
  return url;
}

export function safeJson(value, maxChars = 12000) {
  const text = JSON.stringify(value);
  if (text.length > maxChars) throw new Error("Request payload is too large.");
  return JSON.parse(text);
}
