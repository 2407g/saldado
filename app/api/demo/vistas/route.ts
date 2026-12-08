/**
 * GET /api/demo/vistas — devuelve bitácora sanitizada (`logs`), cobros (`cobros`) y
 * comprobantes fiscales (`facturas`) para las vistas laterales del Command Center.
 */
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { cargarVistasDemo } from "@/lib/demo-vistas";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sb = supabaseAdmin();
    const data = await cargarVistasDemo(sb);
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    console.error("[api/demo/vistas]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "error_cargando_vistas" }, { status: 500 });
  }
}
