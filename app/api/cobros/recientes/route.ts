/**
 * GET /api/cobros/recientes — feed público (solo lectura) de los últimos cobros
 * CoDi reales generados, para el carrusel "en vivo" de la landing. Sin datos
 * sensibles: nombre del cliente, concepto, monto, método, referencia y estatus.
 */
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

export interface CobroRecienteDTO {
  id: string;
  clienteNombre: string;
  concepto: string;
  metodo: string;
  montoCentavos: number;
  numRef: string;
  estatus: string;
  pagado: boolean;
  creadoEl: string;
  tieneCfdi: boolean;
}

export async function GET() {
  try {
    const sb = supabaseAdmin();
    const { data: cobros } = await sb
      .from("cobros")
      .select("id, cuenta_id, metodo, monto_centavos, num_ref, estatus, creado_el")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .order("creado_el", { ascending: false })
      .limit(18);

    const lista = cobros ?? [];
    if (lista.length === 0) return NextResponse.json({ ok: true, cobros: [] });

    const cuentaIds = [...new Set(lista.map((c) => String(c.cuenta_id)))];
    const cobroIds = lista.map((c) => String(c.id));

    const [{ data: cuentas }, { data: facturas }] = await Promise.all([
      sb.from("cuentas_por_cobrar").select("id, cliente_nombre, concepto").in("id", cuentaIds),
      sb.from("facturas").select("cobro_id").in("cobro_id", cobroIds),
    ]);

    const nombrePorCuenta = new Map(
      (cuentas ?? []).map((c) => [String(c.id), { nombre: String(c.cliente_nombre), concepto: String(c.concepto) }]),
    );
    const cobrosConCfdi = new Set((facturas ?? []).map((f) => String(f.cobro_id)));

    const dtoAll: CobroRecienteDTO[] = lista.map((c) => {
      const info = nombrePorCuenta.get(String(c.cuenta_id));
      return {
        id: String(c.id),
        clienteNombre: info?.nombre ?? "Cliente",
        concepto: info?.concepto ?? "Servicio",
        metodo: String(c.metodo),
        montoCentavos: Number(c.monto_centavos),
        numRef: String(c.num_ref),
        estatus: String(c.estatus),
        pagado: String(c.estatus) === "pagado",
        creadoEl: String(c.creado_el),
        tieneCfdi: cobrosConCfdi.has(String(c.id)),
      };
    });

    // Deduplicar pendientes: conservar todos los pagados + máx. 1 pendiente más reciente por cuenta.
    const seenPendingCuenta = new Set<string>();
    const cuentaByCobroId = new Map(lista.map((c) => [String(c.id), String(c.cuenta_id)]));
    const dto = dtoAll.filter((c) => {
      if (c.pagado) return true;
      const cid = cuentaByCobroId.get(c.id) ?? c.id;
      if (seenPendingCuenta.has(cid)) return false;
      seenPendingCuenta.add(cid);
      return true;
    });

    // Pagados primero (lucen "verde" con CFDI); dentro de cada grupo, los más recientes.
    dto.sort((a, b) => {
      if (a.pagado !== b.pagado) return a.pagado ? -1 : 1;
      return b.creadoEl.localeCompare(a.creadoEl);
    });

    return NextResponse.json({ ok: true, cobros: dto });
  } catch {
    return NextResponse.json({ ok: true, cobros: [] });
  }
}
