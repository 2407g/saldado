"use client";

/**
 * Vista "Cobro recurrente" (mandato Pix MX): crear, listar y revocar
 * autorizaciones recurrentes. Autocontenida: habla directo con
 * `/api/autorizaciones`. Sin cabecera admin la mutación es efímera
 * (`sessionOnly`), así el jurado puede probar el flujo completo en /demo.
 */
import { useCallback, useEffect, useState } from "react";
import { CalendarIcon } from "@/components/Icons";

interface AutorizacionItem {
  id: string;
  clienteNombre: string;
  clienteTel?: string | null;
  concepto: string;
  montoCentavos: number;
  montoMaxCentavos?: number | null;
  diaCobro: number;
  canal: "whatsapp" | "voz";
  estatus: "activa" | "revocada" | "pausada";
  proximoCobro: string;
  ciclosCobrados: number;
  /** "demo" = creado directo en /demo (sin verificación real de teléfono).
   * Solo estos mandatos pueden usar "Simular fecha de corte hoy". */
  consentimientoCanal?: string;
}

const mxn = (c: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);
const fechaLarga = (iso: string) => {
  const t = Date.parse(`${iso}T12:00:00-06:00`);
  return Number.isFinite(t)
    ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric" }).format(new Date(t))
    : iso;
};

interface FormState {
  clienteNombre: string;
  telefono: string;
  concepto: string;
  montoPesos: string;
  diaCobro: string;
  canal: "whatsapp" | "voz";
}
const FORM_INICIAL: FormState = { clienteNombre: "", telefono: "", concepto: "", montoPesos: "", diaCobro: "1", canal: "whatsapp" };

export default function AutorizacionesView() {
  const [lista, setLista] = useState<AutorizacionItem[]>([]);
  const [form, setForm] = useState<FormState>(FORM_INICIAL);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<{ loading: boolean; ok?: string; err?: string }>({ loading: false });
  const [sessionOnly, setSessionOnly] = useState(false);
  const [enlace, setEnlace] = useState<{ loading: boolean; url?: string; err?: string }>({ loading: false });
  const [simulando, setSimulando] = useState<Set<string>>(new Set());

  async function generarEnlace() {
    const monto = Number(form.montoPesos);
    if (form.clienteNombre.trim().length < 2 || !Number.isFinite(monto) || monto < 0.01) {
      setEnlace({ loading: false, err: "Completa nombre y monto para generar el enlace." });
      return;
    }
    setEnlace({ loading: true });
    try {
      const res = await fetch("/api/autorizaciones/preparar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteNombre: form.clienteNombre.trim(),
          telefono: form.telefono.trim(),
          concepto: form.concepto.trim(),
          montoPesos: monto,
          diaCobro: Number(form.diaCobro) || 1,
          canal: form.canal,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; detail?: string };
      if (res.status === 403) {
        throw new Error("Generar enlaces requiere la clave del negocio (admin). En la demo usa “Activar mandato”.");
      }
      if (!res.ok || !data.ok || !data.url) throw new Error(data.detail ?? "No se pudo generar el enlace.");
      setEnlace({ loading: false, url: data.url });
    } catch (err) {
      setEnlace({ loading: false, err: err instanceof Error ? err.message : "Error al generar el enlace." });
    }
  }

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/autorizaciones");
      const data = (await res.json().catch(() => ({}))) as { autorizaciones?: AutorizacionItem[] };
      if (Array.isArray(data.autorizaciones) && data.autorizaciones.length) {
        setLista(data.autorizaciones);
      }
    } catch {
      /* lista local si el GET no está disponible */
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function crear() {
    const monto = Number(form.montoPesos);
    if (form.clienteNombre.trim().length < 2 || !Number.isFinite(monto) || monto < 0.01) {
      setStatus({ loading: false, err: "Completa nombre y monto válido (≥ $0.01)." });
      return;
    }
    if (!consent) {
      setStatus({ loading: false, err: "Marca el consentimiento del cliente para activar el mandato." });
      return;
    }
    setStatus({ loading: true });
    try {
      const res = await fetch("/api/autorizaciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteNombre: form.clienteNombre.trim(),
          telefono: form.telefono.trim(),
          concepto: form.concepto.trim(),
          montoPesos: monto,
          diaCobro: Number(form.diaCobro) || 1,
          canal: form.canal,
          consentimiento: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        detail?: string;
        sessionOnly?: boolean;
        autorizacion?: AutorizacionItem;
      };
      if (!res.ok || !data.ok || !data.autorizacion) {
        throw new Error(data.detail ?? "No se pudo crear el mandato.");
      }
      setLista((prev) => [data.autorizacion as AutorizacionItem, ...prev]);
      setSessionOnly(Boolean(data.sessionOnly));
      setForm(FORM_INICIAL);
      setConsent(false);
      setStatus({
        loading: false,
        ok: data.sessionOnly
          ? "Mandato creado en esta sesión de prueba (no se persiste sin admin)."
          : "Mandato activo. El cron generará el cobro CoDi cada mes.",
      });
    } catch (err) {
      setStatus({ loading: false, err: err instanceof Error ? err.message : "Error al crear el mandato." });
    }
  }

  async function revocar(id: string) {
    setStatus({ loading: true });
    try {
      const res = await fetch(`/api/autorizaciones/${id}/revocar`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: string };
      if (!res.ok || !data.ok) throw new Error(data.detail ?? "No se pudo revocar.");
      setLista((prev) => prev.map((a) => (a.id === id ? { ...a, estatus: "revocada" } : a)));
      setStatus({ loading: false, ok: "Mandato revocado: no se generarán más cobros." });
    } catch (err) {
      setStatus({ loading: false, err: err instanceof Error ? err.message : "Error al revocar." });
    }
  }

  // "Simular fecha de corte hoy": dispara el cron real de ESTE mandato en el
  // acto (nunca un timer de segundos — el modelo de datos es por día), solo
  // para mandatos consentimientoCanal === "demo". Ver candado real en
  // POST /api/autorizaciones/[id]/simular-corte.
  async function simularCorte(id: string) {
    setSimulando((prev) => new Set(prev).add(id));
    try {
      const res = await fetch(`/api/autorizaciones/${id}/simular-corte`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        detail?: string;
        resultado?: { estatus: string; detalle: string };
      };
      if (!res.ok || !data.ok || !data.resultado) throw new Error(data.detail ?? "No se pudo simular el corte.");
      if (data.resultado.estatus === "ejecutado") {
        setStatus({ loading: false, ok: `Corte simulado — cron real disparado: ${data.resultado.detalle}` });
        await cargar();
      } else {
        setStatus({ loading: false, err: `El cron real respondió sin ejecutar: ${data.resultado.detalle}` });
      }
    } catch (err) {
      setStatus({ loading: false, err: err instanceof Error ? err.message : "Error al simular el corte." });
    } finally {
      setSimulando((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <div className="cc-panel" style={{ padding: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <CalendarIcon size={20} />
        <h1 style={{ fontSize: 20, margin: 0, letterSpacing: "-0.02em" }}>Cobro recurrente · CoDi MX</h1>
      </div>
      <p className="hint" style={{ fontSize: 12.5, margin: "0 0 14px", maxWidth: "70ch" }}>
        El cliente autoriza una vez y cada mes se genera el cobro CoDi solo, con aviso por WhatsApp. No es
        débito automático: el cliente aprueba cada cobro en su app bancaria (CoDi), y puede cancelar cuando
        quiera respondiendo <strong>BAJA</strong>.
      </p>

      {/* Alta de mandato */}
      <div className="receipt-box" style={{ marginTop: 0, padding: 14 }}>
        <strong style={{ fontSize: 13 }}>Nueva autorización</strong>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <input
            className="input"
            placeholder="Nombre del cliente"
            value={form.clienteNombre}
            onChange={(e) => setForm((p) => ({ ...p, clienteNombre: e.target.value }))}
          />
          <input
            className="input"
            type="tel"
            placeholder="Celular MX (10 dígitos, opcional)"
            value={form.telefono}
            onChange={(e) => setForm((p) => ({ ...p, telefono: e.target.value }))}
          />
          <input
            className="input"
            placeholder="Concepto (ej. Mensualidad gimnasio)"
            value={form.concepto}
            onChange={(e) => setForm((p) => ({ ...p, concepto: e.target.value }))}
          />
          <input
            className="input"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="Monto mensual MXN"
            value={form.montoPesos}
            onChange={(e) => setForm((p) => ({ ...p, montoPesos: e.target.value }))}
          />
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--cc-muted)" }}>
            Día de cobro (1-28)
            <input
              className="input"
              type="number"
              min="1"
              max="28"
              value={form.diaCobro}
              onChange={(e) => setForm((p) => ({ ...p, diaCobro: e.target.value }))}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--cc-muted)" }}>
            Canal de aviso
            <select
              className="input"
              value={form.canal}
              onChange={(e) => setForm((p) => ({ ...p, canal: e.target.value as "whatsapp" | "voz" }))}
            >
              <option value="whatsapp">WhatsApp / SMS</option>
              <option value="voz">Voz IA</option>
            </select>
          </label>
        </div>

        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "10px 0 0", fontSize: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            El cliente <strong>autorizó</strong> el cobro recurrente de este monto cada mes (consentimiento
            registrado y revocable, conforme a la LFPDPPP).
          </span>
        </label>

        <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn btn-sm" type="button" disabled={status.loading} onClick={() => void crear()}>
            {status.loading ? "Guardando…" : "Activar mandato"}
          </button>
          <button className="btn btn-secondary btn-sm" type="button" disabled={enlace.loading} onClick={() => void generarEnlace()}>
            {enlace.loading ? "Generando…" : "Generar enlace para WhatsApp"}
          </button>
          {status.ok && <span style={{ fontSize: 11.5, color: "var(--cc-ok)" }}>{status.ok}</span>}
          {status.err && <span style={{ fontSize: 11.5, color: "var(--cc-danger)" }}>{status.err}</span>}
        </div>

        {enlace.url && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: "var(--cc-bg-soft, rgba(52,211,153,0.08))", border: "1px solid rgba(52,211,153,0.3)" }}>
            <div style={{ fontSize: 11, color: "var(--cc-muted)", marginBottom: 4 }}>Comparte este enlace con el cliente por WhatsApp:</div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input className="input" readOnly value={enlace.url} style={{ fontSize: 11 }} onFocus={(e) => e.currentTarget.select()} />
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(enlace.url ?? "");
                  setEnlace((p) => ({ ...p, err: undefined }));
                }}
              >
                Copiar
              </button>
            </div>
          </div>
        )}
        {enlace.err && <p className="hint" style={{ fontSize: 11.5, color: "var(--cc-danger)", marginTop: 8, marginBottom: 0 }}>{enlace.err}</p>}
      </div>

      {/* Lista de mandatos */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
        {lista.length === 0 ? (
          <p className="hint" style={{ fontSize: 12 }}>
            Aún no hay autorizaciones. Crea una arriba para ver el cobro recurrente en acción.
          </p>
        ) : (
          lista.map((a) => {
            const revocada = a.estatus === "revocada";
            return (
              <div
                key={a.id}
                className="receipt-box"
                style={{ marginTop: 0, padding: 12, opacity: revocada ? 0.55 : 1 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{a.clienteNombre}</div>
                    <div style={{ fontSize: 12, color: "var(--cc-muted)", marginTop: 2 }}>
                      {a.concepto} · <strong className="tabular">{mxn(a.montoCentavos)}</strong>/mes · día {a.diaCobro}
                      {a.clienteTel ? ` · ${a.clienteTel}` : ""}
                    </div>
                    <div style={{ fontSize: 11, color: revocada ? "var(--cc-danger)" : "var(--cc-ok)", marginTop: 3 }}>
                      {revocada
                        ? "Revocado · sin cobros futuros"
                        : `Próximo cobro: ${fechaLarga(a.proximoCobro)}${a.ciclosCobrados ? ` · ${a.ciclosCobrados} ciclos` : ""}`}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                    <span className={`cc-ocr-chip`} style={{ color: revocada ? "var(--cc-muted)" : "var(--cc-ok)" }}>
                      {revocada ? "revocado" : "activo"}
                    </span>
                    {!revocada && a.consentimientoCanal === "demo" && (
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        disabled={simulando.has(a.id)}
                        onClick={() => void simularCorte(a.id)}
                        title="Dispara el cron real de cobro CoDi para este mandato, hoy mismo — no un acelerador de tiempo, es el mismo motor autónomo del día de corte real"
                      >
                        {simulando.has(a.id) ? "Simulando…" : "Simular fecha de corte hoy"}
                      </button>
                    )}
                    {!revocada && (
                      <button className="btn btn-secondary btn-sm" type="button" onClick={() => void revocar(a.id)}>
                        Revocar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {sessionOnly && lista.length > 0 && (
        <p className="hint" style={{ fontSize: 11, color: "var(--cc-muted)", marginTop: 10 }}>
          Modo demo: estos mandatos viven en tu sesión. Con la clave de administrador se persisten y el cron
          diario genera el cobro CoDi real cada mes.
        </p>
      )}
    </div>
  );
}
