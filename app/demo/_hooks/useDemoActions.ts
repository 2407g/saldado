"use client";

/**
 * Hook de acciones operativas de cobro CoDi, plan en vivo, WhatsApp, chat IA y Voz IA Vapi
 * con bloqueo mutex (`useRef`) para prevenir doble clic concurrente.
 */
import { useRef, type Dispatch, type SetStateAction } from "react";
import type { PoliticaCobranza } from "@/lib/cobranza/policy";
import { mensajeErrorEnvioHumano } from "@/lib/messaging/mensajes";
import type { ChatItem, CobroActivo, Cuenta, PlanResumen } from "../_components/types";

export function useDemoActions(deps: {
  activeCuenta: Cuenta | null;
  saldoCuentaActiva: number;
  montoACobrar: number;
  payerPhone: string;
  usarRfc: boolean;
  rfc: { tax_id: string; legal_name: string; tax_system: string; zip: string };
  vapiPhone: string;
  politica: PoliticaCobranza;
  chatInput: string;
  setCuentas: Dispatch<SetStateAction<Cuenta[]>>;
  setPlanesByCuenta: Dispatch<SetStateAction<Record<string, PlanResumen>>>;
  setMontoElegidoCentavos: Dispatch<SetStateAction<number | null>>;
  cobroActivo: CobroActivo | null;
  setCobroActivo: Dispatch<SetStateAction<CobroActivo | null>>;
  setLoadingCobro: Dispatch<SetStateAction<boolean>>;
  setCobroError: Dispatch<SetStateAction<string | null>>;
  setShowQrModal: Dispatch<SetStateAction<boolean>>;
  setPlanLoading: Dispatch<SetStateAction<boolean>>;
  setWaState: Dispatch<SetStateAction<{ loading: boolean; ok?: string; err?: string }>>;
  setChatInput: Dispatch<SetStateAction<string>>;
  setChatLoading: Dispatch<SetStateAction<boolean>>;
  setDescuentoPctByCuenta: Dispatch<SetStateAction<Record<string, number>>>;
  setVapiResult: Dispatch<
    SetStateAction<{
      phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
      callId?: string | null;
      mode?: string;
      msg?: string;
      script?: string;
      err?: string;
      cobroLive?: {
        cobroId: string;
        metodo: string;
        montoCentavos: number;
        numRef: string;
        paymentUrl: string | null;
      };
    }>
  >;
  appendChat: (cuentaId: string, item: ChatItem) => void;
  cargarDetalle: (cuentaId: string) => Promise<void>;
  recargarVistas: () => Promise<void>;
  renderCobroVisual: (
    data: {
      cobroId?: string;
      id?: string;
      chargeId: string;
      metodo: "qr" | "pn" | "enlace";
      numRef: string;
      montoCentavos?: number;
      qrPayload?: string | null;
      codiId?: string | null;
      paymentUrl?: string | null;
      smsEnviado?: boolean;
      cuentaId?: string;
    },
    fallbackMontoCentavos: number,
  ) => Promise<void>;
}) {
  const inFlightRef = useRef<Set<string>>(new Set());

  function buildReceptorPayload() {
    if (!deps.usarRfc) return undefined;
    if (!deps.rfc.tax_id.trim() || !deps.rfc.legal_name.trim() || !deps.rfc.zip.trim()) {
      throw new Error("Completa RFC, Razón Social y Código Postal (5 dígitos) o desactiva + RFC.");
    }
    return {
      tax_id: deps.rfc.tax_id.trim().toUpperCase(),
      legal_name: deps.rfc.legal_name.trim(),
      tax_system: deps.rfc.tax_system,
      zip: deps.rfc.zip.trim(),
    };
  }

  async function generarCobroMetodo(metodoSel: "qr" | "pn" | "enlace", montoOverride?: number) {
    if (!deps.activeCuenta || inFlightRef.current.has("cobro")) return;
    const montoFinal = montoOverride ?? deps.montoACobrar;
    if (montoFinal <= 0) return;

    // Reutilización en cliente: si ya hay un cobro activo del mismo método,
    // cuenta y monto, se reabre su modal en vez de pedir otro cargo a pey.
    // Es la primera línea de defensa contra el doble clic; el servidor
    // (`emitirCobroCodi` + índice único parcial 007) es la segunda.
    if (
      metodoSel === "qr" &&
      deps.cobroActivo?.metodo === "qr" &&
      deps.cobroActivo.cuentaId === deps.activeCuenta.id &&
      deps.cobroActivo.montoCentavos === montoFinal
    ) {
      deps.setShowQrModal(true);
      return;
    }

    inFlightRef.current.add("cobro");
    deps.setLoadingCobro(true);
    deps.setCobroError(null);
    deps.setCobroActivo(null);

    try {
      const cleanPhone = deps.payerPhone.replace(/\D/g, "");
      if (metodoSel === "pn" && !/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Para Push CoDi ingresa un teléfono de 10 dígitos.");
      }
      const receptor = buildReceptorPayload();
      const res = await fetch("/api/cobros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: deps.activeCuenta.id,
          metodo: metodoSel,
          montoCentavos: montoFinal,
          ...(metodoSel === "pn" ? { payerPhone: cleanPhone } : {}),
          ...(receptor ? { receptor } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo generar el cobro");

      await deps.renderCobroVisual({ ...data, cuentaId: deps.activeCuenta.id }, montoFinal);
      deps.setCuentas((prev) =>
        prev.map((c) => (c.id === deps.activeCuenta!.id ? { ...c, estatus: "en_cobro" } : c)),
      );
      if (metodoSel === "qr") deps.setShowQrModal(true);
    } catch (e) {
      deps.setCobroError(e instanceof Error ? e.message : "Error generando cobro");
    } finally {
      deps.setLoadingCobro(false);
      inFlightRef.current.delete("cobro");
    }
  }

  async function cambiarPlan(parcialidades: 1 | 3 | 4 | 5 | 6) {
    if (!deps.activeCuenta || inFlightRef.current.has("plan")) return;
    inFlightRef.current.add("plan");
    deps.setPlanLoading(true);
    deps.setCobroError(null);
    try {
      const res = await fetch(`/api/cuentas/${deps.activeCuenta.id}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parcialidades }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo cambiar el plan");

      deps.setPlanesByCuenta((prev) => ({
        ...prev,
        [deps.activeCuenta!.id]: {
          parcialidades: Number(data.parcialidades ?? parcialidades),
          montoParcialCentavos: Number(data.montoCuotaCentavos ?? deps.saldoCuentaActiva),
        },
      }));
      deps.setMontoElegidoCentavos(null);
      deps.setCobroActivo(null);
      if (!data.sessionOnly) await deps.cargarDetalle(deps.activeCuenta.id);
    } catch (e) {
      deps.setCobroError(e instanceof Error ? e.message : "Error cambiando plan");
    } finally {
      deps.setPlanLoading(false);
      inFlightRef.current.delete("plan");
    }
  }

  async function enviarRecordatorioWhatsApp(montoOverride?: number, nota?: string) {
    if (!deps.activeCuenta || inFlightRef.current.has("wa")) return;
    inFlightRef.current.add("wa");
    deps.setWaState({ loading: true });
    try {
      const res = await fetch(`/api/cuentas/${deps.activeCuenta.id}/recordar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          montoCentavos: montoOverride ?? deps.montoACobrar,
          ...(deps.vapiPhone.trim() ? { telefono: deps.vapiPhone.trim() } : {}),
          ...(nota ? { nota } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo enviar el recordatorio");
      // Un envío fallido NO es un éxito: la ruta responde 200 con
      // `okEnvio: false` (el cobro CoDi sí se generó). Antes se mostraba en
      // verde ("Cobro generado…") y el fallo pasaba desapercibido; ahora se
      // muestra como error visible, sin exponer jamás el SID de Twilio.
      if (data.okEnvio === false) {
        deps.setWaState({
          loading: false,
          err: mensajeErrorEnvioHumano(data.errorCodigo ?? data.aviso ?? "envio_fallido"),
        });
      } else {
        deps.setWaState({
          loading: false,
          ok: data.okEnvio
            ? `Cobro CoDi enviado vía ${data.canal === "whatsapp" ? "WhatsApp" : "SMS"} (Ref. #${data.cobro?.numRef}).`
            : `Cobro generado (Ref. #${data.cobro?.numRef}). ${data.aviso ?? ""}`,
        });
      }
      if (data.cobro) await deps.renderCobroVisual({ ...data.cobro, cuentaId: deps.activeCuenta.id }, data.cobro.montoCentavos);
      void deps.recargarVistas();
    } catch (e) {
      const rawMsg = e instanceof Error ? e.message : "Error enviando mensaje";
      // Los códigos genéricos del servidor se traducen a humano; cualquier
      // otro mensaje ya viene sanitizado por la ruta (nunca trae el SID).
      const known = ["limite_diario_twilio", "destinatario_invalido", "destinatario_no_alcanzable", "telefono_invalido", "rate_limited", "envio_fallido"];
      deps.setWaState({ loading: false, err: known.includes(rawMsg) ? mensajeErrorEnvioHumano(rawMsg) : rawMsg });
    } finally {
      inFlightRef.current.delete("wa");
    }
  }

  async function enviarNegociacion(textoOverride?: string) {
    if (!deps.activeCuenta || inFlightRef.current.has("chat")) return;
    const msg = (textoOverride ?? deps.chatInput).trim();
    if (!msg) return;

    const targetCuentaId = deps.activeCuenta.id;
    inFlightRef.current.add("chat");
    deps.setChatLoading(true);
    deps.setCobroError(null);
    deps.appendChat(targetCuentaId, { role: "user", text: msg });
    if (!textoOverride) deps.setChatInput("");

    try {
      const receptor = buildReceptorPayload();
      const res = await fetch("/api/cobranza", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: targetCuentaId,
          mensaje: msg,
          metodo: "qr",
          ...(receptor ? { receptor } : {}),
          generarCobro: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error en Cerebro de Cobranza");

      deps.appendChat(targetCuentaId, {
        role: "bot",
        text: data.mensajeAgente ?? data.resultado?.resumen ?? "Propuesta procesada.",
        badge: `${data.resultado?.politica ?? "ia"} · ${data.motor}`,
      });

      if (data.resultado?.politica === "pronto_pago") {
        deps.setDescuentoPctByCuenta((prev) => ({
          ...prev,
          [targetCuentaId]: deps.politica.maxDescuentoProntoPago || 0.05,
        }));
      }

      if (data.cobro) {
        await deps.renderCobroVisual({ ...data.cobro, smsEnviado: Boolean(data.smsEnviado), cuentaId: targetCuentaId }, data.cobro.montoCentavos);
        deps.setCuentas((prev) => prev.map((c) => (c.id === targetCuentaId ? { ...c, estatus: "en_cobro" } : c)));
        void deps.cargarDetalle(targetCuentaId);
      } else if (data.seguimiento) {
        void deps.cargarDetalle(targetCuentaId);
      }
    } catch (e) {
      deps.appendChat(targetCuentaId, { role: "bot", text: `Error: ${e instanceof Error ? e.message : "no se pudo negociar"}` });
    } finally {
      deps.setChatLoading(false);
      inFlightRef.current.delete("chat");
    }
  }

  async function lanzarVapi() {
    if (!deps.activeCuenta || inFlightRef.current.has("vapi")) return;
    inFlightRef.current.add("vapi");
    deps.setVapiResult({ phase: "dialing" });
    try {
      const res = await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: deps.activeCuenta.id,
          ...(deps.vapiPhone.trim() ? { telefono: deps.vapiPhone.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo preparar la llamada");
      deps.setVapiResult({
        phase: data.mode === "live" ? "in_call" : "dry_run",
        callId: data.callId ?? null,
        mode: data.mode,
        msg: data.mensaje,
        script: data.script,
      });
    } catch (e) {
      deps.setVapiResult({ phase: "error", err: e instanceof Error ? e.message : "Error Vapi" });
    } finally {
      inFlightRef.current.delete("vapi");
    }
  }

  return { generarCobroMetodo, cambiarPlan, enviarRecordatorioWhatsApp, enviarNegociacion, lanzarVapi };
}
