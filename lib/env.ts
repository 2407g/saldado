/**
 * Variables de entorno de servidor y utilidades de autenticación administrativa.
 * Regla AURBIT 8, 9, 12, 13: marcado con `server-only`, validación Zod de formato y comparación en tiempo constante.
 */
import "server-only";
import crypto from "node:crypto";
import { z } from "zod";

export { publicEnv } from "./public-env";

const nonEmptyOpt = z.string().trim().min(1).optional();

function cleanEnv(name: string): string | undefined {
  if (typeof window !== "undefined") {
    throw new Error(`[env] "${name}" es un secreto de servidor y no puede leerse en el cliente.`);
  }
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  const parsed = nonEmptyOpt.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function reqEnv(name: string): string {
  const v = cleanEnv(name);
  if (!v) throw new Error(`[env] falta la variable requerida ${name}`);
  return v;
}

/** Indica si el proceso corre en entorno de producción (Vercel prod o NODE_ENV=production). */
export function isProductionEnv(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
}

/** Comparación criptográfica en tiempo constante para secretos/tokens. */
export function timingSafeSecretMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** Verifica si la petición trae la cabecera administrativa `x-saldado-admin` o `Authorization: Bearer` válida. */
export function isAdminRequest(req: Request): boolean {
  const expected = serverEnv.demoAdminKey;
  if (!expected) return false;
  const headerKey = req.headers.get("x-saldado-admin")?.trim();
  if (headerKey && timingSafeSecretMatch(headerKey, expected)) return true;
  const auth = req.headers.get("authorization")?.trim() ?? "";
  if (auth.startsWith("Bearer ") && timingSafeSecretMatch(auth.slice(7).trim(), expected)) {
    return true;
  }
  return false;
}

export const serverEnv = {
  get encryptionKey() {
    return reqEnv("SALDADO_ENCRYPTION_KEY");
  },
  get peyApiKey() {
    return reqEnv("PEY_API_KEY");
  },
  get peyApiBase() {
    return cleanEnv("PEY_API_BASE");
  },
  get peyBankAccountId() {
    return cleanEnv("PEY_BANK_ACCOUNT_ID");
  },
  get peyWebhookSecret() {
    return cleanEnv("PEY_WEBHOOK_SECRET");
  },
  get facturapiKey() {
    return reqEnv("FACTURAPI_KEY");
  },
  get supabaseServiceRole() {
    return reqEnv("SUPABASE_SERVICE_ROLE_KEY");
  },
  get anthropicKey() {
    return cleanEnv("ANTHROPIC_API_KEY");
  },
  /** Código que activa el aviso Push CoDi desde Saldado AI en la demo (lo pone German en la entrega). */
  get codigoJurado() {
    return cleanEnv("SALDADO_CODIGO_JURADO");
  },
  get anthropicModel() {
    return cleanEnv("ANTHROPIC_MODEL") ?? "claude-sonnet-4-20250514";
  },
  /**
   * Segunda pasada OCR con Gemini. Vercel: GEMINI_API_KEY (alias GOOGLE_API_KEY).
   * Opcional: sin clave, Gemini simplemente no corre y el OCR sigue solo con Claude.
   */
  get geminiKey() {
    return cleanEnv("GEMINI_API_KEY") ?? cleanEnv("GOOGLE_API_KEY");
  },
  get vapiApiKey() {
    return cleanEnv("VAPI_API_KEY");
  },
  get vapiPhoneNumberId() {
    return cleanEnv("VAPI_PHONE_NUMBER_ID");
  },
  get vapiAssistantId() {
    return cleanEnv("VAPI_ASSISTANT_ID");
  },
  get vapiWebhookSecret() {
    return cleanEnv("VAPI_WEBHOOK_SECRET");
  },
  get vapiVoiceProvider() {
    return cleanEnv("VAPI_VOICE_PROVIDER");
  },
  get vapiVoiceId() {
    return cleanEnv("VAPI_VOICE_ID");
  },
  get twilioAccountSid() {
    return cleanEnv("TWILIO_ACCOUNT_SID");
  },
  get twilioAuthToken() {
    return cleanEnv("TWILIO_AUTH_TOKEN");
  },
  get twilioPhoneNumber() {
    return cleanEnv("TWILIO_PHONE_NUMBER") ?? cleanEnv("TWILIO_FROM_NUMBER");
  },
  get twilioWhatsappNumber() {
    return cleanEnv("TWILIO_WHATSAPP_NUMBER");
  },
  // Plantillas WhatsApp aprobadas (Content Template SID "HX..."). Obligatorias
  // para mensajes que inicia el negocio fuera de la ventana de 24 h.
  get twilioTemplateAutorizacionCodi() {
    return cleanEnv("TWILIO_TEMPLATE_AUTORIZACION_CODI");
  },
  get twilioTemplateRecordatorioPago() {
    return cleanEnv("TWILIO_TEMPLATE_RECORDATORIO_PAGO");
  },
  get salesforceClientId() {
    return cleanEnv("SALESFORCE_CLIENT_ID");
  },
  get salesforceClientSecret() {
    return cleanEnv("SALESFORCE_CLIENT_SECRET");
  },
  get hubspotClientId() {
    return cleanEnv("HUBSPOT_CLIENT_ID");
  },
  get hubspotClientSecret() {
    return cleanEnv("HUBSPOT_CLIENT_SECRET");
  },
  get saldadoMcpApiKey() {
    return cleanEnv("SALDADO_MCP_API_KEY");
  },
  get cronSecret() {
    return cleanEnv("CRON_SECRET");
  },
  get oauthStateSecret() {
    return cleanEnv("OAUTH_STATE_SECRET");
  },
  get demoAdminKey() {
    return cleanEnv("DEMO_ADMIN_KEY");
  },
  get upstashRedisRestUrl() {
    return cleanEnv("UPSTASH_REDIS_REST_URL");
  },
  get upstashRedisRestToken() {
    return cleanEnv("UPSTASH_REDIS_REST_TOKEN");
  },
};
