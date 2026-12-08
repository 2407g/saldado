/**
 * Guard anti-SSRF para URLs externas ingresadas por usuarios o integraciones.
 * Regla AURBIT 25: bloquea esquemas no HTTPS en producción, localhost, loopback, IPs privadas y metadata cloud.
 */
import net from "node:net";

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === "::" || norm === "::1") return true;
  if (norm.startsWith("fc") || norm.startsWith("fd") || norm.startsWith("fe80:")) return true;
  if (norm.startsWith("::ffff:")) {
    return isPrivateOrReservedIpv4(norm.slice(7));
  }
  return false;
}

/**
 * Valida que una URL sea segura para llamadas salientes desde el servidor.
 * Opcionalmente exige lista blanca de hostnames (`allowedHosts`).
 */
export function assertSafeExternalUrl(
  rawUrl: string,
  opts?: { allowHttpInDev?: boolean; allowedHosts?: string[] }
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL externa inválida");
  }

  const isDev = process.env.NODE_ENV !== "production";
  const allowHttp = Boolean(opts?.allowHttpInDev && isDev);
  if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
    throw new Error("Solo se permiten URLs HTTPS seguras");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL con credenciales embebidas no permitida");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Host interno o reservado no permitido");
  }

  const ipType = net.isIP(host);
  if (ipType === 4 && isPrivateOrReservedIpv4(host)) {
    throw new Error("IP privada/reservada bloqueada por anti-SSRF");
  }
  if (ipType === 6 && isPrivateOrReservedIpv6(host)) {
    throw new Error("IPv6 privada/reservada bloqueada por anti-SSRF");
  }

  if (opts?.allowedHosts && opts.allowedHosts.length > 0) {
    const matched = opts.allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    if (!matched) {
      throw new Error(`Host externo no autorizado: ${host}`);
    }
  }

  return parsed;
}
