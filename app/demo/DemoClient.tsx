"use client";

/**
 * Tablero operativo de Saldado (/demo) — ORQUESTADOR.
 *
 * Mantiene todo el estado global de la pantalla, los handlers de API y la
 * suscripción ÚNICA de Supabase Realtime ("cuentas-demo"). La presentación se
 * divide en subcomponentes de `_components/` que reciben datos y callbacks por
 * props (sin abrir canales WebSocket adicionales).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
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
} from "./_components/types";
import CommandSidebar, { type NavId } from "./_components/CommandSidebar";
import CommandTopbar, { type TopView } from "./_components/CommandTopbar";
import KpiIntelligenceStrip from "./_components/KpiIntelligenceStrip";
import PoliticaCronStrip from "./_components/PoliticaCronStrip";
import IntegracionesPanel from "./_components/IntegracionesPanel";
import AgendaDeudores, { type AgendaFilter } from "./_components/AgendaDeudores";
import ExpedientePanel from "./_components/ExpedientePanel";
import CentralCobroPanel from "./_components/CentralCobroPanel";
import PilotoModal from "./_components/PilotoModal";
import PipelineView from "./_components/PipelineView";
import VozLogsView, { isFailedMessageLog } from "./_components/VozLogsView";
import CobrosCodiView from "./_components/CobrosCodiView";
import CfdiView from "./_components/CfdiView";

export type { Cuenta, ChannelStatus } from "./_components/types";

const THEME_STORAGE_KEY = "saldado_theme";

export default function DemoClient({
  initialCuentas,
  initialFacturasCount,
  initialPolitica,
  initialVistas,
  channels,
  configured,
  pilotoSlot,
}: {
  initialCuentas: Cuenta[];
  initialFacturasCount: number;
  initialPolitica: PoliticaCobranza;
  initialVistas: DemoVistasSnapshot;
  channels: ChannelStatus;
  configured: boolean;
  pilotoSlot?: ReactNode;
}) {
  const [cuentas, setCuentas] = useState<Cuenta[]>(initialCuentas);
  const [facturasCount, setFacturasCount] = useState<number>(initialFacturasCount);
  const [activeId, setActiveId] = useState<string | null>(initialCuentas[0]?.id ?? null);
  const [logs, setLogs] = useState<AuditLogItem[]>(initialVistas.logs);
  const [cobrosVista, setCobrosVista] = useState<CobroVistaItem[]>(initialVistas.cobros);
  const [facturasVista, setFacturasVista] = useState<FacturaVistaItem[]>(initialVistas.facturas);
  const [vistasLoading, setVistasLoading] = useState(false);

  // Command Center: tema Oscuro / Claro, navegación y modal de prueba rápida
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeView, setActiveView] = useState<TopView>("cobranza");
  const [activeNav, setActiveNav] = useState<NavId>("cobranza");
  const [showPilotoModal, setShowPilotoModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AgendaFilter>("todos");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
      }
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

  // Política configurable + motor autónomo (abierto por defecto en su pestaña)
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

  // Panel derecho: monto elegido (cuota o saldo total). El panel ya no usa pestañas;
  // setRightTab se conserva como no-op histórico para llamadas existentes.
  const [, setRightTab] = useState<"cobro" | "voz" | "ia">("cobro");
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

  // Simulador Chat IA (web) — persistido por cuenta en sessionStorage
  const [chatInput, setChatInput] = useState("");
  const [chatByCuenta, setChatByCuenta] = useState<Record<string, ChatItem[]>>({});
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("saldado_chat_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, ChatItem[]>;
        if (parsed && typeof parsed === "object") setChatByCuenta(parsed);
      }
    } catch {
      /* sessionStorage bloqueado */
    }
  }, []);

  const appendChat = useCallback((cuentaId: string, item: ChatItem) => {
    setChatByCuenta((prev) => {
      const next = { ...prev, [cuentaId]: [...(prev[cuentaId] ?? []), item] };
      try {
        window.sessionStorage.setItem("saldado_chat_v1", JSON.stringify(next));
      } catch {
        /* cuota excedida o bloqueado */
      }
      return next;
    });
  }, []);

  const chatHistory = useMemo(
    () => (activeId ? chatByCuenta[activeId] ?? [] : []),
    [chatByCuenta, activeId],
  );

  const twilioDegraded = useMemo(() => {
    const lastProactivo = logs.find(
      (l) => l.accion === "mensaje.proactivo" || l.accion === "twilio.mensaje",
    );
    return Boolean(lastProactivo && isFailedMessageLog(lastProactivo));
  }, [logs]);

  // Voz IA (Vapi)
  const [vapiPhone, setVapiPhone] = useState("");
  const [showPhoneEdit, setShowPhoneEdit] = useState(false);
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

  const recargarVistas = useCallback(async () => {
    setVistasLoading(true);
    try {
      const res = await fetch("/api/demo/vistas");
      const data = (await res.json()) as { ok?: boolean } & Partial<DemoVistasSnapshot>;
      if (res.ok && data.ok) {
        if (data.logs) setLogs(data.logs);
        if (data.cobros) setCobrosVista(data.cobros);
        if (data.facturas) {
          setFacturasVista(data.facturas);
          setFacturasCount((prev) => Math.max(prev, data.facturas?.length ?? 0));
        }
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
        setFacturasCount((prev) => Math.max(prev, data.abonos.filter((a) => a.factura).length));
      }
    } finally {
      setDetalleLoading(false);
    }
  }, []);

  // Al cambiar la cuenta seleccionada, reinicia formulario temporal (conservando su historial de chat).
  useEffect(() => {
    setError(null);
    setCobroActivo(null);
    setMontoElegidoCentavos(null);
    setWaState({ loading: false });
    setVapiResult({ phase: "idle" });
    setVerificadoMap({});
    if (!activeId) {
      setDetalle(null);
      return;
    }
    setVapiPhone("");
    setPayerPhone("");
    void cargarDetalle(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Supabase Realtime: actualiza cuentas, cobros, facturas y bitácora en un único canal.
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
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "facturas" },
        () => {
          setFacturasCount((n) => n + 1);
          void recargarVistas();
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
      const rawNueva = data.cuenta as Cuenta;
      const nueva: Cuenta = {
        ...rawNueva,
        cliente_tel: maskPhone(rawNueva.cliente_tel),
        has_phone: Boolean(rawNueva.cliente_tel),
      };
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
      const rawNueva = data.cuenta as Cuenta;
      const nueva: Cuenta = {
        ...rawNueva,
        cliente_tel: maskPhone(rawNueva.cliente_tel),
        has_phone: Boolean(rawNueva.cliente_tel),
      };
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

    const targetCuentaId = activeCuenta.id;
    setChatLoading(true);
    setError(null);
    appendChat(targetCuentaId, { role: "user", text: msg });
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
          cuentaId: targetCuentaId,
          mensaje: msg,
          metodo,
          ...(metodo === "pn" ? { payerPhone: cleanPhone } : {}),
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
    setRightTab("voz");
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

  function handleSelectView(nextView: TopView) {
    setActiveView(nextView);
    setActiveNav(nextView);
  }

  function handleSelectNav(nav: NavId) {
    setActiveNav(nav);
    setActiveView(nav);
    if (nav === "cobranza") {
      setStatusFilter("todos");
      setSearchQuery("");
    }
  }

  function abrirCuentaDesdeVista(cuentaId: string) {
    setActiveId(cuentaId);
    setActiveView("cobranza");
    setActiveNav("cobranza");
  }

  return (
    <div className="demo-shell" data-theme={theme}>
      <CommandSidebar activeNav={activeNav} onSelectNav={handleSelectNav} />

      <div className="cc-main">
        <CommandTopbar
          theme={theme}
          onToggleTheme={toggleTheme}
          activeView={activeView}
          onSelectView={handleSelectView}
          onOpenPiloto={() => setShowPilotoModal(true)}
          channels={channels}
          twilioDegraded={twilioDegraded}
        />

        <main
          className={`cc-content ${activeView !== "cobranza" ? "cc-content-scroll" : ""}`}
        >
          {activeView === "cobranza" && (
            <>
              <KpiIntelligenceStrip
                kpis={kpis}
                cuentas={cuentas}
                logs={logs}
                facturasCount={facturasCount}
                onCuentaCreada={(nueva) => {
                  setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
                  setActiveId(nueva.id);
                }}
              />

              <div className="cc-workspace">
                <section className="cc-col" aria-label="Agenda de deudores">
                  <AgendaDeudores
                    cuentas={cuentas}
                    activeId={activeId}
                    setActiveId={setActiveId}
                    configured={configured}
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    statusFilter={statusFilter}
                    setStatusFilter={setStatusFilter}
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
                    creatingDemo={creatingDemo}
                    crearCuentaDemo={crearCuentaDemo}
                  />
                </section>

                <section className="cc-col" aria-label="Flujo y expediente de cobranza">
                  <ExpedientePanel
                    activeCuenta={activeCuenta}
                    detalle={detalle}
                    detalleLoading={detalleLoading}
                    saldoCuentaActiva={saldoCuentaActiva}
                    montoACobrar={montoACobrar}
                    setMontoElegidoCentavos={setMontoElegidoCentavos}
                    setCobroActivo={setCobroActivo}
                    cargarDetalle={cargarDetalle}
                    showAgendarForm={showAgendarForm}
                    setShowAgendarForm={setShowAgendarForm}
                    agendarForm={agendarForm}
                    setAgendarForm={setAgendarForm}
                    agendarStatus={agendarStatus}
                    agendarSeguimiento={agendarSeguimiento}
                    cancelarSeguimiento={cancelarSeguimiento}
                    cronState={cronState}
                    correrCron={correrCron}
                    verificadoMap={verificadoMap}
                    verificarMerkleAbono={verificarMerkleAbono}
                    cobroActivo={cobroActivo}
                    vapiPhase={vapiResult.phase}
                    chatHistory={chatHistory}
                  />
                </section>

                <section className="cc-col" aria-label="Central de cobros CoDi y acciones">
                  <CentralCobroPanel
                    activeCuenta={activeCuenta}
                    saldoCuentaActiva={saldoCuentaActiva}
                    montoACobrar={montoACobrar}
                    metodo={metodo}
                    setMetodo={setMetodo}
                    payerPhone={payerPhone}
                    setPayerPhone={setPayerPhone}
                    usarRfc={usarRfc}
                    setUsarRfc={setUsarRfc}
                    rfc={rfc}
                    setRfc={setRfc}
                    loading={loading}
                    error={error}
                    generarCobro={generarCobro}
                    cobroActivo={cobroActivo}
                    copiedLink={copiedLink}
                    setCopiedLink={setCopiedLink}
                    vapiPhone={vapiPhone}
                    setVapiPhone={setVapiPhone}
                    vapiPhonePreview={vapiPhonePreview}
                    showPhoneEdit={showPhoneEdit}
                    setShowPhoneEdit={setShowPhoneEdit}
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
            <PipelineView cuentas={cuentas} onSelectCuenta={abrirCuentaDesdeVista} />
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
            />
          )}

          {activeView === "integraciones" && (
            <IntegracionesPanel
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

      <PilotoModal open={showPilotoModal} onClose={() => setShowPilotoModal(false)}>
        {pilotoSlot}
      </PilotoModal>
    </div>
  );
}
