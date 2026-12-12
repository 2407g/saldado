/**
 * GET /api/cobros/recientes — feed público (solo lectura) de cobros CoDi reales
 * y liquidados (`estatus = "pagado"`), curado para el carrusel de pruebas reales
 * de la landing. Incluye evidencia verificable (Banxico CEP, pey, UUID CFDI 4.0,
 * Merkle SHA-256 y enlaces PDF/XML) sin exponer teléfonos ni llaves.
 */
import { NextResponse } from "next/server";
import { computeReceiptMerkle } from "@/lib/audit/merkle";
import { issueArchivoToken } from "@/lib/consent-token";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { aliasNombreCliente, esCuentaDePrueba, personajeDemoPorCobro } from "@/lib/demo-filtro";
import { ordenarCobrosCarrusel } from "@/lib/cobros-carrusel";

export const dynamic = "force-dynamic";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

export interface CobroRecienteDTO {
  id: string;
  cuentaId: string;
  clienteNombre: string;
  concepto: string;
  metodo: string;
  montoCentavos: number;
  numRef: string;
  estatus: string;
  pagado: boolean;
  creadoEl: string;
  pagadoEl: string | null;
  peyTransactionId: string | null;
  peyChargeId: string | null;
  tieneCfdi: boolean;
  uuidCfdi: string | null;
  receptorRfc: string | null;
  pdfUrl: string | null;
  xmlUrl: string | null;
  reciboUrl: string;
  merkleRoot: string;
  banxicoCepUrl: string;
  /** Solo para ordenar en el servidor; el cliente no lo muestra. */
  esPrueba: boolean;
}

export interface CifrasCobrosDTO {
  cobrosLiquidados: number;
  pesosCobradosCentavos: number;
  cfdiTimbrados: number;
}

// Cifras del contador en vivo (Tanda 4, F1), calculadas desde la base de datos
// y cacheadas 60 s por instancia para no recontar en cada visita.
const CIFRAS_TTL_MS = 60_000;
let cifrasCache: { valor: CifrasCobrosDTO; hasta: number } | null = null;

async function calcularCifras(sb: ReturnType<typeof supabaseAdmin>): Promise<CifrasCobrosDTO | null> {
  if (cifrasCache && cifrasCache.hasta > Date.now()) return cifrasCache.valor;
  // PostgREST entrega 1000 filas por página: se suma página por página.
  let cobrosLiquidados = 0;
  let pesosCobradosCentavos = 0;
  const PAGINA = 1000;
  for (let desde = 0; desde < 50_000; desde += PAGINA) {
    const { data, error } = await sb
      .from("cobros")
      .select("monto_centavos")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .eq("estatus", "pagado")
      .order("id", { ascending: true })
      .range(desde, desde + PAGINA - 1);
    if (error) return null;
    const filas = data ?? [];
    cobrosLiquidados += filas.length;
    for (const f of filas) pesosCobradosCentavos += Number(f.monto_centavos) || 0;
    if (filas.length < PAGINA) break;
  }
  const { count, error: errFac } = await sb
    .from("facturas")
    .select("id, cobros!inner(negocio_id)", { count: "exact", head: true })
    .eq("cobros.negocio_id", DEMO_NEGOCIO_ID)
    .not("uuid_cfdi", "is", null);
  if (errFac) return null;
  const valor = { cobrosLiquidados, pesosCobradosCentavos, cfdiTimbrados: count ?? 0 };
  cifrasCache = { valor, hasta: Date.now() + CIFRAS_TTL_MS };
  return valor;
}

export async function GET() {
  try {
    const sb = supabaseAdmin();
    const { data: cobros } = await sb
      .from("cobros")
      .select(
        "id, cuenta_id, pey_charge_id, pey_transaction_id, metodo, monto_centavos, num_ref, estatus, creado_el, pagado_el",
      )
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .eq("estatus", "pagado")
      .order("pagado_el", { ascending: false, nullsFirst: false })
      .order("creado_el", { ascending: false })
      // Se piden 24 y se recortan a 12 después de ordenar, para que los cobros
      // de cuentas con nombre tengan lugar aunque haya muchas pruebas recientes.
      .limit(24);

    const lista = cobros ?? [];
    const cifras = await calcularCifras(sb).catch(() => null);
    if (lista.length === 0) return NextResponse.json({ ok: true, cobros: [], cifras });

    const cuentaIds = [...new Set(lista.map((c) => String(c.cuenta_id)))];
    const cobroIds = lista.map((c) => String(c.id));

    const [{ data: cuentas }, { data: facturas }] = await Promise.all([
      sb.from("cuentas_por_cobrar").select("id, cliente_nombre, concepto, origen").in("id", cuentaIds),
      sb
        .from("facturas")
        .select("cobro_id, uuid_cfdi, receptor_rfc, timbrado_el")
        .in("cobro_id", cobroIds)
        .order("timbrado_el", { ascending: false }),
    ]);

    const nombrePorCuenta = new Map(
      (cuentas ?? []).map((c) => [
        String(c.id),
        {
          nombre: aliasNombreCliente(String(c.cliente_nombre ?? ""), (c.origen as string | null) ?? null),
          concepto: String(c.concepto),
          origen: (c.origen as string | null) ?? null,
        },
      ]),
    );

    const facturaPorCobro = new Map<
      string,
      { uuidCfdi: string | null; receptorRfc: string | null }
    >();
    for (const f of facturas ?? []) {
      const cid = String(f.cobro_id);
      if (!facturaPorCobro.has(cid)) {
        facturaPorCobro.set(cid, {
          uuidCfdi: (f.uuid_cfdi as string | null) ?? null,
          receptorRfc: (f.receptor_rfc as string | null) ?? "XAXX010101000",
        });
      }
    }

    const dto: CobroRecienteDTO[] = lista.map((c) => {
      const cobroId = String(c.id);
      const cuentaId = String(c.cuenta_id);
      const info = nombrePorCuenta.get(cuentaId);
      // Cobros de cuentas de prueba: personaje de demostración estable por
      // cobro (solo presentación; la base de datos, el CFDI y pey no cambian).
      const prueba = esCuentaDePrueba(info?.origen ?? null);
      const personaje = prueba ? personajeDemoPorCobro(cobroId) : null;
      const fac = facturaPorCobro.get(cobroId);
      const peyTransactionId = (c.pey_transaction_id as string | null) ?? null;
      const peyChargeId = (c.pey_charge_id as string | null) ?? null;
      const merkle = computeReceiptMerkle({
        cuentaId,
        montoCentavos: Number(c.monto_centavos),
        peyTransactionId: String(peyTransactionId ?? peyChargeId ?? cobroId),
        uuidCfdi: fac?.uuidCfdi ?? null,
      });

      return {
        id: cobroId,
        cuentaId,
        clienteNombre: personaje?.nombre ?? info?.nombre ?? "Cliente",
        concepto: personaje?.concepto ?? info?.concepto ?? "Servicio",
        esPrueba: prueba,
        metodo: String(c.metodo),
        montoCentavos: Number(c.monto_centavos),
        numRef: String(c.num_ref),
        estatus: String(c.estatus),
        pagado: true,
        creadoEl: String(c.creado_el),
        pagadoEl: (c.pagado_el as string | null) ?? null,
        peyTransactionId,
        peyChargeId,
        tieneCfdi: Boolean(fac),
        uuidCfdi: fac?.uuidCfdi ?? null,
        receptorRfc: fac?.receptorRfc ?? null,
        pdfUrl: fac ? `/api/cuentas/${cuentaId}/recibo/archivo?formato=pdf&cobroId=${cobroId}&token=${issueArchivoToken(cuentaId, cobroId)}` : null,
        xmlUrl: fac ? `/api/cuentas/${cuentaId}/recibo/archivo?formato=xml&cobroId=${cobroId}&token=${issueArchivoToken(cuentaId, cobroId)}` : null,
        reciboUrl: `/api/cuentas/${cuentaId}/recibo?cobroId=${cobroId}`,
        merkleRoot: merkle.root,
        banxicoCepUrl: "https://www.banxico.org.mx/cep/",
      };
    });

    return NextResponse.json({ ok: true, cobros: ordenarCobrosCarrusel(dto).slice(0, 12), cifras });
  } catch {
    return NextResponse.json({ ok: true, cobros: [] });
  }
}
