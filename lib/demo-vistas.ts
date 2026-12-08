/**
 * Loader compartido para las vistas operativas de /demo (Voz IA Logs, Cobros CoDi, CFDI 4.0).
 * Usado por `app/demo/page.tsx` (SSR inicial) y `GET /api/demo/vistas` (refresco en vivo).
 * Todo dato textual se sanitiza para nunca exponer teléfonos personales al navegador.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeReceiptMerkle } from "@/lib/audit/merkle";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { issueArchivoToken } from "@/lib/consent-token";
import { sanitizeAuditMeta, sanitizePhoneText } from "@/lib/privacy";

export interface AuditLogItem {
  id: string;
  accion: string;
  detalle: string | null;
  meta: Record<string, unknown>;
  creado_el: string;
}

export interface CobroVistaItem {
  id: string;
  cuenta_id: string;
  cliente_nombre: string;
  concepto: string;
  metodo: "qr" | "pn" | "enlace" | string;
  num_ref: string;
  monto_centavos: number;
  estatus: string;
  payment_url: string | null;
  pey_transaction_id: string | null;
  creado_el: string;
  pagado_el: string | null;
}

export interface FacturaVistaItem {
  id: string;
  cobro_id: string;
  cuenta_id: string;
  cliente_nombre: string;
  concepto: string;
  monto_centavos: number;
  num_ref: string;
  uuid_cfdi: string | null;
  receptor_rfc: string | null;
  timbrado_el: string;
  pdfUrl: string;
  xmlUrl: string;
  merkleRoot: string;
}

export interface DemoVistasSnapshot {
  logs: AuditLogItem[];
  cobros: CobroVistaItem[];
  facturas: FacturaVistaItem[];
  /** Única fuente de verdad de Recuperado: suma de cobros CoDi con estatus pagado. */
  recuperadoCobrosCentavos: number;
}

export async function cargarVistasDemo(
  sb: SupabaseClient,
  negocioId = DEMO_NEGOCIO_ID,
): Promise<DemoVistasSnapshot> {
  const [{ data: logsRaw }, { data: cobrosRaw }, { data: cuentasRaw }, { data: facturasRaw }] =
    await Promise.all([
      sb
        .from("logs_auditoria")
        .select("id, accion, detalle, meta, creado_el")
        .eq("negocio_id", negocioId)
        .order("creado_el", { ascending: false })
        .limit(80),
      sb
        .from("cobros")
        .select(
          "id, cuenta_id, pey_charge_id, pey_transaction_id, num_ref, metodo, monto_centavos, estatus, payment_url, creado_el, pagado_el",
        )
        .eq("negocio_id", negocioId)
        .order("creado_el", { ascending: false })
        .limit(80),
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, concepto")
        .eq("negocio_id", negocioId)
        .limit(200),
      sb
        .from("facturas")
        .select("id, cobro_id, uuid_cfdi, receptor_rfc, timbrado_el")
        .order("timbrado_el", { ascending: false })
        .limit(80),
    ]);

  const cuentasMap = new Map<string, { cliente_nombre: string; concepto: string }>();
  for (const c of cuentasRaw ?? []) {
    cuentasMap.set(String(c.id), {
      cliente_nombre: String(c.cliente_nombre ?? "Cliente"),
      concepto: String(c.concepto ?? ""),
    });
  }

  const cobrosMap = new Map<
    string,
    {
      cuenta_id: string;
      monto_centavos: number;
      pey_transaction_id: string | null;
      pey_charge_id: string | null;
    }
  >();
  const cobrosRawAll: CobroVistaItem[] = (cobrosRaw ?? []).map((row) => {
    const cid = String(row.cuenta_id);
    const cta = cuentasMap.get(cid);
    cobrosMap.set(String(row.id), {
      cuenta_id: cid,
      monto_centavos: Number(row.monto_centavos ?? 0),
      pey_transaction_id: (row.pey_transaction_id as string | null) ?? null,
      pey_charge_id: (row.pey_charge_id as string | null) ?? null,
    });
    return {
      id: String(row.id),
      cuenta_id: cid,
      cliente_nombre: cta?.cliente_nombre ?? "Cliente",
      concepto: cta?.concepto ?? "Cobro CoDi",
      metodo: String(row.metodo ?? "qr"),
      num_ref: String(row.num_ref ?? ""),
      monto_centavos: Number(row.monto_centavos ?? 0),
      estatus: String(row.estatus ?? "pendiente"),
      payment_url: (row.payment_url as string | null) ?? null,
      pey_transaction_id: (row.pey_transaction_id as string | null) ?? null,
      creado_el: String(row.creado_el ?? ""),
      pagado_el: (row.pagado_el as string | null) ?? null,
    };
  });

  // Regla única de verdad: conservar todos los pagados y, para pendientes,
  // únicamente el intento más reciente por cuenta (evita cargos duplicados acumulados).
  const seenPendingAccount = new Set<string>();
  const cobros = cobrosRawAll.filter((c) => {
    if (c.estatus === "pagado") return true;
    if (seenPendingAccount.has(c.cuenta_id)) return false;
    seenPendingAccount.add(c.cuenta_id);
    return true;
  });

  const logs: AuditLogItem[] = (logsRaw ?? [])
    .filter((row) => String(row.accion) !== "integracion.desconectada")
    .map((row) => ({
      id: String(row.id),
      accion: String(row.accion),
      detalle: sanitizePhoneText((row.detalle as string | null) ?? null),
      meta: sanitizeAuditMeta((row.meta as Record<string, unknown> | null) ?? {}),
      creado_el: String(row.creado_el ?? ""),
    }));

  const facturas: FacturaVistaItem[] = [];
  for (const f of facturasRaw ?? []) {
    const cobroId = String(f.cobro_id);
    const cobro = cobrosMap.get(cobroId);
    if (!cobro) continue;
    const cta = cuentasMap.get(cobro.cuenta_id);
    const uuidCfdi = (f.uuid_cfdi as string | null) ?? null;
    const merkle = computeReceiptMerkle({
      cuentaId: cobro.cuenta_id,
      montoCentavos: cobro.monto_centavos,
      peyTransactionId: String(cobro.pey_transaction_id ?? cobro.pey_charge_id ?? cobroId),
      uuidCfdi,
    });
    const token = issueArchivoToken(cobro.cuenta_id, cobroId);
    const numRef = cobrosRawAll.find((c) => c.id === cobroId)?.num_ref ?? "";
    facturas.push({
      id: String(f.id),
      cobro_id: cobroId,
      cuenta_id: cobro.cuenta_id,
      cliente_nombre: cta?.cliente_nombre ?? "Cliente",
      concepto: cta?.concepto ?? "Comprobante CFDI 4.0",
      monto_centavos: cobro.monto_centavos,
      num_ref: numRef,
      uuid_cfdi: uuidCfdi,
      receptor_rfc: (f.receptor_rfc as string | null) ?? "XAXX010101000",
      timbrado_el: String(f.timbrado_el ?? ""),
      pdfUrl: `/api/cuentas/${cobro.cuenta_id}/recibo/archivo?formato=pdf&cobroId=${cobroId}&token=${token}`,
      xmlUrl: `/api/cuentas/${cobro.cuenta_id}/recibo/archivo?formato=xml&cobroId=${cobroId}&token=${token}`,
      merkleRoot: merkle.root,
    });
  }

  // Única fuente de verdad de Recuperado: cobros CoDi pagados (incluye el
  // $1.00 piloto de German, cuya cuenta origen=piloto no está en la cartera
  // visible pero cuyo cobro sí está en esta tabla).
  const recuperadoCobrosCentavos = cobrosRawAll
    .filter((c) => c.estatus === "pagado")
    .reduce((acc, c) => acc + Number(c.monto_centavos ?? 0), 0);

  return { logs, cobros, facturas, recuperadoCobrosCentavos };
}
