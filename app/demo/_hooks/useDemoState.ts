"use client";

/**
 * Hook de estado central, tema dual, KPIs derivados, carga secuencial de detalle y resets de `/demo`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import type { PoliticaCobranza } from "@/lib/cobranza/policy";
import type { VerifyModalTarget } from "../_components/CfdiVerifyModal";
import type { NavId } from "../_components/CommandSidebar";
import type { TopView } from "../_components/CommandTopbar";
import { computeDemoKpis, isHistoricalSeedRow, parseMxPhonePreview } from "../_components/demo-kpis";
import type {
  AuditLogItem,
  ChatItem,
  CobroActivo,
  CobroVistaItem,
  CronReport,
  Cuenta,
  DemoVistasSnapshot,
  DetalleResponse,
  FacturaVistaItem,
  PlanResumen,
} from "../_components/types";
import { TARJETA_FEE_RATE } from "../_components/types";
import type { AgendaFormState } from "./useTicketOcr";

const THEME_STORAGE_KEY = "saldado_theme";
const CHAT_STORAGE_KEY = "saldado_chat_v1";
const WIZARD_SEEN_KEY = "saldado_wizard_seen_v1";

export function useDemoState(params: {
  initialCuentas: Cuenta[];
  initialPlanesByCuenta: Record<string, PlanResumen>;
  initialPolitica: PoliticaCobranza;
  initialVistas: DemoVistasSnapshot;
}) {
  const [cuentas, setCuentas] = useState<Cuenta[]>(params.initialCuentas);
  const cuentasRef = useRef(cuentas);
  cuentasRef.current = cuentas;
  const [planesByCuenta, setPlanesByCuenta] = useState<Record<string, PlanResumen>>(params.initialPlanesByCuenta);
  const cuentasCartera = useMemo(() => cuentas.filter((c) => !isHistoricalSeedRow(c)), [cuentas]);
  const [activeId, setActiveId] = useState<string | null>(
    () => params.initialCuentas.find((c) => !isHistoricalSeedRow(c))?.id ?? params.initialCuentas[0]?.id ?? null,
  );

  const [logs, setLogs] = useState<AuditLogItem[]>(params.initialVistas.logs);
  const [cobrosVista, setCobrosVista] = useState<CobroVistaItem[]>(params.initialVistas.cobros);
  const [facturasVista, setFacturasVista] = useState<FacturaVistaItem[]>(params.initialVistas.facturas);
  const [vistasLoading, setVistasLoading] = useState(false);

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeView, setActiveView] = useState<TopView>("cobranza");
  const [activeNav, setActiveNav] = useState<NavId>("cobranza");
  const [showPilotoModal, setShowPilotoModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState<VerifyModalTarget | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [descuentoPctByCuenta, setDescuentoPctByCuenta] = useState<Record<string, number>>({});

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<"welcome" | "step" | "menu">("welcome");
  const [wizardStep, setWizardStep] = useState(0);

  const cerrarWizard = useCallback(() => {
    setWizardOpen(false);
    try {
      window.localStorage.setItem(WIZARD_SEEN_KEY, "1");
    } catch (err) {
      console.warn("[demo] error guardando wizard visto:", err instanceof Error ? err.message : "error");
    }
  }, []);

  const abrirMenuAyuda = useCallback(() => {
    setWizardMode("menu");
    setWizardOpen(true);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
      const wizardSeen = window.localStorage.getItem(WIZARD_SEEN_KEY);
      if (!wizardSeen) {
        setWizardMode("welcome");
        setWizardOpen(true);
      }
    } catch (err) {
      console.warn("[demo] localStorage no disponible:", err instanceof Error ? err.message : "error");
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch (err) {
        console.warn("[demo] error guardando tema:", err instanceof Error ? err.message : "error");
      }
      return next;
    });
  }, []);

  const [showPoliticaPanel, setShowPoliticaPanel] = useState(true);
  const [politica, setPolitica] = useState<PoliticaCobranza>(params.initialPolitica);
  const [politicaForm, setPoliticaForm] = useState({
    maxParcialidades: String(params.initialPolitica.maxParcialidades),
    minPrimerPagoPct: String(Math.round(params.initialPolitica.minPrimerPago * 100)),
    maxDescuentoPct: String(Math.round(params.initialPolitica.maxDescuentoProntoPago * 100)),
    diasEntrePagos: String(params.initialPolitica.diasEntrePagos),
    autoEscalarVoz: params.initialPolitica.autoEscalarVoz,
    cobrosPausados: params.initialPolitica.cobrosPausados,
    montoMaximoPorCobroPesos: params.initialPolitica.montoMaximoPorCobroCentavos
      ? String(params.initialPolitica.montoMaximoPorCobroCentavos / 100)
      : "",
    maxCobrosPorDia: params.initialPolitica.maxCobrosPorDia ? String(params.initialPolitica.maxCobrosPorDia) : "",
  });
  const [politicaStatus, setPoliticaStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({ loading: false });
  const [cronState, setCronState] = useState<{ loading: boolean; report?: CronReport; err?: string }>({ loading: false });

  const [showAgendarForm, setShowAgendarForm] = useState(false);
  const [agendarForm, setAgendarForm] = useState({
    dias: "15",
    canal: "voz" as "voz" | "whatsapp",
    motivo: "Cliente pidió llamar en 15 días",
  });
  const [agendarStatus, setAgendarStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({ loading: false });

  const [detalle, setDetalle] = useState<DetalleResponse | null>(null);
  const [detalleLoading, setDetalleLoading] = useState(false);
  const [planLoading, setPlanLoading] = useState(false);
  const detalleSeqRef = useRef(0);

  const [montoElegidoCentavos, setMontoElegidoCentavos] = useState<number | null>(null);
  const [payerPhone, setPayerPhone] = useState("");
  const [usarRfc, setUsarRfc] = useState(false);
  const [rfc, setRfc] = useState({ tax_id: "", legal_name: "", tax_system: "612", zip: "" });
  const [loadingCobro, setLoadingCobro] = useState(false);
  const [cobroError, setCobroError] = useState<string | null>(null);
  const [cobroActivo, setCobroActivo] = useState<CobroActivo | null>(null);
  const [waState, setWaState] = useState<{ loading: boolean; ok?: string; err?: string }>({ loading: false });

  const [showAgendaForm, setShowAgendaForm] = useState(false);
  const [agendaForm, setAgendaForm] = useState<AgendaFormState>({
    clienteNombre: "",
    telefono: "",
    concepto: "",
    referencia: "",
    montoPesos: "",
    venceEl: "",
  });
  const [agendaStatus, setAgendaStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({ loading: false });
  const [showSheetBox, setShowSheetBox] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetStatus, setSheetStatus] = useState<{ loading: boolean; msg?: string; err?: string }>({ loading: false });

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
    } catch (err) {
      console.warn("[demo] sessionStorage no disponible:", err instanceof Error ? err.message : "error");
    }
  }, []);

  const appendChat = useCallback((cuentaId: string, item: ChatItem) => {
    setChatByCuenta((prev) => {
      const next = { ...prev, [cuentaId]: [...(prev[cuentaId] ?? []), item] };
      try {
        window.sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(next));
      } catch (err) {
        console.warn("[demo] error guardando chat:", err instanceof Error ? err.message : "error");
      }
      return next;
    });
  }, []);

  const chatHistory = useMemo(() => (activeId ? chatByCuenta[activeId] ?? [] : []), [chatByCuenta, activeId]);

  const [vapiPhone, setVapiPhone] = useState("");
  const [vapiResult, setVapiResult] = useState<{
    phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
    callId?: string | null;
    mode?: string;
    msg?: string;
    script?: string;
    err?: string;
    cobroLive?: { cobroId: string; metodo: string; montoCentavos: number; numRef: string; paymentUrl: string | null };
  }>({ phase: "idle" });

  const activeCuenta = useMemo(
    () => cuentasCartera.find((c) => c.id === activeId) ?? cuentasCartera[0] ?? null,
    [cuentasCartera, activeId],
  );
  const activePlan = activeCuenta ? planesByCuenta[activeCuenta.id] ?? null : null;
  const activeProntoPagoPct = activeCuenta ? descuentoPctByCuenta[activeCuenta.id] ?? 0 : 0;

  const saldoCuentaActiva = useMemo(() => {
    if (!activeCuenta || activeCuenta.estatus === "pagada") return 0;
    if (detalle && detalle.ok && detalle.calendario !== undefined && detalle.plan !== undefined) return detalle.saldoCentavos;
    return Math.max(0, Number(activeCuenta.monto_centavos) - Number(activeCuenta.pagado_centavos ?? 0));
  }, [activeCuenta, detalle]);

  const { cuotaActivaCentavos, cuotaNumeroActual, totalCuotasPlan } = useMemo(() => {
    if (!activeCuenta || saldoCuentaActiva <= 0) return { cuotaActivaCentavos: 0, cuotaNumeroActual: 1, totalCuotasPlan: 1 };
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
      return {
        cuotaActivaCentavos: Math.min(saldoCuentaActiva, cuotaBase),
        cuotaNumeroActual: Math.min(activePlan.parcialidades, Math.floor(abonado / cuotaBase) + 1),
        totalCuotasPlan: activePlan.parcialidades,
      };
    }
    return { cuotaActivaCentavos: saldoCuentaActiva, cuotaNumeroActual: 1, totalCuotasPlan: 1 };
  }, [activeCuenta, activePlan, detalle, saldoCuentaActiva]);

  const montoACobrar = useMemo(() => {
    if (saldoCuentaActiva <= 0) return 0;
    if (montoElegidoCentavos && montoElegidoCentavos > 0) return Math.min(saldoCuentaActiva, montoElegidoCentavos);
    if (activeProntoPagoPct > 0) return Math.max(100, Math.round(saldoCuentaActiva * (1 - activeProntoPagoPct)));
    return cuotaActivaCentavos > 0 ? cuotaActivaCentavos : saldoCuentaActiva;
  }, [saldoCuentaActiva, montoElegidoCentavos, activeProntoPagoPct, cuotaActivaCentavos]);

  // Recuperado: UNA sola fuente — los cobros CoDi pagados (misma tabla que
  // alimenta la vista CoDi). El snapshot lo calcula el servidor en
  // `cargarVistasDemo` sobre la lista SIN filtrar (el filtro de pendientes
  // por cuenta de la vista no debe cambiar el total). Si el snapshot aún no
  // llegó (vistas vacías), se usa el cálculo por cuentas como respaldo
  // transitorio y NUNCA se mezcla con el snapshot.
  const [recuperadoSnapshot, setRecuperadoSnapshot] = useState<number | null>(
    () => params.initialVistas.recuperadoCobrosCentavos,
  );
  const kpis = useMemo(() => {
    const base = computeDemoKpis(cuentas, descuentoPctByCuenta);
    if (recuperadoSnapshot === null) return base;
    return {
      ...base,
      recuperadoCentavos: recuperadoSnapshot,
      ahorroCodiCentavos: Math.round(recuperadoSnapshot * TARJETA_FEE_RATE),
    };
  }, [cuentas, descuentoPctByCuenta, recuperadoSnapshot]);

  const recargarVistas = useCallback(async () => {
    setVistasLoading(true);
    try {
      const res = await fetch("/api/demo/vistas");
      const data = (await res.json()) as { ok?: boolean } & Partial<DemoVistasSnapshot>;
      if (res.ok && data.ok) {
        if (data.logs) setLogs(data.logs);
        if (data.cobros) setCobrosVista(data.cobros);
        if (data.facturas) setFacturasVista(data.facturas);
        if (typeof data.recuperadoCobrosCentavos === "number") {
          setRecuperadoSnapshot(data.recuperadoCobrosCentavos);
        }
      }
    } finally {
      setVistasLoading(false);
    }
  }, []);

  const cargarDetalle = useCallback(async (cuentaId: string) => {
    const seq = ++detalleSeqRef.current;
    setDetalleLoading(true);
    try {
      const res = await fetch(`/api/cuentas/${cuentaId}/detalle`);
      const data = (await res.json()) as DetalleResponse;
      if (seq !== detalleSeqRef.current) return;
      if (res.ok && data.ok) {
        setDetalle(data);
        if (data.plan) {
          setPlanesByCuenta((prev) => ({
            ...prev,
            [cuentaId]: { parcialidades: data.plan!.parcialidades, montoParcialCentavos: data.plan!.montoParcialCentavos },
          }));
        }
      }
    } finally {
      if (seq === detalleSeqRef.current) setDetalleLoading(false);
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
    // Las cuentas de sesión (alta manual/CRM sin admin en la demo pública)
    // nunca existieron en la BD: pedir su detalle al servidor siempre
    // devolvía 404. El panel ya calcula saldo/plan con los campos que trae
    // la propia cuenta en cliente, así que detalle=null es suficiente.
    // Se lee de un ref (no de `cuentas` como dependencia) para no resetear
    // este efecto —y el cobro en curso— cada vez que la lista cambia por
    // Realtime sin que `activeId` en sí haya cambiado.
    if (cuentasRef.current.find((c) => c.id === activeId)?.sessionOnly) {
      setDetalle(null);
      return;
    }
    void cargarDetalle(activeId);
  }, [activeId, cargarDetalle]);

  const renderCobroVisual = useCallback(
    async (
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
    ) => {
      const qrDataUrl = data.qrPayload ? await QRCode.toDataURL(data.qrPayload, { margin: 1, width: 220 }) : null;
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
        cuentaId: data.cuentaId,
      });
    },
    [],
  );

  function reiniciarDemo() {
    try {
      window.sessionStorage.removeItem(CHAT_STORAGE_KEY);
      window.sessionStorage.removeItem("saldado_session_creds_v1");
    } catch (err) {
      console.warn("[demo] error limpiando sessionStorage:", err instanceof Error ? err.message : "error");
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

  return {
    cuentas, setCuentas, planesByCuenta, setPlanesByCuenta, cuentasCartera, activeId, setActiveId,
    logs, setLogs, cobrosVista, facturasVista, vistasLoading, theme, toggleTheme,
    activeView, setActiveView, activeNav, setActiveNav, showPilotoModal, setShowPilotoModal,
    showQrModal, setShowQrModal, verifyTarget, setVerifyTarget, resetSignal, searchQuery, setSearchQuery,
    descuentoPctByCuenta, setDescuentoPctByCuenta, showPoliticaPanel, setShowPoliticaPanel,
    politica, setPolitica, politicaForm, setPoliticaForm, politicaStatus, setPoliticaStatus,
    cronState, setCronState, showAgendarForm, setShowAgendarForm, agendarForm, setAgendarForm,
    agendarStatus, setAgendarStatus, detalle, detalleLoading, planLoading, setPlanLoading,
    montoElegidoCentavos, setMontoElegidoCentavos, payerPhone, setPayerPhone, usarRfc, setUsarRfc,
    rfc, setRfc, loadingCobro, setLoadingCobro, cobroError, setCobroError, cobroActivo, setCobroActivo,
    waState, setWaState, showAgendaForm, setShowAgendaForm, agendaForm, setAgendaForm,
    agendaStatus, setAgendaStatus, showSheetBox, setShowSheetBox, sheetUrl, setSheetUrl,
    sheetStatus, setSheetStatus, chatInput, setChatInput, chatHistory, chatLoading, setChatLoading,
    appendChat, vapiPhone, setVapiPhone, vapiResult, setVapiResult,
    vapiPhonePreview: useMemo(() => parseMxPhonePreview(vapiPhone), [vapiPhone]),
    activeCuenta, activePlan, activeProntoPagoPct, saldoCuentaActiva, cuotaActivaCentavos,
    cuotaNumeroActual, totalCuotasPlan, montoACobrar, kpis,
    recargarVistas, cargarDetalle, renderCobroVisual, reiniciarDemo,
    wizardOpen, setWizardOpen, wizardMode, setWizardMode, wizardStep, setWizardStep,
    cerrarWizard, abrirMenuAyuda,
  };
}
