/**
 * Cliente Supabase para el browser (anon key). Solo lectura en tiempo real.
 *
 * Seguridad: usa EXCLUSIVAMENTE la anon key pública + RLS. Nunca la service-role.
 * El tablero de la demo se suscribe por Realtime a cambios de estatus de las
 * cuentas; las políticas RLS limitan qué filas se ven.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "./public-env";

let _browser: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (!_browser) {
    _browser = createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
      auth: { persistSession: false },
    });
  }
  return _browser;
}
