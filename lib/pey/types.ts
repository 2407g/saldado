/**
 * Saldado — tipos del adaptador pey (CoDi). Basado en el OpenAPI de docs.pey.mx.
 *
 * Correlación (clave): al crear un QR, pey devuelve `id` (IDC del QR) y
 * `qrString`. El `transactionId` NO existe hasta que alguien paga — llega en el
 * webhook. Para empatar el pago con el cobro, en el webhook consultamos
 * GET /transaction/{transactionId}, cuyo `payableId` == el `id` del QR creado.
 */

export type CodiMethod = "qr" | "pn"; // pn = push notification

/** Petición para crear un Mensaje de Cobro CoDi. */
export interface CreateChargeRequest {
  /** Monto en MXN (pesos, admite decimales). */
  amount: number;
  /** Concepto visible al pagador (pey: máx 40 caracteres). */
  concept: string;
  /** Referencia numérica de 1-7 dígitos (pey). La generamos y guardamos. */
  numRef: string;
  /** Vigencia en segundos (pey: mínimo 360). */
  expiration?: number;
  /** Solo push: teléfono de 10 dígitos del pagador. */
  payerPhone?: string;
  /** Opcional: ULID de la cuenta bancaria CoDi en pey (POST /bank-account). */
  bankAccountId?: string;
  /** Metadatos propios para correlación (cuenta/negocio). */
  metadata?: Record<string, string>;
}

/** Respuesta normalizada al crear un cobro. */
export interface CreateChargeResult {
  /** Id correlacionable con el pago. QR: `id` del QR; PN: `transactionId`. */
  chargeId: string;
  method: CodiMethod;
  amount: number;
  numRef: string;
  /** Payload del QR a renderizar (solo QR). */
  qrString?: string;
  /** Identificador Banxico de 20 dígitos (solo PN). */
  codiId?: string;
  raw: unknown;
}

/** Resultado de consultar una transacción (GET /transaction/{id}). */
export interface TransactionInfo {
  status: "PAID" | "PENDING" | "UNKNOWN";
  /** Id del cobro que originó la transacción (== chargeId del QR/PN). */
  payableId?: string;
  payableType?: string;
  amount?: number;
  datePaid?: number;
}

/** Payload del webhook de pago recibido (codi.qr/pn.payment_received). */
export interface PeyWebhookPayload {
  type?: string;
  amount: number;
  concept?: string;
  datePaid?: number;
  /** ULID de la transacción pagada. */
  transactionId: string;
  /** IDC del QR pagado (presente en codi.qr.payment_received según docs.pey.mx). */
  codiQrId?: string;
  /** Algunos eventos incluyen estos; se usan como respaldo de correlación. */
  payableId?: string;
  numRef?: string;
  /** Metadatos devueltos por pey (incluye externalMetadata que enviamos al crear el cobro). */
  metadata?: {
    externalMetadata?: Record<string, string>;
    [key: string]: unknown;
  };
}

/** Error tipado del riel pey. */
export class PeyError extends Error {
  public readonly code: string;
  public readonly status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "PeyError";
    this.code = code;
    this.status = status;
  }
}
