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
  const [a,b,c] = n;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
    (a === 203 && b === 0 && c === 113);
}

function parseIpv6Groups(ip) {
  let value = String(ip || "").toLowerCase().split("%")[0];
  if (value.includes(".")) {
    const index = value.lastIndexOf(":");
    const ipv4 = value.slice(index + 1);
    if (net.isIP(ipv4) !== 4) return null;
    const octets = ipv4.split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = value.slice(0,index + 1) + high + ":" + low;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const zeros = halves.length === 2 ? 8 - left.length - right.length : 0;
  if ((halves.length === 1 && left.length !== 8) || zeros < 0) return null;
  const parts = halves.length === 2 ? [...left,...Array(zeros).fill("0"),...right] : left;
  if (parts.length !== 8 || parts.some(part => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return parts.map(part => parseInt(part,16));
}

function isBlockedIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) {
    const groups = parseIpv6Groups(ip);
    if (!groups) return true;
    const mapped = groups.slice(0,5).every(part => part === 0) && groups[5] === 0xffff;
    if (mapped) {
      const a = groups[6] >> 8, b = groups[6] & 255, c = groups[7] >> 8, d = groups[7] & 255;
      return isPrivateIPv4([a,b,c,d].join("."));
    }
    // Only global-unicast 2000::/3 destinations are permitted. This excludes
    // unspecified, loopback, unique-local, link-local, multicast and reserved ranges.
    if ((groups[0] & 0xe000) !== 0x2000) return true;
    if (groups[0] === 0x2001 && (groups[1] === 0x0db8 || (groups[1] & 0xfff0) === 0x0010 || (groups[1] & 0xfff0) === 0x0020)) return true;
    if (groups[0] === 0x2002) return true; // 6to4 can embed non-public IPv4 endpoints.
    return false;
  }
  return true;
}

export async function assertPublicHttpsUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("Source API URL is invalid."); }
  if (url.protocol !== "https:") throw new Error("External API sources must use HTTPS.");
  if (url.username || url.password) throw new Error("Do not embed credentials in a URL.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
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
