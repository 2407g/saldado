/**
 * GET /api/version — huella del despliegue en vivo.
 *
 * Devuelve el commit de Git que Vercel desplegó (`VERCEL_GIT_COMMIT_SHA`)
 * y la hora de build. Existe para que la verificación en vivo pueda
 * PROBAR qué código corre en producción en vez de inferirlo por los
 * valores de la UI: si el commit no es el último de `main`, el despliegue
 * está desactualizado (p. ej. "Redeploy" re-desplegó un build viejo en vez
 * del último push) y no tiene sentido probar los arreglos.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? "";
  return NextResponse.json({
    ok: true,
    commit: commit || "dev",
    commitShort: commit.slice(0, 7) || "dev",
    branch: process.env.VERCEL_GIT_COMMIT_REF ?? "local",
    env: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
  });
}
