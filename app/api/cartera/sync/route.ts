/**
 * POST /api/cartera/sync — importa cartera vencida desde Google Sheet / CSV.
 *
 * Deduplica por (cliente_nombre, concepto) dentro de `origen = "sheet"` para el
 * negocio demo, inserta las nuevas cuentas en `cuentas_por_cobrar` y audita el evento.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { DEMO_SHEET_CSV, normalizeGoogleSheetUrl, parseCarteraCsv } from "@/lib/crm/sheet";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

const BodySchema = z.object({
  sheetUrl: z.string().trim().url().optional(),
  csvText: z.string().trim().max(50_000).optional(),
  useDemoSheet: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`cartera-sync:${clientIp(req.headers)}`, 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const { sheetUrl, csvText, useDemoSheet } = parsed.data;
  let rawCsv = "";
  let fuente = "demo_sheet";

  try {
    if (sheetUrl) {
      const normalized = normalizeGoogleSheetUrl(sheetUrl);
      const res = await fetch(normalized, { headers: { Accept: "text/csv,text/plain" } });
      if (!res.ok) {
        return NextResponse.json(
          { error: "sheet_inaccebible", detail: `El sheet respondió ${res.status}` },
          { status: 502 },
        );
      }
      rawCsv = await res.text();
      fuente = "google_sheet";
    } else if (csvText) {
      rawCsv = csvText;
      fuente = "csv_manual";
    } else if (useDemoSheet) {
      rawCsv = DEMO_SHEET_CSV;
      fuente = "demo_sheet";
    } else {
      return NextResponse.json(
        { error: "fuente_requerida", detail: "Envía sheetUrl, csvText o useDemoSheet: true" },
        { status: 422 },
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: "url_invalida", detail: err instanceof Error ? err.message : "URL inválida" },
      { status: 422 },
    );
  }

  let rows;
  try {
    rows = parseCarteraCsv(rawCsv);
  } catch (err) {
    return NextResponse.json(
      { error: "csv_invalido", detail: err instanceof Error ? err.message : "Formato CSV inválido" },
      { status: 422 },
    );
  }

  if (!rows.length) {
    return NextResponse.json({ error: "csv_vacio", detail: "No se encontraron filas válidas" }, { status: 422 });
  }

  const sb = supabaseAdmin();
  const { data: existentes } = await sb
    .from("cuentas_por_cobrar")
    .select("cliente_nombre, concepto")
    .eq("negocio_id", DEMO_NEGOCIO_ID)
    .eq("origen", "sheet");

  const vistos = new Set(
    (existentes ?? []).map(
      (r) => `${String(r.cliente_nombre).toLowerCase()}::${String(r.concepto).toLowerCase()}`,
    ),
  );

  const nuevos = rows.filter((r) => {
    const key = `${r.clienteNombre.toLowerCase()}::${r.concepto.toLowerCase()}`;
    if (vistos.has(key)) return false;
    vistos.add(key);
    return true;
  });

  let inserted: unknown[] = [];
  if (nuevos.length) {
    const { data, error } = await sb
      .from("cuentas_por_cobrar")
      .insert(
        nuevos.map((r) => ({
          negocio_id: DEMO_NEGOCIO_ID,
          cliente_nombre: r.clienteNombre,
          cliente_tel: r.clienteTel,
          concepto: r.concepto,
          monto_centavos: r.montoCentavos,
          vence_el: r.venceEl,
          estatus: "vencida",
          origen: "sheet",
        })),
      )
      .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el");

    if (error) {
      console.error("[cartera/sync] insert error:", error.message);
      return NextResponse.json({ error: "error_guardando_cartera" }, { status: 500 });
    }
    inserted = data ?? [];
  }

  const skippedCount = rows.length - nuevos.length;
  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "cartera.sincronizada",
    detalle: `fuente=${fuente} importadas=${inserted.length} omitidas=${skippedCount}`,
    meta: { fuente, importedCount: inserted.length, skippedCount },
  });

  return NextResponse.json({
    ok: true,
    importedCount: inserted.length,
    skippedCount,
    cuentas: inserted,
  });
}
