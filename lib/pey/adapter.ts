/**
 * Saldado — adaptador pey (CoDi), PRODUCCIÓN. Basado en el OpenAPI de docs.pey.mx.
 *
 * Credenciales POR LLAMADA (cada negocio cobra con SU propia llave → cero
 * concentración de fondos). Sin modo simulado: si falta la llave, lanza.
 *
 *   POST /codi/qr   → { amount, concept(≤40), numRef(1-7 díg), expiration(≥360), metadata }
 *                     ← { id, qrString, qrImage? }
 *   POST /codi/pn   → + phoneNumber (10 díg)   ← { transactionId, codiId }
 *   GET  /transaction/{id} → { status: PENDING|PAID, payableId, amount, datePaid }
 */
import {
  CreateChargeRequest,
  CreateChargeResult,
  TransactionInfo,
  PeyError,
} from "./types";
import { serverEnv } from "../env";

export const PEY_PROD_BASE = "https://api.pey.mx";
export const PEY_DEV_BASE = "https://api.dev.pey.mx";

export interface PeyAuth {
  apiKey?: string;
  base?: string;
}

/**
 * Resuelve credenciales y URL base de pey.
 * - Si se pasa `auth.base` o `PEY_API_BASE`, se respeta ese valor.
 * - Si no hay override, infiere por prefijo de la llave (`sk_test_` → api.dev.pey.mx,
 *   `sk_live_` → api.pey.mx) para evitar cruzar ambiente y llave por accidente.
 */
function resolveAuth(auth?: PeyAuth): { apiKey: string; base: string } {
  const apiKey = auth?.apiKey ?? serverEnv.peyApiKey;
  if (!apiKey) {
    throw new PeyError(
      "PEY_NO_CONFIGURADO",
      "Falta la llave de pey. El cobro CoDi corre solo contra la API real; no hay modo simulado.",
    );
  }
  const inferredBase = apiKey.startsWith("sk_test_") ? PEY_DEV_BASE : PEY_PROD_BASE;
  const rawBase = auth?.base ?? serverEnv.peyApiBase ?? inferredBase;
  const base = rawBase.replace(/\/+$/, "");
  return { apiKey, base };
}

async function peyFetch<T>(path: string, init: RequestInit, auth?: PeyAuth): Promise<T> {
  const { apiKey, base } = resolveAuth(auth);
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body: unknown = {};
  if (text) {
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
  }
  if (!res.ok) {
    console.error(`[pey] ${base}${path} → ${res.status}: ${text}`);
    throw new PeyError("PEY_HTTP_ERROR", `pey ${path} respondió ${res.status}`, res.status);
  }
  return body as T;
}

/** pey exige concepto ≤ 40 caracteres. */
function trimConcept(c: string): string {
  return c.slice(0, 40);
}
/** pey exige expiración ≥ 360 s. */
function safeExpiration(e?: number): number {
  return Math.max(360, e ?? 600);
}

/** Crea un cobro CoDi por QR. Devuelve el `id` del QR (correlación) + qrString. */
export async function createQrCharge(req: CreateChargeRequest, auth?: PeyAuth): Promise<CreateChargeResult> {
  const bankAccountId = req.bankAccountId ?? serverEnv.peyBankAccountId;
  const raw = await peyFetch<Record<string, unknown>>("/codi/qr", {
    method: "POST",
    body: JSON.stringify({
      amount: req.amount,
      concept: trimConcept(req.concept),
      numRef: req.numRef,
      expiration: safeExpiration(req.expiration),
      ...(bankAccountId ? { bankAccountId } : {}),
      ...(req.metadata ? { metadata: req.metadata } : {}),
    }),
  }, auth);

  const chargeId = String(raw.id ?? "");
  if (!chargeId) throw new PeyError("PEY_SIN_ID", "pey no devolvió id al crear el QR");
  return {
    chargeId,
    method: "qr",
    amount: req.amount,
    numRef: req.numRef,
    qrString: (raw.qrString ?? raw.qrImage) as string | undefined,
    raw,
  };
}

/** Crea un cobro CoDi por notificación push a la app bancaria del pagador. */
export async function createPushCharge(req: CreateChargeRequest, auth?: PeyAuth): Promise<CreateChargeResult> {
  if (!req.payerPhone) throw new PeyError("PEY_SIN_TELEFONO", "push requiere teléfono de 10 dígitos");
  const bankAccountId = req.bankAccountId ?? serverEnv.peyBankAccountId;
  const raw = await peyFetch<Record<string, unknown>>("/codi/pn", {
    method: "POST",
    body: JSON.stringify({
      amount: req.amount,
      phoneNumber: req.payerPhone,
      concept: trimConcept(req.concept),
      numRef: req.numRef,
      expiration: safeExpiration(req.expiration),
      ...(bankAccountId ? { bankAccountId } : {}),
      ...(req.metadata ? { metadata: req.metadata } : {}),
    }),
  }, auth);

  const chargeId = String(raw.transactionId ?? "");
  if (!chargeId) throw new PeyError("PEY_SIN_ID", "pey no devolvió transactionId al crear el push");
  return {
    chargeId,
    method: "pn",
    amount: req.amount,
    numRef: req.numRef,
    codiId: raw.codiId as string | undefined,
    raw,
  };
}

/**
 * Confirma una transacción. Buena práctica: no confiar ciegamente en el
 * webhook; confirmar aquí antes de dar el pago por bueno. Devuelve también
 * `payableId` para correlacionar con el cobro creado (QR `id` / PN transactionId).
 */
export async function getTransaction(id: string, auth?: PeyAuth): Promise<TransactionInfo> {
  const raw = await peyFetch<Record<string, unknown>>(`/transaction/${encodeURIComponent(id)}`, { method: "GET" }, auth);
  const status = String(raw.status ?? "").toUpperCase();
  return {
    status: status === "PAID" ? "PAID" : status === "PENDING" ? "PENDING" : "UNKNOWN",
    payableId: raw.payableId as string | undefined,
    payableType: raw.payableType as string | undefined,
    amount: typeof raw.amount === "number" ? raw.amount : undefined,
    datePaid: typeof raw.datePaid === "number" ? raw.datePaid : undefined,
  };
}

/** Referencia numérica de 7 dígitos (cumple numRef 1-7 díg de pey). */
export function generateNumRef(): string {
  return String(Math.floor(1_000_000 + Math.random() * 9_000_000));
}
