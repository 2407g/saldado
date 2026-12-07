/**
 * Resolución de configuración por tenant (negocio).
 *
 * Cada negocio cobra con SU propia cuenta de pey y timbra con SU Facturapi.
 * Saldado nunca concentra fondos (clave anti-descalificación). Las llaves se
 * guardan cifradas en la BD; para la demo de un solo tenant se permite caer a
 * las variables de entorno. Solo servidor.
 */
import { supabaseAdmin } from "./supabase-admin";
import { decrypt } from "./crypto";
import { serverEnv } from "./env";

export interface NegocioConfig {
  id: string;
  nombre: string;
  /** Llave de API de pey del negocio (descifrada). */
  peyApiKey: string | null;
  /** Secreto del webhook de pey del negocio (descifrado). */
  peyWebhookSecret: string | null;
  /** Llave de Facturapi del negocio (descifrada). */
  facturapiKey: string | null;
  rfcEmisor: string | null;
  razonSocial: string | null;
}

function tryDecrypt(v: string | null): string | null {
  if (!v) return null;
  try { return decrypt(v); } catch { return null; }
}

/**
 * Carga la config de un negocio. Si la BD no trae la llave (demo), cae al env.
 * Devuelve null si el negocio no existe.
 */
export async function getNegocioConfig(negocioId: string): Promise<NegocioConfig | null> {
  const { data } = await supabaseAdmin()
    .from("negocios")
    .select("id, nombre, pey_api_key, pey_webhook_secret, facturapi_key, rfc_emisor, razon_social")
    .eq("id", negocioId)
    .maybeSingle();

  if (!data) return null;

  return {
    id: data.id as string,
    nombre: data.nombre as string,
    peyApiKey: tryDecrypt(data.pey_api_key as string | null) ?? serverEnv.peyApiKey ?? null,
    peyWebhookSecret: tryDecrypt(data.pey_webhook_secret as string | null) ?? serverEnv.peyWebhookSecret ?? null,
    facturapiKey: tryDecrypt(data.facturapi_key as string | null) ?? serverEnv.facturapiKey ?? null,
    rfcEmisor: (data.rfc_emisor as string | null) ?? null,
    razonSocial: (data.razon_social as string | null) ?? null,
  };
}
