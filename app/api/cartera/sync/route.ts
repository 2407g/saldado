/**
 * POST /api/cartera/sync — orquestador unificado de ingesta de cartera vencida.
 *
 * Soporta `sheet` (Google Sheet / CSV / Sheet Demo, comportamiento previo 100%
 * compatible) y los conectores multi-tenant `hubspot`, `salesforce`, `alegra` y
 * `bind`, pasando todo por el normalizador común (`upsertCuentas`).
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { assertSafeExternalUrl } from "@/lib/net/ssrf";
import { maskPhone } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { DEMO_SHEET_CSV, normalizeGoogleSheetUrl, parseCarteraCsv } from "@/lib/crm/sheet";
import { upsertCuentas, type AdaptadorCartera, type CuentaNormalizada } from "@/lib/cartera/normalizador";
import { adaptadorHubspot } from "@/lib/cartera/adaptadores/hubspot";
import { adaptadorSalesforce } from "@/lib/cartera/adaptadores/salesforce";
import { adaptadorAlegra } from "@/lib/cartera/adaptadores/alegra";
import { adaptadorBind } from "@/lib/cartera/adaptadores/bind";

const BodySchema = z.object({
  provider: z.enum(["sheet", "hubspot", "salesforce", "alegra", "bind"]).default("sheet"),
  negocioId: z.string().uuid().optional(),
  sheetUrl: z.string().trim().url().optional(),
  csvText: z.string().trim().max(50_000).optional(),
  useDemoSheet: z.boolean().optional(),
  ephemeralCredentials: z.record(z.string().max(400)).optional(),
});

const ADAPTADORES: Record<"hubspot" | "salesforce" | "alegra" | "bind", AdaptadorCartera> = {
  hubspot: adaptadorHubspot,
  salesforce: adaptadorSalesforce,
  alegra: adaptadorAlegra,
  bind: adaptadorBind,
};

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cartera-sync:${clientIp(req.headers)}`, 12, 60_000);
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

  const { provider, negocioId = DEMO_NEGOCIO_ID, sheetUrl, csvText, useDemoSheet, ephemeralCredentials } =
    parsed.data;
  const sb = supabaseAdmin();

  // ── Ramas CRM / ERP México ──────────────────────────────────────────────
  if (provider !== "sheet") {
    try {
      const adaptador = ADAPTADORES[provider];
      const cuentasNormalizadas = await adaptador.importar(sb, negocioId, ephemeralCredentials);
      if (!isAdminRequest(req)) {
        const ephemeralCuentas = cuentasNormalizadas.map((r) => ({
          id: crypto.randomUUID(),
          cliente_nombre: r.clienteNombre,
          cliente_tel: maskPhone(r.telefono ?? null),
          has_phone: Boolean(r.telefono),
          concepto: r.concepto,
          monto_centavos: r.montoCentavos,
          pagado_centavos: 0,
          estatus: "vencida" as const,
          origen: r.origen,
          vence_el: r.venceEl,
        }));
        return NextResponse.json({
          ok: true,
          sessionOnly: true,
          provider,
          importedCount: ephemeralCuentas.length,
          skippedCount: 0,
          cuentas: ephemeralCuentas,
        });
      }
      const result = await upsertCuentas(sb, negocioId, cuentasNormalizadas);

      await logAction(sb, {
        negocioId,
        accion: "cartera.sincronizada",
        detalle: `fuente=${provider} importadas=${result.importedCount} omitidas=${result.skippedCount}`,
        meta: { fuente: provider, importedCount: result.importedCount, skippedCount: result.skippedCount },
      });

      return NextResponse.json({
        ok: true,
        sessionOnly: false,
        provider,
        importedCount: result.importedCount,
        skippedCount: result.skippedCount,
        cuentas: result.cuentas,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : `Error sincronizando ${provider}`;
      const status =
        detail.includes("no está conectado") || detail.includes("Ingresa tu") ? 400 : 502;
      return NextResponse.json({ error: "sync_fallido", detail }, { status });
    }
  }

  // ── Rama Sheet / CSV (compatibilidad completa) ──────────────────────────
  let rawCsv = "";
  let fuente = "demo_sheet";

  try {
    if (sheetUrl) {
      const normalized = normalizeGoogleSheetUrl(sheetUrl);
      const safeUrl = assertSafeExternalUrl(normalized, {
        allowedHosts: ["docs.google.com", "googleusercontent.com", "drive.google.com"],
      });
      const res = await fetch(safeUrl.toString(), {
        headers: { Accept: "text/csv,text/plain" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return NextResponse.json(
          { error: "sheet_inaccebible", detail: `El sheet respondió ${res.status}` },
          { status: 502 },
        );
      }
      const buf = await res.arrayBuffer();
      try {
        rawCsv = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      } catch {
        rawCsv = new TextDecoder("windows-1252").decode(buf);
      }
      rawCsv = rawCsv.replace(/^\uFEFF/, "");
      fuente = "google_sheet";
    } else if (csvText) {
      rawCsv = csvText;
      fuente = "csv_manual";
    } else if (useDemoSheet) {
      rawCsv = DEMO_SHEET_CSV;
      fuente = "demo_sheet";
    } else {
      return NextResponse.json(
        { error: "fuente_requerida", detail: "Envía sheetUrl, csvText, useDemoSheet: true o un provider CRM/ERP" },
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

  try {
    const cuentasNorm: CuentaNormalizada[] = rows.map((r) => ({
      clienteNombre: r.clienteNombre,
      telefono: r.clienteTel,
      concepto: r.concepto,
      montoCentavos: r.montoCentavos,
      venceEl: r.venceEl,
      origen: "sheet",
    }));

    if (!isAdminRequest(req)) {
      const ephemeralCuentas = cuentasNorm.map((r) => ({
        id: crypto.randomUUID(),
        cliente_nombre: r.clienteNombre,
        cliente_tel: maskPhone(r.telefono ?? null),
        has_phone: Boolean(r.telefono),
        concepto: r.concepto,
        monto_centavos: r.montoCentavos,
        pagado_centavos: 0,
        estatus: "vencida" as const,
        origen: "sheet",
        vence_el: r.venceEl,
      }));
      return NextResponse.json({
        ok: true,
        sessionOnly: true,
        provider: "sheet",
        importedCount: ephemeralCuentas.length,
        skippedCount: 0,
        cuentas: ephemeralCuentas,
      });
    }

    const result = await upsertCuentas(sb, negocioId, cuentasNorm);
    await logAction(sb, {
      negocioId,
      accion: "cartera.sincronizada",
      detalle: `fuente=${fuente} importadas=${result.importedCount} omitidas=${result.skippedCount}`,
      meta: { fuente, importedCount: result.importedCount, skippedCount: result.skippedCount },
    });

    return NextResponse.json({
      ok: true,
      sessionOnly: false,
      provider: "sheet",
      importedCount: result.importedCount,
      skippedCount: result.skippedCount,
      cuentas: result.cuentas,
    });
  } catch (err) {
    console.error("[cartera/sync] error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "error_guardando_cartera" }, { status: 500 });
  }
}
