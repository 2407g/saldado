/**
 * Variables públicas seguras para navegador y SSR (`NEXT_PUBLIC_*`).
 * Separadas de `lib/env.ts` (`server-only`) para no arrastrar secretos al bundle cliente.
 */

export const publicEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};
