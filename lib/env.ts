/**
 * Acceso tipado y validado a variables de entorno (solo server).
 *
 * Regla de seguridad: los secretos NUNCA se exponen al cliente. Solo las
 * variables NEXT_PUBLIC_* pueden viajar al browser. Las funciones que leen
 * secretos (serverEnv) lanzan si se invocan en el cliente.
 */

function assertServer(name: string): void {
  if (typeof window !== "undefined") {
    throw new Error(`[env] "${name}" es un secreto de servidor y no puede leerse en el cliente.`);
  }
}

function required(name: string): string {
  assertServer(name);
  const v = process.env[name];
  if (!v) throw new Error(`[env] falta la variable requerida ${name}`);
  return v;
}

function optional(name: string): string | undefined {
  assertServer(name);
  return process.env[name] || undefined;
}

/** Variables públicas (seguras para el browser). */
export const publicEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

/** Secretos de servidor. Lectura perezosa: no rompe el build si faltan. */
export const serverEnv = {
  get supabaseServiceRole() { return required("SUPABASE_SERVICE_ROLE_KEY"); },
  get peyApiKey() { return optional("PEY_API_KEY"); },
  get peyApiBase() { return optional("PEY_API_BASE"); },
  get peyBankAccountId() { return optional("PEY_BANK_ACCOUNT_ID"); },
  get peyWebhookSecret() { return optional("PEY_WEBHOOK_SECRET"); },
  get facturapiKey() { return optional("FACTURAPI_KEY"); },
  get encryptionKey() { return optional("SALDADO_ENCRYPTION_KEY"); },
  get anthropicKey() { return optional("ANTHROPIC_API_KEY"); },
  get anthropicModel() { return optional("ANTHROPIC_MODEL") ?? "claude-haiku-4-5"; },
  get vapiApiKey() { return optional("VAPI_API_KEY"); },
  get vapiPhoneNumberId() { return optional("VAPI_PHONE_NUMBER_ID"); },
  get vapiAssistantId() { return optional("VAPI_ASSISTANT_ID"); },
  get vapiWebhookSecret() { return optional("VAPI_WEBHOOK_SECRET"); },
  // Voz configurable: por defecto OpenAI (habla español sin credenciales extra).
  // Para acento mexicano natural: VAPI_VOICE_PROVIDER=azure, VAPI_VOICE_ID=es-MX-DaliaNeural.
  get vapiVoiceProvider() { return optional("VAPI_VOICE_PROVIDER") ?? "openai"; },
  get vapiVoiceId() { return optional("VAPI_VOICE_ID") ?? "nova"; },
  get twilioAccountSid() { return optional("TWILIO_ACCOUNT_SID"); },
  get twilioAuthToken() { return optional("TWILIO_AUTH_TOKEN"); },
  get twilioPhoneNumber() { return optional("TWILIO_PHONE_NUMBER") ?? optional("TWILIO_FROM_NUMBER"); },
  get twilioFromNumber() { return optional("TWILIO_PHONE_NUMBER") ?? optional("TWILIO_FROM_NUMBER"); },
  // Número WhatsApp de Twilio (Sandbox o productivo), ej. "whatsapp:+14155238886".
  get twilioWhatsappNumber() { return optional("TWILIO_WHATSAPP_NUMBER"); },
  get cronSecret() { return optional("CRON_SECRET"); },
  get hubspotClientId() { return optional("HUBSPOT_CLIENT_ID"); },
  get hubspotClientSecret() { return optional("HUBSPOT_CLIENT_SECRET"); },
  get salesforceClientId() { return optional("SALESFORCE_CLIENT_ID"); },
  get salesforceClientSecret() { return optional("SALESFORCE_CLIENT_SECRET"); },
  get saldadoMcpApiKey() { return optional("SALDADO_MCP_API_KEY"); },
};
