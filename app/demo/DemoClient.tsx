"use client";

/**
 * Tablero demo split-screen de Saldado.
 *
 * - KPIs CFO en vivo (cartera, recuperado, ahorro CoDi 0% vs tarjeta 4.176%, CFDIs).
 * - Izquierda: cartera vencida + crear cuenta demo $1.00 + sync desde Google Sheet/CSV.
 * - Derecha: 3 métodos CoDi (QR / Push / Enlace), switch opcional de RFC,
 *   Cerebro de Cobranza conversacional, Voz IA (Vapi) y Recibo + CFDI + Merkle SHA-256.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { supabaseBrowser } from "@/lib/supabase-browser";

export interface Cuenta {
  id: string;
  cliente_nombre: string;
  cliente_tel?: string | null;
  concepto: string;
  monto_centavos: number;
  estatus: "vigente" | "vencida" | "en_cobro" | "pagada" | "cancelada";
  origen?: string | null;
  vence_el?: string | null;
}

interface ReciboResponse {
  ok: boolean;
  cuenta: {
    id: string;
    clienteNombre: string;
    concepto: string;
    montoCentavos: number;
    estatus: string;
  };
  cobro: {
    id: string;
    metodo: string;
    numRef: string;
    montoCentavos: number;
    codiQrId: string | null;
    peyTransactionId: string | null;
    pagadoEl: string | null;
  };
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
    leaves: Array<{ label: string; hash: string }>;
  };
  verificado: boolean | null;
}

interface ChatItem {
  role: "user" | "bot";
  text: string;
  badge?: string;
}

export interface ChannelStatus {
  codiLive: boolean;
  cfdiFacturapi: boolean;
  claudeIa: boolean;
  vozVapi: boolean;
  mensajeriaTwilio: boolean;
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

// Comisión típica agregador tarjeta México: 3.6% + IVA (16%) = 4.176% vs CoDi 0%.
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
  channels,
  configured,
}: {
  initialCuentas: Cuenta[];
  initialFacturasCount: number;
  channels: ChannelStatus;
  configured: boolean;
}) {
  const [cuentas, setCuentas] = useState<Cuenta[]>(initialCuentas);
  const [facturasCount, setFacturasCount] = useState<number>(initialFacturasCount);
  const [activeId, setActiveId] = useState<string | null>(initialCuentas[0]?.id ?? null);
  const [rightTab, setRightTab] = useState<"cobro" | "ia" | "voz">("cobro");
  const [metodo, setMetodo] = useState<"qr" | "pn" | "enlace">("qr");
  const [payerPhone, setPayerPhone] = useState("");
  const [usarRfc, setUsarRfc] = useState(false);
  const [rfc, setRfc] = useState({
    tax_id: "",
    legal_name: "",
    tax_system: "612",
    zip: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cobroActivo, setCobroActivo] = useState<CobroActivo | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Recibo + Merkle de cuenta pagada
  const [recibo, setRecibo] = useState<ReciboResponse | null>(null);
  const [reciboLoading, setReciboLoading] = useState(false);
  const [merkleVerified, setMerkleVerified] = useState<boolean | null>(null);

  // Herramientas de cartera (demo + sheet sync)
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [showSheetBox, setShowSheetBox] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetStatus, setSheetStatus] = useState<{ loading: boolean; msg?: string; err?: string }>({
    loading: false,
  });

  // Cerebro de Cobranza (chat)
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatItem[]>([]);
  const [chatLoading, setChatLoading] = useState(false);

  // Vapi (voz)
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

  const kpis = useMemo(() => {
    const porCobrarCentavos = cuentas
      .filter((c) => c.estatus === "vencida" || c.estatus === "en_cobro")
      .reduce((acc, c) => acc + Number(c.monto_centavos), 0);
    const pagadas = cuentas.filter((c) => c.estatus === "pagada");
    const recuperadoCentavos = pagadas.reduce((acc, c) => acc + Number(c.monto_centavos), 0);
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

  const cargarRecibo = useCallback(async (cuentaId: string, verifyRoot?: string) => {
    setReciboLoading(true);
    try {
      const qs = verifyRoot ? `?verify=${encodeURIComponent(verifyRoot)}` : "";
      const res = await fetch(`/api/cuentas/${cuentaId}/recibo${qs}`);
      const data = (await res.json()) as ReciboResponse;
      if (res.ok && data.ok) {
        setRecibo(data);
        if (verifyRoot) setMerkleVerified(data.verificado);
        if (data.factura) {
          setFacturasCount((prev) => Math.max(prev, 1));
        }
      }
    } finally {
      setReciboLoading(false);
    }
  }, []);

  // Al seleccionar otra cuenta, prellena el teléfono y limpia el estado de llamada anterior.
  useEffect(() => {
    setVapiResult({ phase: "idle" });
    const cuenta = cuentas.find((c) => c.id === activeId);
    if (cuenta) {
      setVapiPhone((cuenta.cliente_tel ?? "").replace(/^\+52/, ""));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Al cambiar de cuenta activa o pasar a pagada, cargar recibo automáticamente.
  useEffect(() => {
    setError(null);
    setMerkleVerified(null);
    if (!activeCuenta) {
      setRecibo(null);
      return;
    }
    if (activeCuenta.estatus === "pagada") {
      void cargarRecibo(activeCuenta.id);
    } else {
      setRecibo(null);
    }
  }, [activeCuenta, cargarRecibo]);

  // Supabase Realtime: UPDATE e INSERT en cuentas_por_cobrar + INSERT en cobros (tool calling Vapi).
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
            prev.map((c) => (c.id === row.id ? { ...c, estatus: row.estatus, monto_centavos: row.monto_centavos } : c)),
          );
          if (row.id === activeId && row.estatus === "en_cobro") {
            setVapiResult((prev) =>
              prev.phase === "in_call" ? { ...prev, phase: "cobro_enviado" } : prev,
            );
          }
          if (row.estatus === "pagada" && row.id === activeId) {
            void cargarRecibo(row.id);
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
        },
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [configured, activeId, cargarRecibo]);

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

  async function renderCobroVisual(data: {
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
  }, fallbackMontoCentavos: number) {
    const qrDataUrl = data.qrPayload
      ? await QRCode.toDataURL(data.qrPayload, { margin: 1, width: 230 })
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

  async function generarCobro(cuenta: Cuenta, metodoElegido: "qr" | "pn" | "enlace" = metodo) {
    setLoading(true);
    setError(null);
    setActiveId(cuenta.id);
    setRightTab("cobro");
    setCobroActivo(null);

    try {
      const cleanPhone = payerPhone.replace(/\D/g, "");
      if (metodoElegido === "pn" && !/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Para Push CoDi ingresa un teléfono de 10 dígitos.");
      }
      const receptor = buildReceptorPayload();

      const res = await fetch("/api/cobros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: cuenta.id,
          metodo: metodoElegido,
          ...(metodoElegido === "pn" ? { payerPhone: cleanPhone } : {}),
          ...(receptor ? { receptor } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo generar el cobro");

      await renderCobroVisual(data, cuenta.monto_centavos);
      setCuentas((prev) => prev.map((c) => (c.id === cuenta.id ? { ...c, estatus: "en_cobro" } : c)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error generando cobro");
    } finally {
      setLoading(false);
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
      setCobroActivo(null);
      setRightTab("cobro");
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

  return (
    <div>
      {/* ── Estado de canales en producción ── */}
      <div className="channel-bar">
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".02em" }}>
          Saldado Producción · Taller Mecánico Torres
        </div>
        <div className="channel-list">
          <span className="channel-pill">
            <span className={`dot ${channels.codiLive ? "dot-on" : "dot-standby"}`} />
            CoDi Live {channels.codiLive ? "Activo" : "Pendiente"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.cfdiFacturapi ? "dot-on" : "dot-standby"}`} />
            CFDI 4.0 {channels.cfdiFacturapi ? "Activo" : "Pendiente"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.claudeIa ? "dot-on" : "dot-standby"}`} />
            Claude IA {channels.claudeIa ? "Live" : "Motor Determinista"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.vozVapi ? "dot-on" : "dot-standby"}`} />
            Voz Vapi {channels.vozVapi ? "Live" : "Listo (dry-run)"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.mensajeriaTwilio ? "dot-on" : "dot-standby"}`} />
            Mensajería Twilio {channels.mensajeriaTwilio ? "Live" : "Opcional"}
          </span>
        </div>
      </div>

      {/* ── KPIs CFO en vivo ── */}
      <header className="kpi-bar">
        <div className="kpi-card">
          <div className="kpi-label">Cartera por cobrar</div>
          <div className="kpi-value">{mxn(kpis.porCobrarCentavos)}</div>
          <div className="kpi-sub">
            {cuentas.filter((c) => c.estatus === "vencida" || c.estatus === "en_cobro").length} cuentas activas
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recuperado en vivo</div>
          <div className="kpi-value" style={{ color: "var(--ok)" }}>{mxn(kpis.recuperadoCentavos)}</div>
          <div className="kpi-sub">{kpis.pagadasCount} cuentas liquidadas por CoDi</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ahorro en comisiones (CoDi 0%)</div>
          <div className="kpi-value" style={{ color: "var(--accent)" }}>
            {mxn(kpis.ahorroRealCentavos + kpis.ahorroProyectadoCentavos)}
          </div>
          <div className="kpi-sub">
            vs tarjeta 4.176% ({mxn(kpis.ahorroRealCentavos)} ya ahorrado)
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">CFDIs 4.0 timbrados</div>
          <div className="kpi-value">{facturasCount}</div>
          <div className="kpi-sub">Timbrado automático al webhook</div>
        </div>
      </header>

      <div className="split">
        {/* ── Izquierda: cartera ── */}
        <section className="pane pane-left">
          <div className="brand">
            <h1>Saldado</h1>
            <span>cobrador autónomo · Taller Mecánico Torres</span>
          </div>
          <p className="subtitle">
            Cuentas por cobrar vía CoDi (producción real pey). Al liquidar, salta a PAGADO y timbra CFDI 4.0.
          </p>

          <div className="toolbar">
            <button className="btn" type="button" disabled={creatingDemo} onClick={crearCuentaDemo}>
              {creatingDemo ? "Creando…" : "+ Crear cuenta demo ($1.00)"}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => setShowSheetBox((v) => !v)}
            >
              {showSheetBox ? "Ocultar Sheet" : "Sincronizar cartera (Sheet)"}
            </button>
          </div>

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
                  Importar URL
                </button>
              </div>
              <button
                className="btn btn-secondary"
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
                Supabase aún no está configurado. Aplica las migraciones y carga las llaves en{" "}
                <code>.env.local</code> para ver la cartera demo.
              </p>
            </div>
          )}

          {cuentas.map((c) => {
            const isActive = c.id === activeId;
            return (
              <div className={`card ${isActive ? "card-active" : ""}`} key={c.id}>
                <div className="card-row">
                  <div>
                    <div className="cliente">
                      {c.cliente_nombre}
                      {c.origen && <span className="pill">{c.origen}</span>}
                    </div>
                    <div className="concepto">{c.concepto}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="monto">{mxn(c.monto_centavos)}</div>
                    <span className={`badge badge-${c.estatus}`}>{c.estatus}</span>
                  </div>
                </div>
                <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {c.estatus === "pagada" ? (
                    <button
                      className="btn btn-ok"
                      type="button"
                      onClick={() => {
                        setActiveId(c.id);
                        void cargarRecibo(c.id);
                      }}
                    >
                      Ver recibo y CFDI ✓
                    </button>
                  ) : (
                    <>
                      <button
                        className="btn"
                        type="button"
                        disabled={loading}
                        onClick={() => generarCobro(c)}
                      >
                        Enviar cobro CoDi
                      </button>
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => {
                          setActiveId(c.id);
                          setRightTab("ia");
                          setChatHistory([]);
                          setCobroActivo(null);
                        }}
                      >
                        Negociar IA
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        {/* ── Derecha: vista del cliente / agente / recibo ── */}
        <section className="pane pane-right">
          <div className="pay-box">
            {!activeCuenta && (
              <p className="hint">Selecciona una cuenta de la izquierda para cobrar, negociar o ver el recibo CFDI.</p>
            )}

            {activeCuenta && activeCuenta.estatus === "pagada" && (
              <div>
                <div className="paid">PAGADO ✓</div>
                <p className="hint">
                  {activeCuenta.cliente_nombre} · <strong>{mxn(activeCuenta.monto_centavos)}</strong>
                </p>

                {reciboLoading && <p className="hint">Cargando comprobante fiscal y Merkle…</p>}

                {recibo && (
                  <div className="receipt-box">
                    <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
                      Comprobante CoDi + CFDI 4.0 + Recibo Verificable
                    </div>
                    <div className="kv">
                      <span>Transacción pey</span>
                      <code>{recibo.cobro.peyTransactionId ?? "—"}</code>
                    </div>
                    <div className="kv">
                      <span>ID QR CoDi / Ref</span>
                      <code>{recibo.cobro.codiQrId ?? "—"} · #{recibo.cobro.numRef}</code>
                    </div>
                    <div className="kv">
                      <span>UUID CFDI 4.0</span>
                      <code>{recibo.factura?.uuidCfdi ?? "Pendiente"}</code>
                    </div>
                    <div className="kv">
                      <span>Receptor RFC</span>
                      <code>{recibo.factura?.receptorRfc ?? "XAXX010101000"}</code>
                    </div>
                    <div className="kv">
                      <span>Merkle Root (SHA-256 TS)</span>
                      <code>{recibo.merkle.root}</code>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                      {recibo.factura && (
                        <>
                          <a className="btn" href={recibo.factura.pdfUrl} target="_blank" rel="noreferrer">
                            Descargar PDF
                          </a>
                          <a className="btn btn-secondary" href={recibo.factura.xmlUrl} target="_blank" rel="noreferrer">
                            Descargar XML
                          </a>
                        </>
                      )}
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => cargarRecibo(activeCuenta.id, recibo.merkle.root)}
                      >
                        Verificar integridad
                      </button>
                    </div>

                    {merkleVerified === true && (
                      <p className="hint" style={{ color: "var(--ok)", marginTop: 10, marginBottom: 0 }}>
                        ✓ Integridad verificada criptográficamente ({recibo.merkle.algorithm}).
                      </p>
                    )}
                    {merkleVerified === false && (
                      <p className="hint" style={{ color: "var(--danger)", marginTop: 10, marginBottom: 0 }}>
                        El hash Merkle no coincide con los registros actuales.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeCuenta && activeCuenta.estatus !== "pagada" && (
              <div>
                <p className="hint" style={{ marginTop: 0 }}>
                  <strong>{activeCuenta.cliente_nombre}</strong> · {activeCuenta.concepto} ·{" "}
                  <strong>{mxn(activeCuenta.monto_centavos)}</strong>
                </p>

                <div className="tabs" style={{ justifyContent: "center" }}>
                  <button
                    className={`tab ${rightTab === "cobro" ? "tab-active" : ""}`}
                    type="button"
                    onClick={() => setRightTab("cobro")}
                  >
                    Cobro CoDi
                  </button>
                  <button
                    className={`tab ${rightTab === "ia" ? "tab-active" : ""}`}
                    type="button"
                    onClick={() => setRightTab("ia")}
                  >
                    Cerebro IA (Negociación)
                  </button>
                  <button
                    className={`tab ${rightTab === "voz" ? "tab-active" : ""}`}
                    type="button"
                    onClick={() => setRightTab("voz")}
                  >
                    Voz IA (Vapi)
                  </button>
                </div>

                {/* Selector método CoDi + Switch RFC compartidos para Cobro e IA */}
                {rightTab !== "voz" && (
                  <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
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
                      <span>Quiero factura con mi RFC (si no, timbra a Público en General XAXX010101000)</span>
                    </label>

                    {usarRfc && (
                      <div className="form-grid">
                        <input
                          className="input"
                          placeholder="RFC (ej. XAXX010101000)"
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
                          placeholder="Código postal (5 díg.)"
                          maxLength={5}
                          value={rfc.zip}
                          onChange={(e) => setRfc((p) => ({ ...p, zip: e.target.value }))}
                        />
                      </div>
                    )}

                    {rightTab === "cobro" && (
                      <button
                        className="btn"
                        type="button"
                        disabled={loading}
                        style={{ width: "100%", marginTop: 10 }}
                        onClick={() => generarCobro(activeCuenta, metodo)}
                      >
                        {loading
                          ? "Generando cobro CoDi…"
                          : `Generar ${metodo === "qr" ? "QR CoDi" : metodo === "pn" ? "Push CoDi" : "Enlace de pago"}`}
                      </button>
                    )}
                  </div>
                )}

                {/* Tab Cerebro IA */}
                {rightTab === "ia" && (
                  <div className="chat-box" style={{ marginBottom: 12 }}>
                    <div className="chips">
                      {[
                        "¿Puedo pagarlo en 2 pagos?",
                        "Si pago hoy ¿hay descuento?",
                        "Pago el total ahora",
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
                        placeholder="Escribe como el cliente (ej. 'lo divido en 3 pagos')…"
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
                        {chatLoading ? "…" : "Negociar"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Tab Voz IA (Vapi) */}
                {rightTab === "voz" && (
                  <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>
                        Llamada saliente con Voz IA (Vapi + CoDi en vivo)
                      </div>
                      {vapiResult.phase === "dialing" && (
                        <span className="badge badge-en_cobro">Marcando…</span>
                      )}
                      {vapiResult.phase === "in_call" && (
                        <span className="badge badge-en_cobro">En llamada</span>
                      )}
                      {vapiResult.phase === "cobro_enviado" && (
                        <span className="badge badge-pagada">Cobro CoDi enviado ✓</span>
                      )}
                      {vapiResult.phase === "dry_run" && (
                        <span className="pill">Modo seguro (dry_run)</span>
                      )}
                    </div>

                    <p className="hint" style={{ marginTop: 0 }}>
                      Edita el número destino (10 dígitos MX). Al acordar el pago en llamada, Vapi dispara el cobro CoDi real vía <code>generar_cobro_codi</code>.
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
                        {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar y cobrar CoDi"}
                      </button>
                    </div>

                    <p className="hint" style={{ fontSize: 11, marginTop: 6, marginBottom: 0 }}>
                      {vapiPhonePreview
                        ? `Normalizado → Vapi: ${vapiPhonePreview.e164} · Pey Push CoDi: ${vapiPhonePreview.local10}`
                        : "Ingresa un teléfono mexicano válido de 10 dígitos para habilitar la llamada."}
                    </p>

                    {vapiResult.phase === "in_call" && (
                      <div className="receipt-box" style={{ background: "var(--panel-2)", marginTop: 10 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, color: "var(--warn)" }}>
                          ● En llamada en vivo {vapiResult.callId ? `(ID: ${vapiResult.callId})` : ""}
                        </div>
                        <p className="hint" style={{ marginBottom: 0, marginTop: 4 }}>
                          Esperando acuerdo verbal del cliente. Cuando el agente invoque CoDi, esta tarjeta se actualizará en vivo.
                        </p>
                      </div>
                    )}

                    {vapiResult.phase === "cobro_enviado" && (
                      <div className="receipt-box" style={{ background: "var(--panel-2)", borderColor: "var(--ok)", marginTop: 10 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: "var(--ok)" }}>
                          ✓ Cobro CoDi enviado durante la llamada
                        </div>
                        {vapiResult.cobroLive && (
                          <p className="hint" style={{ marginBottom: 0, marginTop: 4 }}>
                            {mxn(vapiResult.cobroLive.montoCentavos)} · Método{" "}
                            <strong>{vapiResult.cobroLive.metodo === "pn" ? "Push CoDi" : "Enlace"}</strong> · Ref. #{vapiResult.cobroLive.numRef}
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

                {error && <p className="hint" style={{ color: "var(--danger)" }}>Error: {error}</p>}

                {/* Resultado visual del cobro CoDi generado */}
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
                        ✓ SMS con enlace de pago enviado automáticamente vía Twilio.
                      </p>
                    )}

                    {cobroActivo.paymentUrl && (
                      <div style={{ marginTop: 10 }}>
                        <div className="pay-link" style={{ marginBottom: 8 }}>{cobroActivo.paymentUrl}</div>
                        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                          <Link className="btn" href={`/pagar/${cobroActivo.cobroId}`}>
                            Abrir página de pago
                          </Link>
                          <button
                            className="btn btn-secondary"
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(cobroActivo.paymentUrl ?? "");
                              setCopiedLink(true);
                              setTimeout(() => setCopiedLink(false), 2000);
                            }}
                          >
                            {copiedLink ? "Enlace copiado ✓" : "Copiar enlace"}
                          </button>
                        </div>
                      </div>
                    )}

                    <p className="hint" style={{ marginBottom: 0, marginTop: 10 }}>
                      Al pagar desde tu app bancaria, esta pantalla cambia sola a PAGADO ✓ vía Realtime.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
