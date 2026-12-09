"use client";

/**
 * Pantalla de confirmación del cliente para el cobro recurrente.
 * Muestra el detalle y, al autorizar, persiste el mandato vía
 * `POST /api/autorizaciones/confirmar` (el token firmado es la prueba).
 */
import { useState } from "react";

const mxn = (c: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);
const fechaLarga = (iso: string) => {
  const t = Date.parse(`${iso}T12:00:00-06:00`);
  return Number.isFinite(t)
    ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric" }).format(new Date(t))
    : iso;
};

export default function ConfirmarAutorizacion({
  token,
  negocio,
  clienteNombre,
  concepto,
  montoCentavos,
  diaCobro,
  telefonoEnmascarado,
}: {
  token: string;
  negocio: string;
  clienteNombre: string;
  concepto: string;
  montoCentavos: number;
  diaCobro: number;
  telefonoEnmascarado: string;
}) {
  const [estado, setEstado] = useState<{ loading: boolean; err?: string; ok?: { proximoCobro: string } }>({ loading: false });

  async function autorizar() {
    setEstado({ loading: true });
    try {
      const res = await fetch("/api/autorizaciones/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: string; proximoCobro?: string };
      if (!res.ok || !data.ok) throw new Error(data.detail ?? "No se pudo registrar tu autorización.");
      setEstado({ loading: false, ok: { proximoCobro: data.proximoCobro ?? "" } });
    } catch (err) {
      setEstado({ loading: false, err: err instanceof Error ? err.message : "Error al autorizar." });
    }
  }

  const card: React.CSSProperties = {
    maxWidth: 460,
    width: "100%",
    padding: 28,
    borderRadius: 16,
    background: "#131316",
    border: "1px solid rgba(212,175,55,0.24)",
  };

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#09090B", color: "#F5EFE6" }}>
      <div style={card}>
        <div style={{ fontSize: 11, fontFamily: "var(--font-mono)", color: "#D4AF37", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 10 }}>
          {negocio} · Cobro recurrente
        </div>

        {estado.ok ? (
          <>
            <h1 style={{ fontSize: 22, margin: "0 0 10px", fontWeight: 700, color: "#34D399" }}>✓ Autorización registrada</h1>
            <p style={{ fontSize: 13.5, color: "#A1A1AA", lineHeight: 1.55, margin: "0 0 8px" }}>
              Gracias, {clienteNombre}. Cada mes recibirás un cobro CoDi de <strong style={{ color: "#F5EFE6" }}>{mxn(montoCentavos)}</strong> por
              {concepto ? ` ${concepto}` : " tu servicio"}. Lo apruebas en tu app bancaria; nunca se cobra sin tu confirmación.
            </p>
            {estado.ok.proximoCobro && (
              <p style={{ fontSize: 13, color: "#A1A1AA", margin: "0 0 4px" }}>
                Primer cobro: <strong style={{ color: "#F5EFE6" }}>{fechaLarga(estado.ok.proximoCobro)}</strong>.
              </p>
            )}
            <p style={{ fontSize: 12, color: "#71717A", marginTop: 14 }}>
              Puedes cancelar cuando quieras respondiendo <strong>BAJA</strong> al mensaje de cobro.
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 22, margin: "0 0 12px", fontWeight: 700 }}>Autoriza tu pago mensual</h1>
            <div style={{ background: "#0F0F12", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)", margin: "0 0 16px" }}>
              <Row k="Concepto" v={concepto || "Mensualidad"} />
              <Row k="Monto cada mes" v={mxn(montoCentavos)} gold />
              <Row k="Día de cobro" v={`Día ${diaCobro} de cada mes`} />
              {telefonoEnmascarado && <Row k="Tu WhatsApp" v={telefonoEnmascarado} />}
            </div>
            <p style={{ fontSize: 12.5, color: "#A1A1AA", lineHeight: 1.5, margin: "0 0 16px" }}>
              Al autorizar, {negocio} te enviará cada mes un cobro CoDi por este monto. <strong style={{ color: "#F5EFE6" }}>Tú apruebas
              cada pago</strong> en tu app del banco (CoDi); no es un cargo automático. Puedes cancelar cuando quieras.
            </p>
            <button
              type="button"
              onClick={() => void autorizar()}
              disabled={estado.loading}
              style={{
                width: "100%",
                background: "#34D399",
                color: "#07140E",
                border: "none",
                borderRadius: 10,
                padding: "13px 16px",
                fontWeight: 700,
                fontSize: 14,
                cursor: estado.loading ? "default" : "pointer",
                opacity: estado.loading ? 0.7 : 1,
              }}
            >
              {estado.loading ? "Registrando…" : "Autorizo el cobro recurrente"}
            </button>
            {estado.err && <p style={{ fontSize: 12.5, color: "#F87171", marginTop: 12, marginBottom: 0 }}>{estado.err}</p>}
          </>
        )}
      </div>
    </main>
  );
}

function Row({ k, v, gold }: { k: string; v: string; gold?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "5px 0" }}>
      <span style={{ fontSize: 12.5, color: "#A1A1AA" }}>{k}</span>
      <span style={{ fontSize: gold ? 18 : 13.5, fontWeight: gold ? 800 : 600, color: gold ? "#D4AF37" : "#F5EFE6" }}>{v}</span>
    </div>
  );
}
