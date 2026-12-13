/**
 * Tokens HMAC de consentimiento telefónico (LFPDPPP / anti-acoso, Regla AURBIT 13, 18, 19)
 * y cookies de sesión firmadas para cuotas de OCR.
 * Usa exclusivamente `OAUTH_STATE_SECRET` (segregado de AES `SALDADO_ENCRYPTION_KEY`).
 */
import "server-only";
import crypto from "node:crypto";

export interface ConsentTokenPayload {
  phoneE164: string;
  cuentaId?: string;
  exp: number;
  nonce: string;
}

function getHmacKey(purpose: "consent" | "ocr-session"): Buffer {
  const secret = process.env.OAUTH_STATE_SECRET?.trim();
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  if (!secret) {
    if (isProd) {
      throw new Error("[consent-token] falta OAUTH_STATE_SECRET en producción");
    }
    return crypto.createHmac("sha256", "saldado-dev-ephemeral-secret").update(purpose).digest();
  }
  return crypto.createHmac("sha256", secret).update(`saldado:${purpose}:v1`).digest();
}

function timingSafeB64Match(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** Emite un token firmado con TTL corto (default 30 min) ligado al celular autorizado. */
export function issueConsentToken(input: {
  phoneE164: string;
  cuentaId?: string;
  ttlSeconds?: number;
}): string {
  const payload: ConsentTokenPayload = {
    phoneE164: input.phoneE164.trim(),
    ...(input.cuentaId ? { cuentaId: input.cuentaId } : {}),
    exp: Math.floor(Date.now() / 1000) + (input.ttlSeconds ?? 1800),
    nonce: crypto.randomBytes(12).toString("hex"),
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getHmacKey("consent")).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** Verifica firma HMAC, vigencia `exp` y coincidencia exacta del teléfono autorizado. */
export function verifyConsentToken(
  token: string | undefined | null,
  expected: { phoneE164: string; cuentaId?: string }
): boolean {
  if (!token || typeof token !== "string") return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return false;

  const expectedSig = crypto.createHmac("sha256", getHmacKey("consent")).update(body).digest("base64url");
  if (!timingSafeB64Match(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<ConsentTokenPayload>;
    if (!parsed.phoneE164 || typeof parsed.exp !== "number" || !parsed.nonce) return false;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return false;
    if (parsed.phoneE164 !== expected.phoneE164.trim()) return false;
    if (expected.cuentaId && parsed.cuentaId && parsed.cuentaId !== expected.cuentaId) return false;
    return true;
  } catch (err) {
    console.error("[consent-token] payload inválido:", err instanceof Error ? err.message : "error");
    return false;
  }
}

/** Genera un ID de sesión firmado `sid.sig` para cookie httpOnly de cuota OCR/Demo. */
export function signSessionCookieValue(rawSessionId?: string): string {
  const sid = rawSessionId && /^[a-zA-Z0-9_-]{8,48}$/.test(rawSessionId)
    ? rawSessionId
    : crypto.randomBytes(16).toString("hex");
  const sig = crypto.createHmac("sha256", getHmacKey("ocr-session")).update(sid).digest("base64url");
  return `${sid}.${sig}`;
}

/** Valida cookie firmada `sid.sig` y devuelve el `sid` limpio o null si fue alterada. */
export function verifySessionCookieValue(cookieVal?: string | null): string | null {
  if (!cookieVal || typeof cookieVal !== "string") return null;
  const dot = cookieVal.indexOf(".");
  if (dot <= 0) return null;
  const sid = cookieVal.slice(0, dot);
  const sig = cookieVal.slice(dot + 1);
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(sid)) return null;
  const expected = crypto.createHmac("sha256", getHmacKey("ocr-session")).update(sid).digest("base64url");
  return timingSafeB64Match(sig, expected) ? sid : null;
}

/**
 * Token firmado de corta duración (60 min) para descargar el PDF/XML de un
 * cobro pagado (`/api/cuentas/[id]/recibo/archivo`). Ligado a cuenta+cobro:
 * adivinar el UUID de cuenta/cobro ya no basta para abrir el comprobante.
 * No es de un solo uso estricto (no hay estado en BD); la expiración corta
 * y el ligue cuenta+cobro son la protección.
 */
export function issueArchivoToken(cuentaId: string, cobroId: string, ttlSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ cuentaId, cobroId, exp }), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getHmacKey("consent")).update(`archivo:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

/**
 * Token firmado de alta de MANDATO recurrente (Pix). Lo emite el negocio
 * (ruta admin `preparar`) y lo confirma el cliente desde `/autorizar/[token]`.
 * Que el negocio lo firme es lo que respeta la Regla 19 (anti-acoso): nadie
 * puede dar de alta un cobro recurrente a un teléfono arbitrario; el negocio
 * autorizó contactar a ese número. TTL largo (default 7 días) para el enlace.
 */
export interface MandatoTokenPayload {
  nid: string; // negocioId
  neg: string; // nombre del negocio
  tel: string; // teléfono E.164 (o "")
  nom: string; // nombre del cliente
  con: string; // concepto
  mc: number; // monto en centavos
  dia: number; // día de cobro 1-28
  canal: "whatsapp" | "voz";
  exp: number;
}

export function issueMandatoToken(input: Omit<MandatoTokenPayload, "exp">, ttlSeconds = 7 * 24 * 3600): string {
  const payload: MandatoTokenPayload = { ...input, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getHmacKey("consent")).update(`mandato:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyMandatoToken(token: string | null | undefined): MandatoTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", getHmacKey("consent")).update(`mandato:${body}`).digest("base64url");
  if (!timingSafeB64Match(sig, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<MandatoTokenPayload>;
    if (!p.nid || typeof p.mc !== "number" || typeof p.exp !== "number" || typeof p.dia !== "number") return null;
    if (p.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      nid: String(p.nid),
      neg: String(p.neg ?? ""),
      tel: String(p.tel ?? ""),
      nom: String(p.nom ?? ""),
      con: String(p.con ?? "Mensualidad"),
      mc: Math.round(p.mc),
      dia: Math.min(28, Math.max(1, Math.round(p.dia))),
      canal: p.canal === "voz" ? "voz" : "whatsapp",
      exp: p.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Código de confirmación (OTP) de 6 dígitos antes de ACTIVAR un mandato de
 * cobro recurrente (análogo al "código de confirmación antes de cobrar" que
 * usa Varísimo). Prueba que quien confirma es el dueño real del teléfono, no
 * solo quien dio clic al link. Diseño sin estado en BD (igual que el resto de
 * tokens de este archivo): el token firmado lleva el HASH del código (nunca el
 * código en claro); el cliente solo recibe el token + el WhatsApp con el código.
 * El límite de intentos se protege con rate-limit distribuido (Upstash), no
 * con un contador en el token.
 */
export interface OtpTokenPayload {
  tel: string; // E.164 al que se envió el código
  mandatoToken: string; // token del mandato que se activará si el código es correcto
  codigoHash: string; // HMAC-SHA256(código) en base64url — nunca el código en claro
  exp: number;
}

function hashOtpCodigo(codigo: string): string {
  return crypto.createHmac("sha256", getHmacKey("consent")).update(`otp-codigo:${codigo}`).digest("base64url");
}

/** Emite un token OTP (TTL corto, 5 min) con el hash del código recién generado. */
export function issueOtpToken(input: { tel: string; mandatoToken: string; codigo: string }, ttlSeconds = 300): string {
  const payload: OtpTokenPayload = {
    tel: input.tel,
    mandatoToken: input.mandatoToken,
    codigoHash: hashOtpCodigo(input.codigo),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getHmacKey("consent")).update(`otp:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

/** Verifica firma, vigencia y que el código escrito coincida con el hash del token. */
export function verifyOtpToken(
  token: string | null | undefined,
  codigoIngresado: string,
): { ok: true; payload: OtpTokenPayload } | { ok: false; reason: "token_invalido" | "expirado" | "codigo_incorrecto" } {
  if (!token || typeof token !== "string") return { ok: false, reason: "token_invalido" };
  const dot = token.indexOf(".");
  if (dot <= 0) return { ok: false, reason: "token_invalido" };
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", getHmacKey("consent")).update(`otp:${body}`).digest("base64url");
  if (!timingSafeB64Match(sig, expected)) return { ok: false, reason: "token_invalido" };

  let payload: OtpTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OtpTokenPayload;
  } catch {
    return { ok: false, reason: "token_invalido" };
  }
  if (!payload.tel || !payload.mandatoToken || typeof payload.exp !== "number") {
    return { ok: false, reason: "token_invalido" };
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) return { ok: false, reason: "expirado" };

  const hashIngresado = hashOtpCodigo(codigoIngresado.trim());
  if (!timingSafeB64Match(hashIngresado, payload.codigoHash)) return { ok: false, reason: "codigo_incorrecto" };
  return { ok: true, payload };
}

export function verifyArchivoToken(token: string | null | undefined, cuentaId: string, cobroId: string): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", getHmacKey("consent")).update(`archivo:${body}`).digest("base64url");
  if (!timingSafeB64Match(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      cuentaId?: string;
      cobroId?: string;
      exp?: number;
    };
    if (parsed.cuentaId !== cuentaId || parsed.cobroId !== cobroId) return false;
    if (typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}
