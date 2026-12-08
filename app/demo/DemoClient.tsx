"use client";

/**
 * Tablero operativo de Saldado (/demo).
 *
 * - Barra de estado de canales en vivo + KPIs CFO.
 * - Modo Piloto Automático arriba ("Ponte en los zapatos del deudor").
 * - Izquierda: Agenda de deudores (alta manual, Sheet CSV, selección por clic).
 * - Derecha: Expediente completo (saldo real, calendario quincenal de la IA,
 *   acciones 1-clic de CoDi / Voz Vapi / WhatsApp y comprobantes CFDI + Merkle).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { etiquetaFrecuencia, type PoliticaCobranza } from "@/lib/cobranza/policy";
import {
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  MessageIcon,
  PhoneIcon,
  PlusIcon,
  RefreshIcon,
  SaldadoLogo,
  UploadIcon,
} from "@/components/Icons";

export interface Cuenta {
  id: string;
  cliente_nombre: string;
  cliente_tel?: string | null;
  concepto: string;
  monto_centavos: number;
  pagado_centavos?: number | null;
  estatus: "vigente" | "vencida" | "en_cobro" | "pagada" | "cancelada";
  origen?: string | null;
  vence_el?: string | null;
}

export interface ChannelStatus {
  codiLive: boolean;
  cfdiFacturapi: boolean;
  claudeIa: boolean;
  vozVapi: boolean;
  mensajeriaTwilio: boolean;
}

interface CuotaDetalle {
  numero: number;
  montoCentavos: number;
  venceEl: string;
  esHoy: boolean;
  fechaTexto: string;
  abonadoCentavos: number;
  pendienteCentavos: number;
  pagada: boolean;
}

interface AbonoDetalle {
  cobroId: string;
  metodo: string;
  numRef: string;
  montoCentavos: number;
  codiQrId: string | null;
  peyTransactionId: string | null;
  pagadoEl: string | null;
  factura: {
    uuidCfdi: string | null;
    receptorRfc: string | null;
    timbradoEl: string | null;
    pdfUrl: string;
    xmlUrl: string;
  } | null;
  merkle: {
    root: string;
    algorithm: string;
  };
}

interface SeguimientoItem {
  id: string;
  tipo: "callback" | "cuota";
  canal: "voz" | "whatsapp";
  fechaIso: string;
  fechaTexto: string;
  motivo: string | null;
  estatus: "pendiente" | "ejecutado" | "cancelado" | "error";
  resultado: string | null;
}

interface DetalleResponse {
  ok: boolean;
  saldoCentavos: number;
  plan: {
    id: string;
    parcialidades: number;
    montoParcialCentavos: number;
    acordadoEl: string;
  } | null;
  calendario: CuotaDetalle[];
  siguienteCuota: CuotaDetalle | null;
  abonos: AbonoDetalle[];
  frecuenciaTexto?: string;
  seguimientos?: SeguimientoItem[];
}

interface CronReport {
  ok: boolean;
  dryRun: boolean;
  fechaHoy: string;
  resumen: {
    callbacksVencidos: number;
    callbacksProximos: number;
    cuotasVencidasHoy: number;
    cuotasFuturas: number;
    accionesEjecutadas: number;
  };
  acciones: Array<{
    tipo: string;
    clienteNombre: string;
    canal: string;
    detalle: string;
    estatus: string;
  }>;
  proximosCallbacks: Array<{
    id: string;
    clienteNombre: string;
    canal: string;
    fechaIso: string;
    fechaTexto: string;
    motivo: string | null;
    vencido: boolean;
  }>;
  proximasCuotas: Array<{
    cuentaId: string;
    clienteNombre: string;
    cuotaNumero: number;
    totalCuotas: number;
    montoCentavos: number;
    venceEl: string;
    fechaTexto: string;
    vencida: boolean;
  }>;
}

interface ChatItem {
  role: "user" | "bot";
  text: string;
  badge?: string;
}

interface CobroActivo {
  cobroId: string;
  chargeId: string;
  metodo: "qr" | "pn" | "enlace";
  numRef: string;
  montoCentavos: number;
  qrDataUrl: string | null;
  codiId: string | null;
  paymentUrl: string | null;
  smsEnviado?: boolean;
}

const mxn = (centavos: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(centavos / 100);

const TARJETA_FEE_RATE = 0.04176;

const REGIMENES_SAT = [
  { code: "601", label: "601 — General de Ley Personas Morales" },
  { code: "612", label: "612 — Personas Físicas con Actividades Empresariales" },
  { code: "626", label: "626 — Régimen Simplificado de Confianza (RESICO)" },
  { code: "616", label: "616 — Sin obligaciones fiscales" },
];

export default function DemoClient({
  initialCuentas,
  initialFacturasCount,
  initialPolitica,
  channels,
  configured,
  pilotoSlot,
}: {
  initialCuentas: Cuenta[];
  initialFacturasCount: number;
  initialPolitica: PoliticaCobranza;
  channels: ChannelStatus;
  configured: boolean;
  pilotoSlot?: ReactNode;
}) {
  const [cuentas, setCuentas] = useState<Cuenta[]>(initialCuentas);
  const [facturasCount, setFacturasCount] = useState<number>(initialFacturasCount);
  const [activeId, setActiveId] = useState<string | null>(initialCuentas[0]?.id ?? null);

  // Política configurable + motor autónomo
  const [showPoliticaPanel, setShowPoliticaPanel] = useState(false);
  const [politica, setPolitica] = useState<PoliticaCobranza>(initialPolitica);
  const [politicaForm, setPoliticaForm] = useState({
    maxParcialidades: String(initialPolitica.maxParcialidades),
    minPrimerPagoPct: String(Math.round(initialPolitica.minPrimerPago * 100)),
    maxDescuentoPct: String(Math.round(initialPolitica.maxDescuentoProntoPago * 100)),
    diasEntrePagos: String(initialPolitica.diasEntrePagos),
    autoEscalarVoz: initialPolitica.autoEscalarVoz,
  });
  const [politicaStatus, setPoliticaStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({
    loading: false,
  });
  const [cronState, setCronState] = useState<{ loading: boolean; report?: CronReport; err?: string }>({
    loading: false,
  });

  // Agendar llamada / seguimiento en expediente
  const [showAgendarForm, setShowAgendarForm] = useState(false);
  const [agendarForm, setAgendarForm] = useState({
    dias: "15",
    canal: "voz" as "voz" | "whatsapp",
    motivo: "Cliente pidió llamar en 15 días",
  });
  const [agendarStatus, setAgendarStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({
    loading: false,
  });

  // Expediente completo de la cuenta seleccionada (saldo + calendario + abonos/CFDIs)
  const [detalle, setDetalle] = useState<DetalleResponse | null>(null);
  const [detalleLoading, setDetalleLoading] = useState(false);
  const [verificadoMap, setVerificadoMap] = useState<Record<string, boolean>>({});

  // Panel derecho: pestañas limpias y monto elegido (cuota o saldo total)
  const [rightTab, setRightTab] = useState<"cobro" | "voz" | "ia">("cobro");
  const [metodo, setMetodo] = useState<"qr" | "pn" | "enlace">("qr");
  const [montoElegidoCentavos, setMontoElegidoCentavos] = useState<number | null>(null);
  const [payerPhone, setPayerPhone] = useState("");
  const [usarRfc, setUsarRfc] = useState(false);
  const [rfc, setRfc] = useState({ tax_id: "", legal_name: "", tax_system: "612", zip: "" });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cobroActivo, setCobroActivo] = useState<CobroActivo | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Recordatorio WhatsApp/SMS en 1 clic
  const [waState, setWaState] = useState<{ loading: boolean; ok?: string; err?: string }>({
    loading: false,
  });

  // Agenda: alta manual de deudores + Sheet + Demo rápida
  const [showAgendaForm, setShowAgendaForm] = useState(false);
  const [agendaForm, setAgendaForm] = useState({
    clienteNombre: "",
    telefono: "",
    concepto: "",
    montoPesos: "1.00",
  });
  const [agendaStatus, setAgendaStatus] = useState<{ loading: boolean; err?: string }>({ loading: false });

  const [creatingDemo, setCreatingDemo] = useState(false);
  const [showSheetBox, setShowSheetBox] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetStatus, setSheetStatus] = useState<{ loading: boolean; msg?: string; err?: string }>({
    loading: false,
  });

  // Simulador Chat IA (web)
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatItem[]>([]);
  const [chatLoading, setChatLoading] = useState(false);

  // Voz IA (Vapi)
  const [vapiPhone, setVapiPhone] = useState("");
  const [vapiResult, setVapiResult] = useState<{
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
  }>({ phase: "idle" });

  const activeCuenta = useMemo(
    () => cuentas.find((c) => c.id === activeId) ?? null,
    [cuentas, activeId],
  );

  const saldoCuentaActiva = useMemo(() => {
    if (!activeCuenta) return 0;
    if (detalle && detalle.ok) return detalle.saldoCentavos;
    return Math.max(0, Number(activeCuenta.monto_centavos) - Number(activeCuenta.pagado_centavos ?? 0));
  }, [activeCuenta, detalle]);

  const montoACobrar = useMemo(() => {
    if (saldoCuentaActiva <= 0) return 0;
    if (montoElegidoCentavos && montoElegidoCentavos > 0) {
      return Math.min(saldoCuentaActiva, montoElegidoCentavos);
    }
    if (detalle?.siguienteCuota) {
      return Math.min(saldoCuentaActiva, detalle.siguienteCuota.pendienteCentavos);
    }
    return saldoCuentaActiva;
  }, [saldoCuentaActiva, montoElegidoCentavos, detalle]);

  const kpis = useMemo(() => {
    const porCobrarCentavos = cuentas
      .filter((c) => c.estatus === "vencida" || c.estatus === "en_cobro")
      .reduce((acc, c) => acc + Math.max(0, Number(c.monto_centavos) - Number(c.pagado_centavos ?? 0)), 0);
    const pagadas = cuentas.filter((c) => c.estatus === "pagada");
    const recuperadoCentavos = cuentas.reduce(
      (acc, c) => acc + (c.estatus === "pagada" ? Number(c.monto_centavos) : Number(c.pagado_centavos ?? 0)),
      0,
    );
    const ahorroRealCentavos = Math.round(recuperadoCentavos * TARJETA_FEE_RATE);
    const ahorroProyectadoCentavos = Math.round(porCobrarCentavos * TARJETA_FEE_RATE);
    return {
      porCobrarCentavos,
      recuperadoCentavos,
      pagadasCount: pagadas.length,
      ahorroRealCentavos,
      ahorroProyectadoCentavos,
    };
  }, [cuentas]);

  const cargarDetalle = useCallback(async (cuentaId: string) => {
    setDetalleLoading(true);
    try {
      const res = await fetch(`/api/cuentas/${cuentaId}/detalle`);
      const data = (await res.json()) as DetalleResponse;
      if (res.ok && data.ok) {
        setDetalle(data);
        setFacturasCount((prev) => Math.max(prev, data.abonos.filter((a) => a.factura).length));
      }
    } finally {
      setDetalleLoading(false);
    }
  }, []);

  // Al cambiar la cuenta seleccionada, reinicia formulario temporal y carga su expediente.
  useEffect(() => {
    setError(null);
    setCobroActivo(null);
    setChatHistory([]);
    setMontoElegidoCentavos(null);
    setWaState({ loading: false });
    setVapiResult({ phase: "idle" });
    setVerificadoMap({});
    if (!activeId) {
      setDetalle(null);
      return;
    }
    const c = cuentas.find((x) => x.id === activeId);
    const tel10 = (c?.cliente_tel ?? "").replace(/^\+52/, "");
    setVapiPhone(tel10);
    setPayerPhone(tel10);
    void cargarDetalle(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Supabase Realtime: actualiza lista de cuentas, saldo y expediente en vivo.
  useEffect(() => {
    if (!configured) return;
    const sb = supabaseBrowser();
    const channel = sb
      .channel("cuentas-demo")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "cuentas_por_cobrar" },
        (payload) => {
          const row = payload.new as Cuenta;
          setCuentas((prev) =>
            prev.map((c) =>
              c.id === row.id
                ? { ...c, estatus: row.estatus, monto_centavos: row.monto_centavos, pagado_centavos: row.pagado_centavos }
                : c,
            ),
          );
          if (row.id === activeId) {
            if (row.estatus === "en_cobro") {
              setVapiResult((prev) =>
                prev.phase === "in_call" ? { ...prev, phase: "cobro_enviado" } : prev,
              );
            }
            void cargarDetalle(row.id);
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "cuentas_por_cobrar" },
        (payload) => {
          const row = payload.new as Cuenta;
          setCuentas((prev) => (prev.some((c) => c.id === row.id) ? prev : [row, ...prev]));
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "cobros" },
        (payload) => {
          const row = payload.new as {
            id: string;
            cuenta_id: string;
            pey_charge_id?: string | null;
            num_ref: string;
            metodo: "qr" | "pn" | "enlace";
            monto_centavos: number;
            qr_payload?: string | null;
            payment_url?: string | null;
          };
          if (row.cuenta_id !== activeId) return;
          setVapiResult((prev) =>
            prev.phase === "in_call" || prev.phase === "cobro_enviado"
              ? {
                  ...prev,
                  phase: "cobro_enviado",
                  cobroLive: {
                    cobroId: row.id,
                    metodo: row.metodo,
                    montoCentavos: Number(row.monto_centavos),
                    numRef: row.num_ref,
                    paymentUrl: row.payment_url ?? null,
                  },
                }
              : prev,
          );
          void renderCobroVisual(
            {
              cobroId: row.id,
              chargeId: row.pey_charge_id ?? row.id,
              metodo: row.metodo,
              numRef: row.num_ref,
              montoCentavos: Number(row.monto_centavos),
              qrPayload: row.qr_payload ?? null,
              paymentUrl: row.payment_url ?? null,
            },
            Number(row.monto_centavos),
          );
          void cargarDetalle(row.cuenta_id);
        },
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [configured, activeId, cargarDetalle]);

  function buildReceptorPayload() {
    if (!usarRfc) return undefined;
    if (!rfc.tax_id.trim() || !rfc.legal_name.trim() || !rfc.zip.trim()) {
      throw new Error("Completa RFC, Razón Social y Código Postal (5 dígitos) o desactiva el switch.");
    }
    return {
      tax_id: rfc.tax_id.trim().toUpperCase(),
      legal_name: rfc.legal_name.trim(),
      tax_system: rfc.tax_system,
      zip: rfc.zip.trim(),
    };
  }

  async function renderCobroVisual(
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
    },
    fallbackMontoCentavos: number,
  ) {
    const qrDataUrl = data.qrPayload
      ? await QRCode.toDataURL(data.qrPayload, { margin: 1, width: 220 })
      : null;
    setCobroActivo({
      cobroId: data.cobroId ?? data.id ?? "",
      chargeId: data.chargeId,
      metodo: data.metodo,
      numRef: data.numRef,
      montoCentavos: data.montoCentavos ?? fallbackMontoCentavos,
      qrDataUrl,
      codiId: data.codiId ?? null,
      paymentUrl: data.paymentUrl ?? null,
      smsEnviado: data.smsEnviado ?? false,
    });
  }

  async function generarCobro(montoOverride?: number) {
    if (!activeCuenta) return;
    const montoFinal = montoOverride ?? montoACobrar;
    if (montoFinal <= 0) return;

    setLoading(true);
    setError(null);
    setCobroActivo(null);

    try {
      const cleanPhone = payerPhone.replace(/\D/g, "");
      if (metodo === "pn" && !/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Para Push CoDi ingresa un teléfono de 10 dígitos.");
      }
      const receptor = buildReceptorPayload();

      const res = await fetch("/api/cobros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          metodo,
          montoCentavos: montoFinal,
          ...(metodo === "pn" ? { payerPhone: cleanPhone } : {}),
          ...(receptor ? { receptor } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo generar el cobro");

      await renderCobroVisual(data, montoFinal);
      setCuentas((prev) =>
        prev.map((c) => (c.id === activeCuenta.id ? { ...c, estatus: "en_cobro" } : c)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error generando cobro");
    } finally {
      setLoading(false);
    }
  }

  async function registrarDeudor() {
    setAgendaStatus({ loading: true });
    try {
      const res = await fetch("/api/cuentas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteNombre: agendaForm.clienteNombre.trim(),
          telefono: agendaForm.telefono.trim(),
          concepto: agendaForm.concepto.trim(),
          montoPesos: Number(agendaForm.montoPesos),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo guardar el deudor");
      const nueva = data.cuenta as Cuenta;
      setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
      setActiveId(nueva.id);
      setAgendaForm({ clienteNombre: "", telefono: "", concepto: "", montoPesos: "1.00" });
      setShowAgendaForm(false);
      setAgendaStatus({ loading: false });
    } catch (e) {
      setAgendaStatus({ loading: false, err: e instanceof Error ? e.message : "Error guardando" });
    }
  }

  async function crearCuentaDemo() {
    setCreatingDemo(true);
    setError(null);
    try {
      const res = await fetch("/api/cuentas/demo", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "No se pudo crear la cuenta demo");
      const nueva = data.cuenta as Cuenta;
      setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
      setActiveId(nueva.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error creando cuenta demo");
    } finally {
      setCreatingDemo(false);
    }
  }

  async function sincronizarCartera(useDemoSheet: boolean) {
    setSheetStatus({ loading: true });
    try {
      const res = await fetch("/api/cartera/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(useDemoSheet ? { useDemoSheet: true } : { sheetUrl: sheetUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error sincronizando");
      const nuevas = (data.cuentas ?? []) as Cuenta[];
      if (nuevas.length) {
        setCuentas((prev) => {
          const ids = new Set(prev.map((c) => c.id));
          return [...nuevas.filter((n) => !ids.has(n.id)), ...prev];
        });
        setActiveId(nuevas[0].id);
      }
      setSheetStatus({
        loading: false,
        msg: `Importadas ${data.importedCount} cuentas (${data.skippedCount} duplicadas omitidas).`,
      });
    } catch (e) {
      setSheetStatus({
        loading: false,
        err: e instanceof Error ? e.message : "Error sincronizando cartera",
      });
    }
  }

  async function guardarPolitica() {
    setPoliticaStatus({ loading: true });
    try {
      const res = await fetch("/api/politica", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxParcialidades: Math.min(12, Math.max(1, Math.round(Number(politicaForm.maxParcialidades) || 6))),
          minPrimerPago: Math.min(1, Math.max(0.1, (Number(politicaForm.minPrimerPagoPct) || 30) / 100)),
          maxDescuentoProntoPago: Math.min(0.25, Math.max(0, (Number(politicaForm.maxDescuentoPct) || 0) / 100)),
          diasEntrePagos: Math.min(60, Math.max(1, Math.round(Number(politicaForm.diasEntrePagos) || 14))),
          autoEscalarVoz: politicaForm.autoEscalarVoz,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo guardar la política");
      const next = data.politica as PoliticaCobranza;
      setPolitica(next);
      setPoliticaForm({
        maxParcialidades: String(next.maxParcialidades),
        minPrimerPagoPct: String(Math.round(next.minPrimerPago * 100)),
        maxDescuentoPct: String(Math.round(next.maxDescuentoProntoPago * 100)),
        diasEntrePagos: String(next.diasEntrePagos),
        autoEscalarVoz: next.autoEscalarVoz,
      });
      setPoliticaStatus({ loading: false, ok: "Política guardada y aplicada en vivo a Voz IA, WhatsApp y calendario." });
      if (activeId) void cargarDetalle(activeId);
    } catch (e) {
      setPoliticaStatus({ loading: false, err: e instanceof Error ? e.message : "Error guardando política" });
    }
  }

  async function correrCron(dryRun: boolean, seguimientoId?: string) {
    setCronState({ loading: true });
    try {
      const res = await fetch("/api/cron/cobros-programados", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun, ...(seguimientoId ? { seguimientoId } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error ejecutando ciclo autónomo");
      setCronState({ loading: false, report: data as CronReport });
      if (!dryRun && activeId) void cargarDetalle(activeId);
    } catch (e) {
      setCronState({ loading: false, err: e instanceof Error ? e.message : "Error de cron" });
    }
  }

  async function agendarSeguimiento() {
    if (!activeCuenta) return;
    setAgendarStatus({ loading: true });
    try {
      const res = await fetch("/api/seguimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          dias: Math.min(90, Math.max(1, Math.round(Number(agendarForm.dias) || 15))),
          canal: agendarForm.canal,
          motivo: agendarForm.motivo.trim() || "Seguimiento agendado desde tablero",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo agendar");
      setAgendarStatus({
        loading: false,
        ok: `Agendado para el ${data.seguimiento?.fechaTexto} (${data.seguimiento?.fechaIso}).`,
      });
      setShowAgendarForm(false);
      void cargarDetalle(activeCuenta.id);
    } catch (e) {
      setAgendarStatus({ loading: false, err: e instanceof Error ? e.message : "Error agendando" });
    }
  }

  async function cancelarSeguimiento(seguimientoId: string) {
    await fetch("/api/seguimientos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seguimientoId, estatus: "cancelado" }),
    });
    if (activeCuenta) void cargarDetalle(activeCuenta.id);
  }

  async function enviarRecordatorioWhatsApp(montoOverride?: number, nota?: string) {
    if (!activeCuenta) return;
    setWaState({ loading: true });
    try {
      const res = await fetch(`/api/cuentas/${activeCuenta.id}/recordar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          montoCentavos: montoOverride ?? montoACobrar,
          ...(vapiPhone.trim() ? { telefono: vapiPhone.trim() } : {}),
          ...(nota ? { nota } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo enviar el recordatorio");
      setWaState({
        loading: false,
        ok: data.okEnvio
          ? `Cobro CoDi y enlace enviados vía ${data.canal === "whatsapp" ? "WhatsApp" : "SMS"} (Ref. #${data.cobro?.numRef}).`
          : `Cobro generado (Ref. #${data.cobro?.numRef}). ${data.aviso ?? ""}`,
      });
      if (data.cobro) {
        await renderCobroVisual(data.cobro, data.cobro.montoCentavos);
      }
    } catch (e) {
      setWaState({ loading: false, err: e instanceof Error ? e.message : "Error enviando mensaje" });
    }
  }

  async function enviarNegociacion(textoOverride?: string) {
    if (!activeCuenta) return;
    const msg = (textoOverride ?? chatInput).trim();
    if (!msg) return;

    setChatLoading(true);
    setError(null);
    setChatHistory((prev) => [...prev, { role: "user", text: msg }]);
    if (!textoOverride) setChatInput("");

    try {
      const cleanPhone = payerPhone.replace(/\D/g, "");
      if (metodo === "pn" && !/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Para Push CoDi ingresa primero un teléfono de 10 dígitos.");
      }
      const receptor = buildReceptorPayload();

      const res = await fetch("/api/cobranza", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          mensaje: msg,
          metodo,
          ...(metodo === "pn" ? { payerPhone: cleanPhone } : {}),
          ...(receptor ? { receptor } : {}),
          generarCobro: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error en Cerebro de Cobranza");

      setChatHistory((prev) => [
        ...prev,
        {
          role: "bot",
          text: data.mensajeAgente ?? data.resultado?.resumen ?? "Propuesta procesada.",
          badge: `${data.resultado?.politica ?? "ia"} · ${data.motor}`,
        },
      ]);

      if (data.cobro) {
        await renderCobroVisual({ ...data.cobro, smsEnviado: Boolean(data.smsEnviado) }, data.cobro.montoCentavos);
        setCuentas((prev) =>
          prev.map((c) => (c.id === activeCuenta.id ? { ...c, estatus: "en_cobro" } : c)),
        );
        void cargarDetalle(activeCuenta.id);
      } else if (data.seguimiento) {
        void cargarDetalle(activeCuenta.id);
      }
    } catch (e) {
      setChatHistory((prev) => [
        ...prev,
        { role: "bot", text: `Error: ${e instanceof Error ? e.message : "no se pudo negociar"}` },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  const vapiPhonePreview = useMemo(() => {
    const digits = vapiPhone.replace(/\D/g, "");
    const local10 =
      digits.length === 10
        ? digits
        : digits.length === 12 && digits.startsWith("52")
          ? digits.slice(2)
          : digits.length === 13 && digits.startsWith("521")
            ? digits.slice(3)
            : null;
    return local10 ? { e164: `+52${local10}`, local10 } : null;
  }, [vapiPhone]);

  async function lanzarVapi() {
    if (!activeCuenta) return;
    setRightTab("voz");
    setVapiResult({ phase: "dialing" });
    try {
      const res = await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          telefono: vapiPhone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo preparar la llamada");
      setVapiResult({
        phase: data.mode === "live" ? "in_call" : "dry_run",
        callId: data.callId ?? null,
        mode: data.mode,
        msg: data.mensaje,
        script: data.script,
      });
    } catch (e) {
      setVapiResult({
        phase: "error",
        err: e instanceof Error ? e.message : "Error Vapi",
      });
    }
  }

  async function verificarMerkleAbono(abono: AbonoDetalle) {
    if (!activeCuenta) return;
    const res = await fetch(
      `/api/cuentas/${activeCuenta.id}/recibo?cobroId=${abono.cobroId}&verify=${encodeURIComponent(abono.merkle.root)}`,
    );
    const data = await res.json();
    if (res.ok && typeof data.verificado === "boolean") {
      setVerificadoMap((prev) => ({ ...prev, [abono.cobroId]: data.verificado }));
    }
  }

  return (
    <div>
      {/* ── Barra ejecutiva superior ── */}
      <div className="channel-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Link href="/" className="nav-brand" style={{ fontSize: 16 }}>
            <SaldadoLogo size={24} />
            <span>Saldado</span>
          </Link>
          <span style={{ color: "var(--border)", fontSize: 14 }}>|</span>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Taller Mecánico Torres</span>
        </div>
        <div className="channel-list">
          <span className="channel-pill">
            <span className={`dot ${channels.codiLive ? "dot-on" : "dot-standby"}`} />
            CoDi Live {channels.codiLive ? "Activo" : "Pendiente"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.cfdiFacturapi ? "dot-on" : "dot-standby"}`} />
            CFDI 4.0
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.claudeIa ? "dot-on" : "dot-standby"}`} />
            Claude IA {channels.claudeIa ? "Live" : "Determinista"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.vozVapi ? "dot-on" : "dot-standby"}`} />
            Voz Vapi {channels.vozVapi ? "Live" : "Standby"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.mensajeriaTwilio ? "dot-on" : "dot-standby"}`} />
            WhatsApp / SMS {channels.mensajeriaTwilio ? "Live" : "Opcional"}
          </span>
        </div>
      </div>

      {/* ── KPIs CFO ── */}
      <header className="kpi-bar">
        <div className="kpi-card">
          <div className="kpi-label">Saldo por cobrar</div>
          <div className="kpi-value">{mxn(kpis.porCobrarCentavos)}</div>
          <div className="kpi-sub">
            {cuentas.filter((c) => c.estatus === "vencida" || c.estatus === "en_cobro").length} cuentas con saldo
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recuperado en vivo</div>
          <div className="kpi-value" style={{ color: "var(--ok)" }}>{mxn(kpis.recuperadoCentavos)}</div>
          <div className="kpi-sub">{kpis.pagadasCount} liquidadas + abonos parciales</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ahorro en comisiones (CoDi 0%)</div>
          <div className="kpi-value" style={{ color: "var(--gold)" }}>
            {mxn(kpis.ahorroRealCentavos + kpis.ahorroProyectadoCentavos)}
          </div>
          <div className="kpi-sub">vs tarjeta 4.176% ({mxn(kpis.ahorroRealCentavos)} ya ahorrado)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">CFDIs 4.0 timbrados</div>
          <div className="kpi-value">{facturasCount}</div>
          <div className="kpi-sub">Por cada liquidación o abono</div>
        </div>
      </header>

      {/* ── Modo Piloto Automático ── */}
      {pilotoSlot}

      {/* ── Política configurable + Motor autónomo ── */}
      <section className="policy-strip">
        <div className="policy-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="eyebrow" style={{ letterSpacing: "0.12em" }}>Política &amp; Cron autónomo</span>
            <span className="channel-pill">
              Hasta {politica.maxParcialidades} pagos {etiquetaFrecuencia(politica.diasEntrePagos)} ·{" "}
              {Math.round(politica.minPrimerPago * 100)}% inicial ·{" "}
              {Math.round(politica.maxDescuentoProntoPago * 100)}% pronto pago · Cron 09:00 CDMX
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowPoliticaPanel((v) => !v)}
          >
            {showPoliticaPanel ? "Ocultar configuración" : "Configurar política / Cron"}
          </button>
        </div>

        {showPoliticaPanel && (
          <div className="policy-grid">
            <div className="receipt-box" style={{ marginTop: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                Política de cobranza (aplica en vivo a Voz IA, WhatsApp y calendario)
              </div>
              <div className="form-grid">
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Máx. parcialidades (1–12)</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={12}
                    value={politicaForm.maxParcialidades}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, maxParcialidades: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>1er pago mínimo (%)</label>
                  <input
                    className="input"
                    type="number"
                    min={10}
                    max={100}
                    value={politicaForm.minPrimerPagoPct}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, minPrimerPagoPct: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Descuento pronto pago (%)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={25}
                    value={politicaForm.maxDescuentoPct}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, maxDescuentoPct: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Frecuencia entre cuotas</label>
                  <select
                    className="select"
                    value={politicaForm.diasEntrePagos}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, diasEntrePagos: e.target.value }))}
                  >
                    <option value="7">Semanal (cada 7 días)</option>
                    <option value="14">Quincenal (cada 14 días)</option>
                    <option value="30">Mensual (cada 30 días)</option>
                  </select>
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 10, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={politicaForm.autoEscalarVoz}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, autoEscalarVoz: e.target.checked }))}
                />
                Escalar automáticamente a llamada de Voz IA si una cuota vence sin liquidar
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={politicaStatus.loading}
                  onClick={guardarPolitica}
                >
                  {politicaStatus.loading ? "Guardando…" : "Guardar política"}
                </button>
                {politicaStatus.ok && (
                  <span style={{ fontSize: 12, color: "var(--ok)" }}>{politicaStatus.ok}</span>
                )}
                {politicaStatus.err && (
                  <span style={{ fontSize: 12, color: "var(--danger)" }}>{politicaStatus.err}</span>
                )}
              </div>
            </div>

            <div className="receipt-box" style={{ marginTop: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>Motor autónomo (cuotas 2..N + reagendamientos)</span>
                <span className="badge badge-vigente">Cron diario activo</span>
              </div>
              <p className="hint" style={{ fontSize: 12, marginTop: 0, marginBottom: 10 }}>
                Vercel Cron revisa todos los días (09:00 CDMX) promesas vencidas y cuotas futuras 2..N para emitir CoDi, enviar WhatsApp o llamar por Vapi sin supervisión.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={cronState.loading}
                  onClick={() => correrCron(true)}
                >
                  {cronState.loading ? "Analizando…" : "Simular barrido ahora"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={cronState.loading}
                  onClick={() => correrCron(false)}
                >
                  Ejecutar vencidos ahora
                </button>
              </div>
              {cronState.err && (
                <p className="hint" style={{ color: "var(--danger)", fontSize: 12, marginTop: 8, marginBottom: 0 }}>
                  {cronState.err}
                </p>
              )}
              {cronState.report && (
                <div style={{ marginTop: 10, fontSize: 12 }}>
                  <div className="kv">
                    <span>Modo ({cronState.report.fechaHoy})</span>
                    <strong>{cronState.report.dryRun ? "Simulación (sin cobros)" : "Ejecutado en vivo"}</strong>
                  </div>
                  <div className="kv">
                    <span>Callbacks vencidos / próximos</span>
                    <strong>{cronState.report.resumen.callbacksVencidos} / {cronState.report.resumen.callbacksProximos}</strong>
                  </div>
                  <div className="kv">
                    <span>Cuotas vencidas hoy / futuras agendadas</span>
                    <strong>{cronState.report.resumen.cuotasVencidasHoy} / {cronState.report.resumen.cuotasFuturas}</strong>
                  </div>
                  {cronState.report.acciones.length > 0 && (
                    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                      {cronState.report.acciones.slice(0, 4).map((a, i) => (
                        <div key={i} style={{ color: "var(--muted)", fontSize: 11.5 }}>
                          • <strong>{a.clienteNombre}</strong>: {a.detalle}
                        </div>
                      ))}
                    </div>
                  )}
                  {cronState.report.proximasCuotas.length > 0 && (
                    <div style={{ marginTop: 8, color: "var(--muted)", fontSize: 11.5 }}>
                      Próxima cuota programada:{" "}
                      <strong style={{ color: "var(--text)" }}>
                        {cronState.report.proximasCuotas[0].clienteNombre}
                      </strong>{" "}
                      — Cuota {cronState.report.proximasCuotas[0].cuotaNumero}/
                      {cronState.report.proximasCuotas[0].totalCuotas} (
                      {mxn(cronState.report.proximasCuotas[0].montoCentavos)}) el{" "}
                      {cronState.report.proximasCuotas[0].fechaTexto}.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ── Workspace Split-Screen ── */}
      <div className="split">
        {/* ── Izquierda: Agenda de Deudores ── */}
        <section className="pane pane-left">
          <div className="brand">
            <h1>Agenda de deudores</h1>
            <span>clic en cualquier cuenta para operar</span>
          </div>
          <p className="subtitle">
            Registra clientes morosos, importa desde Google Sheets o selecciona una cuenta para cobrar su saldo o cuota.
          </p>

          <div className="toolbar">
            <button
              className="btn"
              type="button"
              onClick={() => {
                setShowAgendaForm((v) => !v);
                setShowSheetBox(false);
              }}
            >
              <PlusIcon size={15} />
              {showAgendaForm ? "Cerrar agenda" : "Nuevo deudor"}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                setShowSheetBox((v) => !v);
                setShowAgendaForm(false);
              }}
            >
              <UploadIcon size={14} />
              Importar Sheet
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={creatingDemo}
              onClick={crearCuentaDemo}
            >
              {creatingDemo ? "Creando…" : "+ Prueba $1.00"}
            </button>
          </div>

          {/* Formulario rápido de Agenda */}
          {showAgendaForm && (
            <div className="card" style={{ background: "var(--panel-2)", borderColor: "rgba(212,175,55,0.4)" }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                Registrar deudor en agenda
              </div>
              <div className="form-grid" style={{ marginTop: 0 }}>
                <input
                  className="input"
                  placeholder="Nombre del cliente"
                  value={agendaForm.clienteNombre}
                  onChange={(e) => setAgendaForm((p) => ({ ...p, clienteNombre: e.target.value }))}
                />
                <input
                  className="input"
                  type="tel"
                  placeholder="Celular MX (10 dígitos)"
                  value={agendaForm.telefono}
                  onChange={(e) => setAgendaForm((p) => ({ ...p, telefono: e.target.value }))}
                />
                <input
                  className="input"
                  placeholder="Concepto (ej. Servicio frenos)"
                  value={agendaForm.concepto}
                  onChange={(e) => setAgendaForm((p) => ({ ...p, concepto: e.target.value }))}
                />
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Monto MXN"
                  value={agendaForm.montoPesos}
                  onChange={(e) => setAgendaForm((p) => ({ ...p, montoPesos: e.target.value }))}
                />
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button
                  className="btn"
                  type="button"
                  disabled={agendaStatus.loading || !agendaForm.clienteNombre.trim() || !agendaForm.concepto.trim()}
                  onClick={registrarDeudor}
                >
                  {agendaStatus.loading ? "Guardando…" : "Guardar y cobrar"}
                </button>
                {agendaStatus.err && (
                  <span className="hint" style={{ color: "var(--danger)", alignSelf: "center" }}>
                    {agendaStatus.err}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Importar Google Sheet */}
          {showSheetBox && (
            <div className="card" style={{ background: "var(--panel-2)" }}>
              <div className="concepto" style={{ marginBottom: 8 }}>
                Importa cuentas reales desde un Google Sheet público (CSV) o prueba con el Sheet demo:
              </div>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input
                  className="input"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                />
                <button
                  className="btn"
                  type="button"
                  disabled={sheetStatus.loading || !sheetUrl.trim()}
                  onClick={() => sincronizarCartera(false)}
                >
                  Importar
                </button>
              </div>
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                disabled={sheetStatus.loading}
                onClick={() => sincronizarCartera(true)}
              >
                {sheetStatus.loading ? "Sincronizando…" : "Sincronizar Sheet Demo (3 cuentas)"}
              </button>
              {sheetStatus.msg && <p className="hint" style={{ color: "var(--ok)", marginBottom: 0 }}>{sheetStatus.msg}</p>}
              {sheetStatus.err && <p className="hint" style={{ color: "var(--danger)", marginBottom: 0 }}>{sheetStatus.err}</p>}
            </div>
          )}

          {!configured && (
            <div className="card">
              <p className="hint">
                Supabase aún no está configurado. Carga las llaves en <code>.env.local</code>.
              </p>
            </div>
          )}

          {/* Lista limpia de cuentas: clic en toda la tarjeta para seleccionar */}
          {cuentas.map((c) => {
            const isActive = c.id === activeId;
            const abonado = Number(c.pagado_centavos ?? 0);
            const saldo = Math.max(0, Number(c.monto_centavos) - abonado);
            const esParcial = c.estatus !== "pagada" && abonado > 0;
            const pct = Math.min(100, Math.round((abonado / Math.max(1, Number(c.monto_centavos))) * 100));
            return (
              <div
                className={`card ${isActive ? "card-active" : ""}`}
                key={c.id}
                onClick={() => setActiveId(c.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveId(c.id);
                }}
                style={{ cursor: "pointer" }}
              >
                <div className="card-row">
                  <div>
                    <div className="cliente">
                      {c.cliente_nombre}
                      {c.origen && <span className="pill">{c.origen}</span>}
                    </div>
                    <div className="concepto">
                      {c.concepto}
                      {c.cliente_tel ? ` · ${c.cliente_tel}` : ""}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="monto">{mxn(esParcial ? saldo : c.monto_centavos)}</div>
                    <span className={`badge badge-${esParcial ? "parcial" : c.estatus}`}>
                      {esParcial ? "parcial" : c.estatus}
                    </span>
                  </div>
                </div>

                {esParcial && (
                  <div style={{ marginTop: 8 }}>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="hint" style={{ margin: "5px 0 0", fontSize: 11.5 }}>
                      Abonado <strong style={{ color: "var(--ok)" }}>{mxn(abonado)}</strong> de {mxn(c.monto_centavos)} · saldo{" "}
                      <strong style={{ color: "var(--warn)" }}>{mxn(saldo)}</strong>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* ── Derecha: Expediente de la cuenta seleccionada ── */}
        <section className="pane pane-right">
          <div className="pay-box">
            {!activeCuenta && (
              <p className="hint">Selecciona una cuenta de la agenda para ver su saldo, cuotas y acciones.</p>
            )}

            {activeCuenta && (
              <>
                {/* Encabezado del expediente */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
                  <div>
                    <div className="eyebrow">Expediente de cobranza</div>
                    <h2 style={{ margin: "4px 0 2px", fontSize: 21 }}>{activeCuenta.cliente_nombre}</h2>
                    <div className="concepto">
                      {activeCuenta.concepto}
                      {activeCuenta.cliente_tel ? ` · ${activeCuenta.cliente_tel}` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={() => setShowAgendarForm((v) => !v)}
                    >
                      <CalendarIcon size={13} />
                      {showAgendarForm ? "Cerrar cita" : "+ Agendar llamada"}
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={() => cargarDetalle(activeCuenta.id)}
                      title="Actualizar expediente"
                    >
                      <RefreshIcon size={13} />
                      Actualizar
                    </button>
                  </div>
                </div>

                {/* Resumen Total / Abonado / Saldo pendiente */}
                <div className="summary-grid">
                  <div className="summary-cell">
                    <span>Total cuenta</span>
                    <strong>{mxn(activeCuenta.monto_centavos)}</strong>
                  </div>
                  <div className="summary-cell">
                    <span>Abonado</span>
                    <strong style={{ color: "var(--ok)" }}>
                      {mxn(detalle?.ok ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos : Number(activeCuenta.pagado_centavos ?? 0))}
                    </strong>
                  </div>
                  <div className="summary-cell">
                    <span>Saldo pendiente</span>
                    <strong style={{ color: saldoCuentaActiva === 0 ? "var(--ok)" : "var(--gold)" }}>
                      {mxn(saldoCuentaActiva)}
                    </strong>
                  </div>
                </div>

                {detalleLoading && !detalle && (
                  <p className="hint">Cargando plan de pagos y comprobantes…</p>
                )}

                {/* Seguimientos programados (callbacks reagendados) */}
                {(showAgendarForm || (detalle?.seguimientos && detalle.seguimientos.length > 0) || agendarStatus.ok) && (
                  <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 13 }}>
                        Seguimientos y llamadas programadas
                      </span>
                      {agendarStatus.ok && (
                        <span style={{ fontSize: 11.5, color: "var(--ok)" }}>{agendarStatus.ok}</span>
                      )}
                    </div>

                    {showAgendarForm && (
                      <div className="form-grid" style={{ marginBottom: 10 }}>
                        <div>
                          <label className="hint" style={{ fontSize: 11 }}>En cuántos días (1–90)</label>
                          <input
                            className="input"
                            type="number"
                            min={1}
                            max={90}
                            value={agendarForm.dias}
                            onChange={(e) => setAgendarForm((p) => ({ ...p, dias: e.target.value }))}
                          />
                        </div>
                        <div>
                          <label className="hint" style={{ fontSize: 11 }}>Canal</label>
                          <select
                            className="select"
                            value={agendarForm.canal}
                            onChange={(e) =>
                              setAgendarForm((p) => ({ ...p, canal: e.target.value as "voz" | "whatsapp" }))
                            }
                          >
                            <option value="voz">Llamada Voz IA (Vapi)</option>
                            <option value="whatsapp">WhatsApp / SMS + CoDi</option>
                          </select>
                        </div>
                        <input
                          className="input"
                          style={{ gridColumn: "1 / -1" }}
                          placeholder="Motivo (ej. Cliente pide llamar en 15 días)"
                          value={agendarForm.motivo}
                          onChange={(e) => setAgendarForm((p) => ({ ...p, motivo: e.target.value }))}
                        />
                        <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center" }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={agendarStatus.loading}
                            onClick={agendarSeguimiento}
                          >
                            {agendarStatus.loading ? "Agendando…" : "Guardar seguimiento"}
                          </button>
                          {agendarStatus.err && (
                            <span style={{ fontSize: 11.5, color: "var(--danger)" }}>{agendarStatus.err}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {detalle?.seguimientos && detalle.seguimientos.length > 0 && (
                      <div className="installment-list" style={{ marginTop: 4 }}>
                        {detalle.seguimientos.slice(0, 5).map((s) => (
                          <div key={s.id} className="installment-row">
                            <div>
                              <div style={{ fontWeight: 600 }}>
                                {s.fechaTexto} ({s.fechaIso}) · {s.canal === "voz" ? "Voz IA" : "WhatsApp"}
                              </div>
                              <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                                {s.motivo ?? "Seguimiento programado"}
                                {s.resultado ? ` · ${s.resultado}` : ""}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span
                                className={`badge ${
                                  s.estatus === "ejecutado"
                                    ? "badge-pagada"
                                    : s.estatus === "pendiente"
                                      ? "badge-vigente"
                                      : "badge-cancelada"
                                }`}
                              >
                                {s.estatus}
                              </span>
                              {s.estatus === "pendiente" && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    disabled={cronState.loading}
                                    onClick={() => correrCron(false, s.id)}
                                  >
                                    Ejecutar ahora
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => cancelarSeguimiento(s.id)}
                                  >
                                    Cancelar
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Calendario de parcialidades acordado por la IA */}
                {detalle && detalle.calendario.length > 0 && (
                  <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                      <CalendarIcon size={16} />
                      <span>
                        Plan de pagos acordado ({detalle.plan?.parcialidades} cuotas{" "}
                        {detalle.frecuenciaTexto ?? "quincenales"})
                      </span>
                    </div>
                    <div className="installment-list">
                      {detalle.calendario.map((cuota) => (
                        <div
                          key={cuota.numero}
                          className={`installment-row ${cuota.pagada ? "installment-paid" : "installment-pending"}`}
                        >
                          <div>
                            <div style={{ fontWeight: 600 }}>
                              Cuota {cuota.numero} · {cuota.esHoy ? "Hoy" : cuota.fechaTexto}
                              {!cuota.pagada && !cuota.esHoy && (
                                <span className="pill" style={{ marginLeft: 8 }}>Autocobro en fecha</span>
                              )}
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                              {cuota.pagada
                                ? `Liquidada (${mxn(cuota.montoCentavos)})`
                                : cuota.abonadoCentavos > 0
                                  ? `Abonado ${mxn(cuota.abonadoCentavos)} · pendiente ${mxn(cuota.pendienteCentavos)}`
                                  : `Vence ${cuota.venceEl}`}
                            </div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <strong className="tabular">{mxn(cuota.pagada ? cuota.montoCentavos : cuota.pendienteCentavos)}</strong>
                            {cuota.pagada ? (
                              <span className="badge badge-pagada">Pagada</span>
                            ) : (
                              saldoCuentaActiva > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => {
                                    setMontoElegidoCentavos(cuota.pendienteCentavos);
                                    setRightTab("cobro");
                                  }}
                                >
                                  Cobrar cuota
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Si todavía hay saldo pendiente: acciones rápidas 1-clic + Cobro / Voz / Chat */}
                {saldoCuentaActiva > 0 ? (
                  <>
                    {/* Selector de monto a cobrar */}
                    <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12, padding: "11px 14px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <div style={{ fontSize: 12.5 }}>
                          Monto activo para cobro:{" "}
                          <strong style={{ color: "var(--gold)", fontSize: 15 }}>{mxn(montoACobrar)}</strong>
                        </div>
                        {montoACobrar !== saldoCuentaActiva && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setMontoElegidoCentavos(saldoCuentaActiva)}
                          >
                            Cobrar saldo total ({mxn(saldoCuentaActiva)})
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Acciones directas 1-clic (Llamar Vapi / Enviar WhatsApp) */}
                    <div className="quick-actions">
                      <button
                        className="btn"
                        type="button"
                        disabled={vapiResult.phase === "dialing" || !vapiPhonePreview}
                        onClick={lanzarVapi}
                      >
                        <PhoneIcon size={15} />
                        {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar con Voz IA"}
                      </button>
                      <button
                        className="btn btn-secondary"
                        type="button"
                        disabled={waState.loading || !vapiPhonePreview}
                        onClick={() => enviarRecordatorioWhatsApp(montoACobrar)}
                      >
                        <MessageIcon size={15} />
                        {waState.loading ? "Enviando…" : "Enviar WhatsApp / SMS"}
                      </button>
                    </div>

                    {waState.ok && (
                      <p className="hint" style={{ color: "var(--ok)", marginTop: 0, marginBottom: 10 }}>
                        {waState.ok}
                      </p>
                    )}
                    {waState.err && (
                      <p className="hint" style={{ color: "var(--danger)", marginTop: 0, marginBottom: 10 }}>
                        {waState.err}
                      </p>
                    )}

                    {/* Pestañas de operación */}
                    <div className="tabs">
                      <button
                        className={`tab ${rightTab === "cobro" ? "tab-active" : ""}`}
                        type="button"
                        onClick={() => setRightTab("cobro")}
                      >
                        Cobrar CoDi
                      </button>
                      <button
                        className={`tab ${rightTab === "voz" ? "tab-active" : ""}`}
                        type="button"
                        onClick={() => setRightTab("voz")}
                      >
                        Voz IA (Vapi)
                      </button>
                      <button
                        className={`tab ${rightTab === "ia" ? "tab-active" : ""}`}
                        type="button"
                        onClick={() => setRightTab("ia")}
                      >
                        Simulador Chat IA
                      </button>
                    </div>

                    {rightTab === "cobro" && (
                      <div className="receipt-box" style={{ marginTop: 0 }}>
                        <div className="tabs" style={{ marginBottom: 8 }}>
                          {(
                            [
                              { id: "qr", label: "QR CoDi" },
                              { id: "pn", label: "Push CoDi (10 díg.)" },
                              { id: "enlace", label: "Enlace de pago" },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className={`tab ${metodo === m.id ? "tab-active" : ""}`}
                              onClick={() => setMetodo(m.id)}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {metodo === "pn" && (
                          <input
                            className="input"
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="Teléfono celular a 10 dígitos para Push CoDi"
                            value={payerPhone}
                            onChange={(e) => setPayerPhone(e.target.value)}
                            style={{ marginBottom: 8 }}
                          />
                        )}

                        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={usarRfc}
                            onChange={(e) => setUsarRfc(e.target.checked)}
                          />
                          <span>Facturar con RFC específico (por defecto timbra a XAXX010101000)</span>
                        </label>

                        {usarRfc && (
                          <div className="form-grid">
                            <input
                              className="input"
                              placeholder="RFC"
                              value={rfc.tax_id}
                              onChange={(e) => setRfc((p) => ({ ...p, tax_id: e.target.value }))}
                            />
                            <input
                              className="input"
                              placeholder="Razón social"
                              value={rfc.legal_name}
                              onChange={(e) => setRfc((p) => ({ ...p, legal_name: e.target.value }))}
                            />
                            <select
                              className="select"
                              value={rfc.tax_system}
                              onChange={(e) => setRfc((p) => ({ ...p, tax_system: e.target.value }))}
                            >
                              {REGIMENES_SAT.map((reg) => (
                                <option key={reg.code} value={reg.code}>{reg.label}</option>
                              ))}
                            </select>
                            <input
                              className="input"
                              placeholder="CP (5 dígitos)"
                              maxLength={5}
                              value={rfc.zip}
                              onChange={(e) => setRfc((p) => ({ ...p, zip: e.target.value }))}
                            />
                          </div>
                        )}

                        <button
                          className="btn"
                          type="button"
                          disabled={loading}
                          style={{ width: "100%", marginTop: 10 }}
                          onClick={() => generarCobro()}
                        >
                          {loading
                            ? "Generando cobro CoDi…"
                            : `Generar ${metodo === "qr" ? "QR CoDi" : metodo === "pn" ? "Push CoDi" : "Enlace"} por ${mxn(montoACobrar)}`}
                        </button>
                      </div>
                    )}

                    {rightTab === "voz" && (
                      <div className="receipt-box" style={{ marginTop: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                            Llamada saliente con Voz IA (Vapi)
                          </div>
                          {vapiResult.phase === "dialing" && <span className="badge badge-en_cobro">Marcando…</span>}
                          {vapiResult.phase === "in_call" && <span className="badge badge-en_cobro">En llamada</span>}
                          {vapiResult.phase === "cobro_enviado" && <span className="badge badge-pagada">Cobro enviado ✓</span>}
                          {vapiResult.phase === "dry_run" && <span className="pill">Dry Run</span>}
                        </div>
                        <p className="hint" style={{ marginTop: 0 }}>
                          La llamada negocia sobre el saldo pendiente ({mxn(saldoCuentaActiva)}), dispara CoDi en vivo y confirma el pago antes de despedirse.
                        </p>
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            className="input"
                            type="tel"
                            placeholder="Ej. 5512345678 o +525512345678"
                            value={vapiPhone}
                            onChange={(e) => setVapiPhone(e.target.value)}
                          />
                          <button
                            className="btn"
                            type="button"
                            disabled={vapiResult.phase === "dialing" || !vapiPhonePreview}
                            onClick={lanzarVapi}
                          >
                            {vapiResult.phase === "dialing" ? "Marcando…" : "Marcar"}
                          </button>
                        </div>
                        <p className="hint" style={{ fontSize: 11, marginTop: 6, marginBottom: 0 }}>
                          {vapiPhonePreview
                            ? `Normalizado → Vapi: ${vapiPhonePreview.e164} · Push CoDi: ${vapiPhonePreview.local10}`
                            : "Ingresa un teléfono mexicano de 10 dígitos para marcar."}
                        </p>

                        {vapiResult.phase === "in_call" && (
                          <div className="receipt-box" style={{ background: "var(--panel-2)", marginTop: 10 }}>
                            <div style={{ fontWeight: 600, fontSize: 13, color: "var(--warn)" }}>
                              En llamada en vivo {vapiResult.callId ? `(${vapiResult.callId})` : ""}
                            </div>
                            <p className="hint" style={{ marginBottom: 0, marginTop: 4 }}>
                              Al acordar un pago o parcialidad, el cobro y calendario aparecerán aquí en tiempo real.
                            </p>
                          </div>
                        )}

                        {vapiResult.phase === "cobro_enviado" && (
                          <div className="receipt-box" style={{ background: "var(--panel-2)", borderColor: "var(--ok)", marginTop: 10 }}>
                            <div style={{ fontWeight: 700, fontSize: 13, color: "var(--ok)" }}>
                              Cobro CoDi disparado durante la llamada ✓
                            </div>
                            {vapiResult.cobroLive && (
                              <p className="hint" style={{ marginBottom: 0, marginTop: 4 }}>
                                {mxn(vapiResult.cobroLive.montoCentavos)} · Ref. #{vapiResult.cobroLive.numRef}
                              </p>
                            )}
                          </div>
                        )}

                        {vapiResult.phase === "dry_run" && vapiResult.msg && (
                          <div style={{ marginTop: 10 }}>
                            <p className="hint" style={{ color: "var(--ok)", marginBottom: 4 }}>{vapiResult.msg}</p>
                            {vapiResult.script && <p className="hint" style={{ marginBottom: 0 }}>“{vapiResult.script}”</p>}
                          </div>
                        )}
                        {vapiResult.phase === "error" && vapiResult.err && (
                          <p className="hint" style={{ color: "var(--danger)", marginBottom: 0 }}>{vapiResult.err}</p>
                        )}
                      </div>
                    )}

                    {rightTab === "ia" && (
                      <div className="chat-box">
                        <p className="hint" style={{ marginTop: 0, fontSize: 12 }}>
                          Simulador web del agente de WhatsApp (negocia sobre el saldo pendiente de {mxn(saldoCuentaActiva)}).
                        </p>
                        <div className="chips">
                          {[
                            "¿Puedo pagarlo en 2 pagos?",
                            "Si pago hoy ¿hay descuento?",
                            "Pago el total ahora",
                            "Hoy no tengo dinero, llámame en 15 días",
                          ].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              className="chip"
                              disabled={chatLoading}
                              onClick={() => enviarNegociacion(preset)}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>

                        {chatHistory.length > 0 && (
                          <div className="chat-log">
                            {chatHistory.map((m, idx) => (
                              <div key={idx} className={`msg ${m.role === "user" ? "msg-user" : "msg-bot"}`}>
                                {m.badge && (
                                  <div className="pill" style={{ marginBottom: 4, display: "inline-block" }}>
                                    {m.badge}
                                  </div>
                                )}
                                <div>{m.text}</div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            className="input"
                            placeholder="Escribe como el deudor…"
                            value={chatInput}
                            onChange={(e) => setChatInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void enviarNegociacion();
                            }}
                          />
                          <button
                            className="btn"
                            type="button"
                            disabled={chatLoading || !chatInput.trim()}
                            onClick={() => enviarNegociacion()}
                          >
                            {chatLoading ? "…" : "Enviar"}
                          </button>
                        </div>
                      </div>
                    )}

                    {error && <p className="hint" style={{ color: "var(--danger)" }}>Error: {error}</p>}

                    {/* Cobro CoDi activo */}
                    {cobroActivo && (
                      <div className="receipt-box" style={{ textAlign: "center" }}>
                        <div className="hint" style={{ marginBottom: 8 }}>
                          Cobro CoDi activo por <strong>{mxn(cobroActivo.montoCentavos)}</strong> · Ref. #{cobroActivo.numRef}
                        </div>

                        {cobroActivo.qrDataUrl && <img src={cobroActivo.qrDataUrl} alt="QR de cobro CoDi" />}

                        {cobroActivo.metodo === "pn" && (
                          <p className="hint" style={{ color: "var(--ok)" }}>
                            Notificación Push CoDi enviada al banco (folio {cobroActivo.codiId ?? cobroActivo.chargeId}).
                          </p>
                        )}
                        {cobroActivo.smsEnviado && (
                          <p className="hint" style={{ color: "var(--ok)" }}>
                            SMS con enlace enviado vía Twilio.
                          </p>
                        )}

                        {cobroActivo.paymentUrl && (
                          <div style={{ marginTop: 10 }}>
                            <div className="pay-link" style={{ marginBottom: 8 }}>{cobroActivo.paymentUrl}</div>
                            <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                              <Link className="btn btn-sm" href={`/pagar/${cobroActivo.cobroId}`}>
                                <ExternalLinkIcon size={13} />
                                Abrir enlace
                              </Link>
                              <button
                                className="btn btn-secondary btn-sm"
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(cobroActivo.paymentUrl ?? "");
                                  setCopiedLink(true);
                                  setTimeout(() => setCopiedLink(false), 2000);
                                }}
                              >
                                <CopyIcon size={13} />
                                {copiedLink ? "Copiado ✓" : "Copiar enlace"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="receipt-box" style={{ borderColor: "rgba(52, 211, 153, 0.35)", textAlign: "center" }}>
                    <div className="paid">PAGADO ✓</div>
                    <p className="hint" style={{ marginBottom: 0 }}>
                      Cuenta liquidada al 100%. Todos sus abonos y facturas CFDI 4.0 están abajo.
                    </p>
                  </div>
                )}

                {/* Historial de abonos pagados y CFDIs (visible en parciales y liquidadas) */}
                {detalle && detalle.abonos.length > 0 && (
                  <div className="receipt-box">
                    <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                      Comprobantes emitidos ({detalle.abonos.length})
                    </div>
                    {detalle.abonos.map((abono, idx) => (
                      <div
                        key={abono.cobroId}
                        style={{
                          paddingTop: idx > 0 ? 12 : 0,
                          marginTop: idx > 0 ? 12 : 0,
                          borderTop: idx > 0 ? "1px solid var(--border)" : "0",
                        }}
                      >
                        <div className="kv">
                          <span>Abono #{idx + 1} ({abono.metodo.toUpperCase()})</span>
                          <strong style={{ color: "var(--ok)" }}>{mxn(abono.montoCentavos)}</strong>
                        </div>
                        <div className="kv">
                          <span>Transacción pey</span>
                          <code>{abono.peyTransactionId ?? "—"}</code>
                        </div>
                        <div className="kv">
                          <span>UUID CFDI 4.0</span>
                          <code>{abono.factura?.uuidCfdi ?? "Pendiente"}</code>
                        </div>
                        <div className="kv">
                          <span>Merkle Root</span>
                          <code>{abono.merkle.root.slice(0, 24)}…</code>
                        </div>

                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                          {abono.factura && (
                            <>
                              <a className="btn btn-sm" href={abono.factura.pdfUrl} target="_blank" rel="noreferrer">
                                PDF CFDI
                              </a>
                              <a className="btn btn-secondary btn-sm" href={abono.factura.xmlUrl} target="_blank" rel="noreferrer">
                                XML CFDI
                              </a>
                            </>
                          )}
                          <button
                            className="btn btn-secondary btn-sm"
                            type="button"
                            onClick={() => verificarMerkleAbono(abono)}
                          >
                            <CheckIcon size={13} />
                            Verificar Merkle
                          </button>
                        </div>

                        {verificadoMap[abono.cobroId] === true && (
                          <p className="hint" style={{ color: "var(--ok)", marginTop: 8, marginBottom: 0, fontSize: 12 }}>
                            Integridad verificada criptográficamente ({abono.merkle.algorithm}).
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
