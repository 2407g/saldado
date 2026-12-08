/**
 * Cliente Supabase con service-role. SOLO servidor.
 *
 * Seguridad: la service-role key puentea RLS, así que este cliente jamás debe
 * importarse desde código de cliente. El guard lanza si se evalúa en browser.
 * Toda autorización por tenant (negocio_id) se aplica explícitamente en cada
 * query — no confiamos solo en RLS para la lógica de negocio.
 */
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "./env";

let _admin: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("[supabase-admin] no puede usarse en el cliente");
  }
  if (!_admin) {
    _admin = createClient(publicEnv.supabaseUrl, serverEnv.supabaseServiceRole, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return _admin;
}
