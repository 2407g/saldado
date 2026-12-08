/**
 * GET /api/cuentas/[id]/recibo/archivo?formato=pdf|xml — proxy autenticado de CFDI.
 *
 * Facturapi exige Bearer token para descargar PDF/XML. Este endpoint descarga el
 * archivo server-side usando la llave del negocio sin exponer credenciales al browser.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  }

  const formato = req.nextUrl.searchParams.get("formato");
  if (formato !== "pdf" && formato !== "xml") {
    return NextResponse.json({ error: "formato_invalido" }, { status: 400 });
  }

  const cobroIdParam = req.nextUrl.searchParams.get("cobroId");
  if (cobroIdParam && !UuidSchema.safeParse(cobroIdParam).success) {
    return NextResponse.json({ error: "cobro_id_invalido" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  let cobroQuery = sb
    .from("cobros")
    .select("id, negocio_id")
    .eq("cuenta_id", id)
    .eq("estatus", "pagado");

  if (cobroIdParam) {
    cobroQuery = cobroQuery.eq("id", cobroIdParam);
  } else {
    cobroQuery = cobroQuery.order("pagado_el", { ascending: false, nullsFirst: false });
  }

  const { data: cobro } = await cobroQuery.limit(1).maybeSingle();

  if (!cobro) {
    return NextResponse.json({ error: "cobro_no_pagado" }, { status: 404 });
  }

  const { data: factura } = await sb
    .from("facturas")
    .select("uuid_cfdi, pdf_url, xml_url")
    .eq("cobro_id", cobro.id)
    .order("timbrado_el", { ascending: false })
    .limit(1)
    .maybeSingle();

  const targetUrl = formato === "pdf" ? factura?.pdf_url : factura?.xml_url;
  if (!factura || !targetUrl) {
    return NextResponse.json({ error: "factura_no_disponible" }, { status: 404 });
  }

  const negocio = await getNegocioConfig(String(cobro.negocio_id));
  if (!negocio?.facturapiKey) {
    return NextResponse.json({ error: "facturapi_no_configurado" }, { status: 503 });
  }

  const upstream = await fetch(String(targetUrl), {
    headers: { Authorization: `Bearer ${negocio.facturapiKey}` },
  });
  if (!upstream.ok) {
    console.error("[recibo/archivo] Facturapi respondió", upstream.status);
    return NextResponse.json({ error: "descarga_fallida" }, { status: 502 });
  }

  const buffer = await upstream.arrayBuffer();
  const safeUuid = String(factura.uuid_cfdi ?? cobro.id).replace(/[^a-zA-Z0-9_-]/g, "");
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": formato === "pdf" ? "application/pdf" : "application/xml; charset=utf-8",
      "Content-Disposition": `inline; filename="CFDI-${safeUuid}.${formato}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
