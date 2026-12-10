/**
 * GET /api/cobros/[cobroId]/auditoria — "Modo Jurado": estado real de firma
 * del webhook, CFDI 4.0 y kill switch para un cobro, saneado para exhibición
 * pública en /demo. Solo lectura; nunca expone tokens, llaves ni teléfonos.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { sanitizeAuditMeta, sanitizePhoneText } from "@/lib/privacy";

export const dynamic = "force-dynamic";

const ParamsSchema = z.object({ cobroId: z.string().uuid() });

const ACCIONES_PERMITIDAS = new Set([
  "mcp.tool_call",
  "cobro.pagado",
  "cobro.parcial",
  "cfdi.timbrado",
  "cfdi.error",
  "mensaje.proactivo",
]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ cobroId: string }> }) {
  const rl = await checkRateLimit(`auditoria:${clientIp(req.headers)}`, 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const { cobroId } = await params;
  const parsed = ParamsSchema.safeParse({ cobroId });
  if (!parsed.success) return NextResponse.json({ error: "id_invalido" }, { status: 400 });

  const sb = supabaseAdmin();
  const { data: cobro } = await sb
    .from("cobros")
    .select("id, cuenta_id, negocio_id, estatus, metodo, num_ref, monto_centavos, pey_transaction_id, pagado_el, creado_el")
    .eq("id", cobroId)
    .maybeSingle();

  // Candado anti-IDOR: el cobro debe pertenecer al negocio demo; nunca confiar
  // en el UUID por sí solo, aunque hoy solo exista un negocio en producción.
  if (!cobro || String(cobro.negocio_id) !== DEMO_NEGOCIO_ID) {
    return NextResponse.json({ error: "cobro_no_encontrado" }, { status: 404 });
  }

  const [{ data: evento }, { data: factura }, politica, logsCobro, logsCuenta] = await Promise.all([
    cobro.pey_transaction_id
      ? sb
          .from("eventos_webhook")
          .select("tipo_evento, recibido_el")
          .eq("transaction_id", String(cobro.pey_transaction_id))
          .maybeSingle()
      : Promise.resolve({ data: null }),
    sb
      .from("facturas")
      .select("uuid_cfdi, timbrado_el, receptor_rfc")
      .eq("cobro_id", cobroId)
      .order("timbrado_el", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getPoliticaNegocio(sb, DEMO_NEGOCIO_ID),
    sb
      .from("logs_auditoria")
      .select("accion, detalle, meta, creado_el")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .contains("meta", { cobroId })
      .order("creado_el", { ascending: false })
      .limit(10),
    sb
      .from("logs_auditoria")
      .select("accion, detalle, meta, creado_el")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .contains("meta", { cuentaId: String(cobro.cuenta_id) })
      .order("creado_el", { ascending: false })
      .limit(10),
  ]);

  const vistos = new Set<string>();
  const logsCrudos = [...(logsCobro.data ?? []), ...(logsCuenta.data ?? [])].filter((l) => {
    const key = `${l.accion}|${l.creado_el}`;
    if (vistos.has(key) || !ACCIONES_PERMITIDAS.has(String(l.accion))) return false;
    vistos.add(key);
    return true;
  });
  logsCrudos.sort((a, b) => String(b.creado_el).localeCompare(String(a.creado_el)));

  // Candado anti-fuga: solo metadatos y detalle saneados, nunca crudos.
  const logsSeguros = logsCrudos.slice(0, 10).map((l) => ({
    accion: String(l.accion),
    detalle: sanitizePhoneText(l.detalle ?? null),
    meta: sanitizeAuditMeta(l.meta as Record<string, unknown> | null),
    creadoEl: String(l.creado_el),
  }));

  return NextResponse.json({
    ok: true,
    cobro: {
      id: cobro.id,
      estatus: cobro.estatus,
      metodo: cobro.metodo,
      numRef: cobro.num_ref,
      montoCentavos: cobro.monto_centavos,
      pagadoEl: cobro.pagado_el,
      creadoEl: cobro.creado_el,
    },
    firmaWebhook: {
      recibido: Boolean(evento),
      tipoEvento: evento?.tipo_evento ?? null,
      recibidoEl: evento?.recibido_el ?? null,
    },
    cfdi: factura
      ? { uuidCfdi: factura.uuid_cfdi, timbradoEl: factura.timbrado_el, receptorRfc: factura.receptor_rfc }
      : null,
    killSwitch: { pausado: politica.cobrosPausados },
    logs: logsSeguros,
  });
}
