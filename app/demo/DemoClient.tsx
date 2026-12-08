"use client";

/**
 * Tablero operativo de Saldado (/demo) — 2 COLUMNAS MINIMALISTAS.
 *
 * - Sidebar izquierda (76px, #2D241C oscuro / #0F2342 claro) con 7 vistas unificadas.
 * - Topbar (64px) + sub-barra discreta de sesión ("Sesión de prueba, tus claves no se guardan",
 *   "Reiniciar demo", "● 4/5 Canales · Twilio: LÍMITE DIARIO").
 * - 3 KPIs reales en una fila: Saldo por cobrar ($32.00), Recuperado ($4.30), Ahorro CoDi ($0.18).
 * - Cartera operativa ($4–$12 MXN divisibles en cuotas reales de $1 y $2 MXN) + Realtime.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { type PoliticaCobranza } from "@/lib/cobranza/policy";
import { maskPhone, sanitizeAuditMeta, sanitizePhoneText } from "@/lib/privacy";
import {
  TARJETA_FEE_RATE,
  type AbonoDetalle,
  type AuditLogItem,
  type ChannelStatus,
  type ChatItem,
  type CobroActivo,
  type CobroVistaItem,
  type CronReport,
  type Cuenta,
  type DemoVistasSnapshot,
  type DetalleResponse,
  type FacturaVistaItem,
  type PlanResumen,
} from "./_components/types";
import CobrameInlineCard from "./_components/CobrameInlineCard";
import CommandSidebar, { type NavId } from "./_components/CommandSidebar";
import CommandTopbar, { type TopView } from "./_components/CommandTopbar";
import SessionStatusBar from "./_components/SessionStatusBar";
import KpiSummaryRow from "./_components/KpiSummaryRow";
import PoliticaCronStrip from "./_components/PoliticaCronStrip";
import IntegracionesPanel from "./_components/IntegracionesPanel";
import AgendaDeudores, { type AgendaFormState } from "./_components/AgendaDeudores";
import FlujoCobroPanel from "./_components/FlujoCobroPanel";
import PilotoModal from "./_components/PilotoModal";
import QrCodiModal from "./_components/QrCodiModal";
import CfdiVerifyModal, { type VerifyModalTarget } from "./_components/CfdiVerifyModal";
import PipelineView from "./_components/PipelineView";
import VozLogsView from "./_components/VozLogsView";
import CobrosCodiView from "./_components/CobrosCodiView";
import CfdiView from "./_components/CfdiView";

export type { Cuenta, ChannelStatus } from "./_components/types";

const THEME_STORAGE_KEY = "saldado_theme";
const CHAT_STORAGE_KEY = "saldado_chat_v1";

function isHistoricalSeedRow(c: Cuenta): boolean {
  return c.origen === "historial_pagado" || c.origen === "historial_abono";
}

export default function DemoClient({
  initialCuentas,
  initialPlanesByCuenta,
  initialPolitica,
  initialVistas,
  channels,
  configured,
}: {
  initialCuentas: Cuenta[];
  initialPlanesByCuenta: Record<string, PlanResumen>;
  initialFacturasCount?: number;
  initialPolitica: PoliticaCobranza;
  initialVistas: DemoVistasSnapshot;
  channels: ChannelStatus;
  configured: boolean;
}) {
  const [cuentas, setCuentas] = useState<Cuenta[]>(initialCuentas);
  const [planesByCuenta, setPlanesByCuenta] = useState<Record<string, PlanResumen>>(initialPlanesByCuenta);

  const cuentasCartera = useMemo(
    () => cuentas.filter((c) => !isHistoricalSeedRow(c)),
    [cuentas],
  );

  const [activeId, setActiveId] = useState<string | null>(
    () => cuentas.find((c) => !isHistoricalSeedRow(c))?.id ?? initialCuentas[0]?.id ?? null,
  );
  const [logs, setLogs] = useState<AuditLogItem[]>(initialVistas.logs);
  const [cobrosVista, setCobrosVista] = useState<CobroVistaItem[]>(initialVistas.cobros);
  const [facturasVista, setFacturasVista] = useState<FacturaVistaItem[]>(initialVistas.facturas);
  const [vistasLoading, setVistasLoading] = useState(false);

  // Navegación, tema y modales
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeView, setActiveView] = useState<TopView>("cobranza");
  const [activeNav, setActiveNav] = useState<NavId>("cobranza");
  const [showPilotoModal, setShowPilotoModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState<VerifyModalTarget | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  // Buscador de Deudores + descuentos de pronto pago aplicados por cuenta
  const [searchQuery, setSearchQuery] = useState("");
  const [descuentoPctByCuenta, setDescuentoPctByCuenta] = useState<Record<string, number>>({});

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* almacenamiento bloqueado */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* almacenamiento bloqueado */
      }
      return next;
    });
  }, []);

  // Política configurable + cron autónomo
  const [showPoliticaPanel, setShowPoliticaPanel] = useState(true);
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

  // Agendar seguimiento
  const [showAgendarForm, setShowAgendarForm] = useState(false);
  const [agendarForm, setAgendarForm] = useState({
    dias: "15",
    canal: "voz" as "voz" | "whatsapp",
    motivo: "Cliente pidió llamar en 15 días",
  });
  const [agendarStatus, setAgendarStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({
    loading: false,
  });

  // Expediente de la cuenta seleccionada
  const [detalle, setDetalle] = useState<DetalleResponse | null>(null);
  const [detalleLoading, setDetalleLoading] = useState(false);
  const [planLoading, setPlanLoading] = useState(false);

  // Cobro CoDi y formularios
  const [montoElegidoCentavos, setMontoElegidoCentavos] = useState<number | null>(null);
  const [payerPhone, setPayerPhone] = useState("");
  const [usarRfc, setUsarRfc] = useState(false);
  const [rfc, setRfc] = useState({ tax_id: "", legal_name: "", tax_system: "612", zip: "" });
  const [loadingCobro, setLoadingCobro] = useState(false);
  const [cobroError, setCobroError] = useState<string | null>(null);
  const [cobroActivo, setCobroActivo] = useState<CobroActivo | null>(null);

  // WhatsApp / SMS
  const [waState, setWaState] = useState<{ loading: boolean; ok?: string; err?: string }>({
    loading: false,
  });

  // Alta manual / Sheet / OCR
  const [showAgendaForm, setShowAgendaForm] = useState(false);
  const [agendaForm, setAgendaForm] = useState<AgendaFormState>({
    clienteNombre: "",
    telefono: "",
    concepto: "",
    referencia: "",
    montoPesos: "",
    venceEl: "",
  });
  const [agendaStatus, setAgendaStatus] = useState<{ loading: boolean; err?: string }>({ loading: false });
  const [showSheetBox, setShowSheetBox] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetStatus, setSheetStatus] = useState<{ loading: boolean; msg?: string; err?: string }>({
    loading: false,
  });

  // Simulador Chat IA persistente por cuenta en sessionStorage
  const [chatInput, setChatInput] = useState("");
  const [chatByCuenta, setChatByCuenta] = useState<Record<string, ChatItem[]>>({});
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, ChatItem[]>;
        if (parsed && typeof parsed === "object") setChatByCuenta(parsed);
      }
    } catch {
      /* bloqueado */
    }
  }, []);

  const appendChat = useCallback((cuentaId: string, item: ChatItem) => {
    setChatByCuenta((prev) => {
      const next = { ...prev, [cuentaId]: [...(prev[cuentaId] ?? []), item] };
      try {
        window.sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* bloqueado */
      }
      return next;
    });
  }, []);

  const chatHistory = useMemo(
    () => (activeId ? chatByCuenta[activeId] ?? [] : []),
    [chatByCuenta, activeId],
  );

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
    () => cuentasCartera.find((c) => c.id === activeId) ?? cuentasCartera[0] ?? null,
    [cuentasCartera, activeId],
  );

  const activePlan = activeCuenta ? planesByCuenta[activeCuenta.id] ?? null : null;
  const activeProntoPagoPct = activeCuenta ? descuentoPctByCuenta[activeCuenta.id] ?? 0 : 0;

  const saldoCuentaActiva = useMemo(() => {
    if (!activeCuenta) return 0;
    if (activeCuenta.estatus === "pagada") return 0;
    if (detalle && detalle.ok && detalle.calendario !== undefined && detalle.plan !== undefined) {
      return detalle.saldoCentavos;
    }
    return Math.max(0, Number(activeCuenta.monto_centavos) - Number(activeCuenta.pagado_centavos ?? 0));
  }, [activeCuenta, detalle]);

  const { cuotaActivaCentavos, cuotaNumeroActual, totalCuotasPlan } = useMemo(() => {
    if (!activeCuenta || saldoCuentaActiva <= 0) {
      return { cuotaActivaCentavos: 0, cuotaNumeroActual: 1, totalCuotasPlan: 1 };
    }
    if (detalle?.ok && detalle.plan && detalle.plan.parcialidades > 1 && detalle.siguienteCuota) {
      return {
        cuotaActivaCentavos: Math.min(saldoCuentaActiva, detalle.siguienteCuota.pendienteCentavos),
        cuotaNumeroActual: detalle.siguienteCuota.numero,
        totalCuotasPlan: detalle.plan.parcialidades,
      };
    }
    if (activePlan && activePlan.parcialidades > 1) {
      const abonado = Math.max(0, Number(activeCuenta.monto_centavos) - saldoCuentaActiva);
      const cuotaBase = Math.max(100, activePlan.montoParcialCentavos);
      const num = Math.min(activePlan.parcialidades, Math.floor(abonado / cuotaBase) + 1);
      return {
        cuotaActivaCentavos: Math.min(saldoCuentaActiva, cuotaBase),
        cuotaNumeroActual: num,
        totalCuotasPlan: activePlan.parcialidades,
      };
    }
    return {
      cuotaActivaCentavos: saldoCuentaActiva,
      cuotaNumeroActual: 1,
      totalCuotasPlan: 1,
    };
  }, [activeCuenta, activePlan, detalle, saldoCuentaActiva]);

  const montoACobrar = useMemo(() => {
    if (saldoCuentaActiva <= 0) return 0;
    if (montoElegidoCentavos && montoElegidoCentavos > 0) {
      return Math.min(saldoCuentaActiva, montoElegidoCentavos);
    }
    if (activeProntoPagoPct > 0) {
      return Math.max(100, Math.round(saldoCuentaActiva * (1 - activeProntoPagoPct)));
    }
    return cuotaActivaCentavos > 0 ? cuotaActivaCentavos : saldoCuentaActiva;
  }, [saldoCuentaActiva, montoElegidoCentavos, activeProntoPagoPct, cuotaActivaCentavos]);

  // 3 KPIs exactos en vivo ($32.00 por cobrar | $4.30 recuperado | $0.18 ahorro CoDi)
  const kpis = useMemo(() => {
    let porCobrarCentavos = 0;
    let cuentasConSaldoCount = 0;
    let recuperadoCentavos = 0;
    let pagadasCount = 0;
    let abonosExtraCount = 0;

    for (const c of cuentas) {
      const abonado = Number(c.pagado_centavos ?? 0);
      if (isHistoricalSeedRow(c)) {
        recuperadoCentavos += abonado > 0 ? abonado : Number(c.monto_centavos);
        if (c.origen === "historial_pagado") pagadasCount += 1;
        else abonosExtraCount += 1;
        continue;
      }

      if (c.estatus === "pagada") {
        pagadasCount += 1;
        recuperadoCentavos += Number(c.monto_centavos);
      } else {
        if (abonado > 0) {
          abonosExtraCount += 1;
          recuperadoCentavos += abonado;
        }
        const rawSaldo = Math.max(0, Number(c.monto_centavos) - abonado);
        const disc = descuentoPctByCuenta[c.id] ?? 0;
        const saldoEfectivo = disc > 0 ? Math.max(100, Math.round(rawSaldo * (1 - disc))) : rawSaldo;
        if (saldoEfectivo > 0) {
          porCobrarCentavos += saldoEfectivo;
          cuentasConSaldoCount += 1;
        }
      }
    }

    const ahorroCodiCentavos = Math.round(recuperadoCentavos * TARJETA_FEE_RATE);
    return {
      porCobrarCentavos,
      cuentasConSaldoCount,
      recuperadoCentavos,
      pagadasCount,
      abonosExtraCount,
      ahorroCodiCentavos,
    };
  }, [cuentas, descuentoPctByCuenta]);

  const recargarVistas = useCallback(async () => {
    setVistasLoading(true);
    try {
      const res = await fetch("/api/demo/vistas");
      const data = (await res.json()) as { ok?: boolean } & Partial<DemoVistasSnapshot>;
      if (res.ok && data.ok) {
        if (data.logs) setLogs(data.logs);
        if (data.cobros) setCobrosVista(data.cobros);
        if (data.facturas) setFacturasVista(data.facturas);
      }
    } finally {
      setVistasLoading(false);
    }
  }, []);

  const cargarDetalle = useCallback(async (cuentaId: string) => {
    setDetalleLoading(true);
    try {
      const res = await fetch(`/api/cuentas/${cuentaId}/detalle`);
      const data = (await res.json()) as DetalleResponse;
      if (res.ok && data.ok) {
        setDetalle(data);
        if (data.plan) {
          setPlanesByCuenta((prev) => ({
            ...prev,
            [cuentaId]: {
              parcialidades: data.plan!.parcialidades,
              montoParcialCentavos: data.plan!.montoParcialCentavos,
            },
          }));
        }
      }
    } finally {
      setDetalleLoading(false);
    }
  }, []);

  useEffect(() => {
    setCobroError(null);
    setCobroActivo(null);
    setMontoElegidoCentavos(null);
    setWaState({ loading: false });
    setVapiResult({ phase: "idle" });
    if (!activeId) {
      setDetalle(null);
      return;
    }
    setVapiPhone("");
    setPayerPhone("");
    void cargarDetalle(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Canal ÚNICO de Supabase Realtime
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
                ? {
                    ...c,
                    estatus: row.estatus,
                    monto_centavos: row.monto_centavos,
                    pagado_centavos: row.pagado_centavos,
                    has_phone: c.has_phone ?? Boolean(row.cliente_tel),
                  }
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
          const sanitized: Cuenta = {
            ...row,
            cliente_tel: maskPhone(row.cliente_tel),
            has_phone: Boolean(row.cliente_tel),
          };
          setCuentas((prev) => (prev.some((c) => c.id === sanitized.id) ? prev : [sanitized, ...prev]));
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
          void recargarVistas();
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
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "cobros" },
        () => {
          void recargarVistas();
          if (activeId) void cargarDetalle(activeId);
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "facturas" },
        () => {
          void recargarVistas();
          if (activeId) void cargarDetalle(activeId);
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "logs_auditoria" },
        (payload) => {
          const row = payload.new as {
            id: string;
            accion: string;
            detalle?: string | null;
            meta?: Record<string, unknown> | null;
            creado_el: string;
          };
          if (String(row.accion) === "integracion.desconectada") return;
          const cleanLog: AuditLogItem = {
            id: String(row.id),
            accion: String(row.accion),
            detalle: sanitizePhoneText(row.detalle ?? null),
            meta: sanitizeAuditMeta(row.meta ?? {}),
            creado_el: String(row.creado_el ?? new Date().toISOString()),
          };
          setLogs((prev) => [cleanLog, ...prev.slice(0, 79)]);
        },
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [configured, activeId, cargarDetalle, recargarVistas]);

  function reiniciarDemo() {
    try {
      window.sessionStorage.removeItem(CHAT_STORAGE_KEY);
      window.sessionStorage.removeItem("saldado_session_creds_v1");
    } catch {
      /* bloqueado */
    }
    setChatByCuenta({});
    setChatInput("");
    setSearchQuery("");
    setCobroActivo(null);
    setCobroError(null);
    setMontoElegidoCentavos(null);
    setVapiPhone("");
    setPayerPhone("");
    setWaState({ loading: false });
    setVapiResult({ phase: "idle" });
    setShowQrModal(false);
    setVerifyTarget(null);
    setResetSignal((n) => n + 1);
    void recargarVistas();
    if (activeId) void cargarDetalle(activeId);
  }

  function buildReceptorPayload() {
    if (!usarRfc) return undefined;
    if (!rfc.tax_id.trim() || !rfc.legal_name.trim() || !rfc.zip.trim()) {
      throw new Error("Completa RFC, Razón Social y Código Postal (5 dígitos) o desactiva + RFC.");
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

  async function generarCobroMetodo(metodoSel: "qr" | "pn" | "enlace", montoOverride?: number) {
    if (!activeCuenta) return;
    const montoFinal = montoOverride ?? montoACobrar;
    if (montoFinal <= 0) return;

    setLoadingCobro(true);
    setCobroError(null);
    setCobroActivo(null);

    try {
      const cleanPhone = payerPhone.replace(/\D/g, "");
      if (metodoSel === "pn" && !/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Para Push CoDi ingresa un teléfono de 10 dígitos.");
      }
      const receptor = buildReceptorPayload();

      const res = await fetch("/api/cobros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          metodo: metodoSel,
          montoCentavos: montoFinal,
          ...(metodoSel === "pn" ? { payerPhone: cleanPhone } : {}),
          ...(receptor ? { receptor } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo generar el cobro");

      await renderCobroVisual(data, montoFinal);
      setCuentas((prev) =>
        prev.map((c) => (c.id === activeCuenta.id ? { ...c, estatus: "en_cobro" } : c)),
      );
      if (metodoSel === "qr") {
        setShowQrModal(true);
      }
    } catch (e) {
      setCobroError(e instanceof Error ? e.message : "Error generando cobro");
    } finally {
      setLoadingCobro(false);
    }
  }

  async function cambiarPlan(parcialidades: 1 | 3 | 4 | 5 | 6) {
    if (!activeCuenta) return;
    setPlanLoading(true);
    setCobroError(null);
    try {
      const res = await fetch(`/api/cuentas/${activeCuenta.id}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parcialidades }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo cambiar el plan");

      setPlanesByCuenta((prev) => ({
        ...prev,
        [activeCuenta.id]: {
          parcialidades: Number(data.parcialidades ?? parcialidades),
          montoParcialCentavos: Number(data.montoCuotaCentavos ?? saldoCuentaActiva),
        },
      }));
      setMontoElegidoCentavos(null);
      setCobroActivo(null);
      await cargarDetalle(activeCuenta.id);
    } catch (e) {
      setCobroError(e instanceof Error ? e.message : "Error cambiando plan");
    } finally {
      setPlanLoading(false);
    }
  }

  async function registrarDeudor() {
    const montoNum = Number(agendaForm.montoPesos);
    if (!Number.isFinite(montoNum) || montoNum < 0.01) {
      setAgendaStatus({ loading: false, err: "Ingresa un monto válido mayor a $0.00 MXN" });
      return;
    }
    const cleanRef = (agendaForm.referencia ?? "").replace(/[^a-zA-Z0-9]/g, "");
    const conceptoFinal = cleanRef && !agendaForm.concepto.includes(cleanRef)
      ? `${agendaForm.concepto.trim()} · Ticket ${cleanRef}`.slice(0, 120)
      : agendaForm.concepto.trim().slice(0, 120);

    setAgendaStatus({ loading: true });
    try {
      const res = await fetch("/api/cuentas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteNombre: agendaForm.clienteNombre.trim(),
          telefono: agendaForm.telefono.trim(),
          concepto: conceptoFinal,
          montoPesos: montoNum,
          ...(agendaForm.venceEl?.trim() ? { venceEl: agendaForm.venceEl.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo guardar el deudor");
      const rawNueva = data.cuenta as Cuenta;
      const nueva: Cuenta = {
        ...rawNueva,
        cliente_tel: maskPhone(rawNueva.cliente_tel),
        has_phone: Boolean(rawNueva.cliente_tel),
      };
      setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
      setActiveId(nueva.id);
      setAgendaForm({ clienteNombre: "", telefono: "", concepto: "", referencia: "", montoPesos: "", venceEl: "" });
      setShowAgendaForm(false);
      setAgendaStatus({ loading: false });
    } catch (e) {
      setAgendaStatus({ loading: false, err: e instanceof Error ? e.message : "Error guardando" });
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
      const rawNuevas = (data.cuentas ?? []) as Cuenta[];
      if (rawNuevas.length) {
        const nuevas = rawNuevas.map((n) => ({
          ...n,
          cliente_tel: maskPhone(n.cliente_tel),
          has_phone: Boolean(n.cliente_tel),
        }));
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
      setPoliticaStatus({ loading: false, ok: "Política guardada y aplicada en vivo." });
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
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error ejecutando cron");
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
          ? `Cobro CoDi enviado vía ${data.canal === "whatsapp" ? "WhatsApp" : "SMS"} (Ref. #${data.cobro?.numRef}).`
          : `Cobro generado (Ref. #${data.cobro?.numRef}). ${data.aviso ?? ""}`,
      });
      if (data.cobro) {
        await renderCobroVisual(data.cobro, data.cobro.montoCentavos);
      }
      void recargarVistas();
    } catch (e) {
      setWaState({ loading: false, err: e instanceof Error ? e.message : "Error enviando mensaje" });
    }
  }

  async function enviarNegociacion(textoOverride?: string) {
    if (!activeCuenta) return;
    const msg = (textoOverride ?? chatInput).trim();
    if (!msg) return;

    const targetCuentaId = activeCuenta.id;
    setChatLoading(true);
    setCobroError(null);
    appendChat(targetCuentaId, { role: "user", text: msg });
    if (!textoOverride) setChatInput("");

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

      appendChat(targetCuentaId, {
        role: "bot",
        text: data.mensajeAgente ?? data.resultado?.resumen ?? "Propuesta procesada.",
        badge: `${data.resultado?.politica ?? "ia"} · ${data.motor}`,
      });

      if (data.resultado?.politica === "pronto_pago") {
        setDescuentoPctByCuenta((prev) => ({
          ...prev,
          [targetCuentaId]: politica.maxDescuentoProntoPago || 0.05,
        }));
      }

      if (data.cobro) {
        await renderCobroVisual({ ...data.cobro, smsEnviado: Boolean(data.smsEnviado) }, data.cobro.montoCentavos);
        setCuentas((prev) =>
          prev.map((c) => (c.id === targetCuentaId ? { ...c, estatus: "en_cobro" } : c)),
        );
        void cargarDetalle(targetCuentaId);
      } else if (data.seguimiento) {
        void cargarDetalle(targetCuentaId);
      }
    } catch (e) {
      appendChat(targetCuentaId, {
        role: "bot",
        text: `Error: ${e instanceof Error ? e.message : "no se pudo negociar"}`,
      });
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
    setVapiResult({ phase: "dialing" });
    try {
      const res = await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: activeCuenta.id,
          ...(vapiPhone.trim() ? { telefono: vapiPhone.trim() } : {}),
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

  function handleSelectNav(nav: NavId) {
    setActiveNav(nav);
    setActiveView(nav);
    if (nav === "cobranza") {
      setSearchQuery("");
    }
  }

  function abrirCuentaDesdeVista(cuentaId: string) {
    const foundActive = cuentasCartera.find((c) => c.id === cuentaId);
    if (foundActive) {
      setActiveId(foundActive.id);
    } else {
      const hist = cuentas.find((c) => c.id === cuentaId);
      const matchByName = hist
        ? cuentasCartera.find((c) => c.cliente_nombre === hist.cliente_nombre)
        : undefined;
      if (matchByName) setActiveId(matchByName.id);
    }
    setActiveView("cobranza");
    setActiveNav("cobranza");
  }

  function openVerifyFromAccount(abono?: AbonoDetalle) {
    if (abono) {
      setVerifyTarget({
        cuentaId: activeCuenta?.id ?? "",
        cobroId: abono.cobroId,
        clienteNombre: activeCuenta?.cliente_nombre ?? "Cliente",
        concepto: activeCuenta?.concepto ?? "Comprobante CFDI 4.0",
        montoCentavos: abono.montoCentavos,
        numRef: abono.numRef,
        uuidCfdi: abono.factura?.uuidCfdi,
        pagadoEl: abono.pagadoEl,
        merkleRoot: abono.merkle.root,
      });
      return;
    }

    const latestFac =
      facturasVista.find((f) => activeCuenta && f.cliente_nombre === activeCuenta.cliente_nombre) ??
      facturasVista[0];
    if (latestFac) {
      setVerifyTarget({
        cuentaId: latestFac.cuenta_id,
        cobroId: latestFac.cobro_id,
        clienteNombre: latestFac.cliente_nombre,
        concepto: latestFac.concepto,
        montoCentavos: latestFac.monto_centavos,
        uuidCfdi: latestFac.uuid_cfdi,
        pagadoEl: latestFac.timbrado_el,
        merkleRoot: latestFac.merkleRoot,
      });
    }
  }

  const cuotaModalLabel = useMemo(() => {
    if (!cobroActivo) return undefined;
    if (totalCuotasPlan > 1 && cobroActivo.montoCentavos < saldoCuentaActiva) {
      return `Cuota ${cuotaNumeroActual} de ${totalCuotasPlan} · Plan ${activeCuenta ? new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(activeCuenta.monto_centavos) / 100) : ""}`;
    }
    return "Liquidación total";
  }, [cobroActivo, totalCuotasPlan, cuotaNumeroActual, saldoCuentaActiva, activeCuenta]);

  return (
    <div className="demo-shell" data-theme={theme}>
      <CommandSidebar activeNav={activeNav} onSelectNav={handleSelectNav} />

      <div className="cc-main">
        <CommandTopbar
          theme={theme}
          onToggleTheme={toggleTheme}
          activeView={activeView}
          onOpenPiloto={() => setShowPilotoModal(true)}
        />

        <SessionStatusBar
          channels={channels}
          onResetDemo={reiniciarDemo}
        />

        <main className={`cc-content ${activeView !== "cobranza" ? "cc-content-scroll" : ""}`}>
          {activeView === "cobranza" && (
            <>
              <KpiSummaryRow
                porCobrarCentavos={kpis.porCobrarCentavos}
                cuentasConSaldoCount={kpis.cuentasConSaldoCount}
                recuperadoCentavos={kpis.recuperadoCentavos}
                pagadasCount={kpis.pagadasCount}
                abonosExtraCount={kpis.abonosExtraCount}
                ahorroCodiCentavos={kpis.ahorroCodiCentavos}
              />

              <div className="cc-workspace-2col">
                <section className="cc-col" aria-label="Lista de deudores">
                  <AgendaDeudores
                    cuentas={cuentasCartera}
                    planesByCuenta={planesByCuenta}
                    activeId={activeCuenta?.id ?? activeId}
                    setActiveId={setActiveId}
                    configured={configured}
                    descuentoPctByCuenta={descuentoPctByCuenta}
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    showAgendaForm={showAgendaForm}
                    setShowAgendaForm={setShowAgendaForm}
                    showSheetBox={showSheetBox}
                    setShowSheetBox={setShowSheetBox}
                    agendaForm={agendaForm}
                    setAgendaForm={setAgendaForm}
                    agendaStatus={agendaStatus}
                    registrarDeudor={registrarDeudor}
                    sheetUrl={sheetUrl}
                    setSheetUrl={setSheetUrl}
                    sheetStatus={sheetStatus}
                    sincronizarCartera={sincronizarCartera}
                  />
                </section>

                <section className="cc-col" aria-label="Flujo de cobro y simulador">
                  <FlujoCobroPanel
                    activeCuenta={activeCuenta}
                    activePlan={activePlan}
                    detalle={detalle}
                    detalleLoading={detalleLoading}
                    saldoCuentaActiva={saldoCuentaActiva}
                    montoACobrar={montoACobrar}
                    cuotaActivaCentavos={cuotaActivaCentavos}
                    cuotaNumeroActual={cuotaNumeroActual}
                    totalCuotasPlan={totalCuotasPlan}
                    prontoPagoPct={activeProntoPagoPct}
                    onToggleProntoPago={() => {
                      if (!activeCuenta) return;
                      const pct = politica.maxDescuentoProntoPago || 0.05;
                      setDescuentoPctByCuenta((prev) => ({
                        ...prev,
                        [activeCuenta.id]: (prev[activeCuenta.id] ?? 0) > 0 ? 0 : pct,
                      }));
                      setMontoElegidoCentavos(null);
                      setCobroActivo(null);
                    }}
                    setMontoElegidoCentavos={setMontoElegidoCentavos}
                    setCobroActivo={setCobroActivo}
                    cargarDetalle={cargarDetalle}
                    onChangePlan={cambiarPlan}
                    planLoading={planLoading}
                    showAgendarForm={showAgendarForm}
                    setShowAgendarForm={setShowAgendarForm}
                    agendarForm={agendarForm}
                    setAgendarForm={setAgendarForm}
                    agendarStatus={agendarStatus}
                    agendarSeguimiento={agendarSeguimiento}
                    cancelarSeguimiento={cancelarSeguimiento}
                    cronState={cronState}
                    correrCron={correrCron}
                    generarCobroMetodo={generarCobroMetodo}
                    loadingCobro={loadingCobro}
                    cobroError={cobroError}
                    cobroActivo={cobroActivo}
                    onOpenQrModal={() => setShowQrModal(true)}
                    onOpenVerifyModal={openVerifyFromAccount}
                    payerPhone={payerPhone}
                    setPayerPhone={setPayerPhone}
                    usarRfc={usarRfc}
                    setUsarRfc={setUsarRfc}
                    rfc={rfc}
                    setRfc={setRfc}
                    vapiPhone={vapiPhone}
                    setVapiPhone={setVapiPhone}
                    vapiPhonePreview={vapiPhonePreview}
                    vapiResult={vapiResult}
                    lanzarVapi={lanzarVapi}
                    waState={waState}
                    enviarRecordatorioWhatsApp={enviarRecordatorioWhatsApp}
                    chatInput={chatInput}
                    setChatInput={setChatInput}
                    chatHistory={chatHistory}
                    chatLoading={chatLoading}
                    enviarNegociacion={enviarNegociacion}
                  />
                </section>
              </div>
            </>
          )}

          {activeView === "pipeline" && (
            <PipelineView cuentas={cuentasCartera} onSelectCuenta={abrirCuentaDesdeVista} />
          )}

          {activeView === "voz" && (
            <VozLogsView logs={logs} loading={vistasLoading} onRefresh={() => void recargarVistas()} />
          )}

          {activeView === "codi" && (
            <CobrosCodiView
              cobros={cobrosVista}
              loading={vistasLoading}
              onRefresh={() => void recargarVistas()}
              onSelectCuenta={abrirCuentaDesdeVista}
            />
          )}

          {activeView === "cfdi" && (
            <CfdiView
              facturas={facturasVista}
              loading={vistasLoading}
              onRefresh={() => void recargarVistas()}
              onSelectCuenta={abrirCuentaDesdeVista}
              onOpenVerify={(f) =>
                setVerifyTarget({
                  cuentaId: f.cuenta_id,
                  cobroId: f.cobro_id,
                  clienteNombre: f.cliente_nombre,
                  concepto: f.concepto,
                  montoCentavos: f.monto_centavos,
                  uuidCfdi: f.uuid_cfdi,
                  pagadoEl: f.timbrado_el,
                  merkleRoot: f.merkleRoot,
                })
              }
            />
          )}

          {activeView === "integraciones" && (
            <IntegracionesPanel
              resetSignal={resetSignal}
              onResetSession={reiniciarDemo}
              onCuentasImportadas={(nuevas) => {
                if (!nuevas.length) return;
                const masked = nuevas.map((n) => ({
                  ...n,
                  cliente_tel: maskPhone(n.cliente_tel),
                  has_phone: Boolean(n.cliente_tel),
                }));
                setCuentas((prev) => {
                  const ids = new Set(prev.map((c) => c.id));
                  return [...masked.filter((n) => !ids.has(n.id)), ...prev];
                });
                setActiveId(masked[0].id);
                setActiveView("cobranza");
                setActiveNav("cobranza");
              }}
            />
          )}

          {activeView === "politica" && (
            <PoliticaCronStrip
              politica={politica}
              showPoliticaPanel={showPoliticaPanel}
              setShowPoliticaPanel={setShowPoliticaPanel}
              politicaForm={politicaForm}
              setPoliticaForm={setPoliticaForm}
              politicaStatus={politicaStatus}
              guardarPolitica={guardarPolitica}
              cronState={cronState}
              correrCron={correrCron}
            />
          )}
        </main>
      </div>

      <QrCodiModal
        open={showQrModal}
        onClose={() => setShowQrModal(false)}
        cobro={cobroActivo}
        clienteNombre={activeCuenta?.cliente_nombre ?? "Cliente"}
        cuotaLabel={cuotaModalLabel}
        pagadoEnVivo={Boolean(activeCuenta && activeCuenta.estatus === "pagada")}
        onOpenVerify={() => {
          setShowQrModal(false);
          openVerifyFromAccount(detalle?.abonos?.[0]);
        }}
      />

      <CfdiVerifyModal target={verifyTarget} onClose={() => setVerifyTarget(null)} />

      <PilotoModal open={showPilotoModal} onClose={() => setShowPilotoModal(false)}>
        <CobrameInlineCard
          key={resetSignal}
          cuentas={cuentas}
          logs={logs}
          onCuentaCreada={(nueva) => {
            setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
            setActiveId(nueva.id);
          }}
        />
      </PilotoModal>
    </div>
  );
}
