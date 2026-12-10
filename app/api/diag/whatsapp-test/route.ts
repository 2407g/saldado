/**
 * POST /api/_diag/whatsapp-test — Herramienta de diagnóstico TEMPORAL, protegida
 * por admin, para probar el canal real de WhatsApp (plantilla aprobada → mensaje
 * libre → SMS) hacia CUALQUIER número E.164, sin la restricción de celular
 * mexicano que exige el resto de la app (CoDi es exclusivo México). Útil para
 * verificar el sender de WhatsApp Business sin depender de un número mexicano.
 *
 * Borrar este archivo cuando ya no se necesite para pruebas de canal.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { enviarRecordatorioProactivo } from "@/lib/messaging/twilio";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  telefono: z.string().trim().min(5).max(24),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: "admin_requerido" }, { status: 403 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido" }, { status: 422 });
  }

  const to = parsed.data.telefono.trim();

  const envio = await enviarRecordatorioProactivo({
    to,
    nombreCliente: "Prueba de canal",
    nombreNegocio: "Taller Mecánico Torres",
    montoCentavos: 100,
    concepto: "Prueba de canal WhatsApp",
    fechaLimite: "hoy",
    fallbackBody: "Saldado: este es un mensaje de prueba del canal de WhatsApp. Si lo recibes, el envío funciona correctamente.",
  });

  return NextResponse.json({
    ok: true,
    canal: envio.canal,
    canalOk: envio.ok,
    viaPlantilla: envio.viaPlantilla,
    error: envio.ok ? null : envio.error ?? null,
  });
}
