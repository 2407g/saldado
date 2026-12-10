"use client";

/**
 * Pantalla de confirmación del cliente para el cobro recurrente.
 * Si el mandato tiene teléfono, exige un código OTP de 6 dígitos (SMS/WhatsApp)
 * antes de activarlo — prueba de que quien autoriza es el dueño real del
 * número (`POST /api/autorizaciones/otp/enviar` + `/otp/verificar`). Sin
 * teléfono, cae a confirmación directa (`POST /api/autorizaciones/confirmar`).
 */
import { useState } from "react";

const mxn = (c: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);
const fechaLarga = (iso: string) => {
  const t = Date.parse(`${iso}T12:00:00-06:00`);
  return Number.isFinite(t)
    ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric" }).format(new Date(t))
    : iso;
};

type Paso = "revisar" | "enviando" | "codigo" | "verificando" | "ok";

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
  const requiereOtp = Boolean(telefonoEnmascarado);
  const [paso, setPaso] = useState<Paso>("revisar");
  const [otpToken, setOtpToken] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [proximoCobro, setProximoCobro] = useState<string>("");

  async function autorizar() {
    setErr(null);
    if (requiereOtp) {
      setPaso("enviando");
      try {
        const res = await fetch("/api/autorizaciones/otp/enviar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: string; otpToken?: string };
        if (!res.ok || !data.ok || !data.otpToken) throw new Error(data.detail ?? "No se pudo enviar el código.");
        setOtpToken(data.otpToken);
        setPaso("codigo");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Error al enviar el código.");
        setPaso("revisar");
      }
      return;
    }
    setPaso("verificando");
    try {
      const res = await fetch("/api/autorizaciones/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: string; proximoCobro?: string };
      if (!res.ok || !data.ok) throw new Error(data.detail ?? "No se pudo registrar tu autorización.");
      setProximoCobro(data.proximoCobro ?? "");
      setPaso("ok");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error al autorizar.");
      setPaso("revisar");
    }
  }

  async function verificarCodigo() {
    if (!otpToken) return;
    setErr(null);
    setPaso("verificando");
    try {
      const res = await fetch("/api/autorizaciones/otp/verificar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otpToken, codigo: codigo.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: string; proximoCobro?: string };
      if (!res.ok || !data.ok) throw new Error(data.detail ?? "Código incorrecto.");
      setProximoCobro(data.proximoCobro ?? "");
      setPaso("ok");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Código incorrecto.");
      setPaso("codigo");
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

        {paso === "ok" ? (
          <>
            <h1 style={{ fontSize: 22, margin: "0 0 10px", fontWeight: 700, color: "#34D399" }}>✓ Autorización registrada</h1>
            <p style={{ fontSize: 13.5, color: "#A1A1AA", lineHeight: 1.55, margin: "0 0 8px" }}>
              Gracias, {clienteNombre}. Cada mes recibirás un cobro CoDi de <strong style={{ color: "#F5EFE6" }}>{mxn(montoCentavos)}</strong> por
              {concepto ? ` ${concepto}` : " tu servicio"}. Lo apruebas en tu app bancaria; nunca se cobra sin tu confirmación.
            </p>
            {proximoCobro && (
              <p style={{ fontSize: 13, color: "#A1A1AA", margin: "0 0 4px" }}>
                Primer cobro: <strong style={{ color: "#F5EFE6" }}>{fechaLarga(proximoCobro)}</strong>.
              </p>
            )}
            <p style={{ fontSize: 12, color: "#71717A", marginTop: 14 }}>
              Puedes cancelar cuando quieras respondiendo <strong>BAJA</strong> al mensaje de cobro.
            </p>
          </>
        ) : paso === "codigo" ? (
          <>
            <h1 style={{ fontSize: 22, margin: "0 0 10px", fontWeight: 700 }}>Confirma tu código</h1>
            <p style={{ fontSize: 13, color: "#A1A1AA", lineHeight: 1.5, margin: "0 0 16px" }}>
              Te enviamos un código de 6 dígitos por WhatsApp/SMS a <strong style={{ color: "#F5EFE6" }}>{telefonoEnmascarado}</strong>.
              Escríbelo aquí para confirmar que eres tú quien autoriza.
            </p>
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              style={{
                width: "100%",
                boxSizing: "border-box",
                textAlign: "center",
                fontSize: 26,
                letterSpacing: "0.3em",
                fontWeight: 800,
                padding: "14px 12px",
                borderRadius: 10,
                border: "1px solid rgba(212,175,55,0.35)",
                background: "#0F0F12",
                color: "#F5EFE6",
                marginBottom: 14,
              }}
            />
            <button
              type="button"
              onClick={() => void verificarCodigo()}
              disabled={paso !== "codigo" || codigo.length !== 6}
              style={{
                width: "100%",
                background: "#34D399",
                color: "#07140E",
                border: "none",
                borderRadius: 10,
                padding: "13px 16px",
                fontWeight: 700,
                fontSize: 14,
                cursor: codigo.length === 6 ? "pointer" : "default",
                opacity: codigo.length === 6 ? 1 : 0.6,
              }}
            >
              Confirmar código
            </button>
            {err && <p style={{ fontSize: 12.5, color: "#F87171", marginTop: 12, marginBottom: 0 }}>{err}</p>}
            <button
              type="button"
              onClick={() => void autorizar()}
              style={{ width: "100%", background: "transparent", border: "none", color: "#71717A", fontSize: 12, marginTop: 14, cursor: "pointer" }}
            >
              ¿No te llegó? Reenviar código
            </button>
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
              {requiereOtp && " Te pediremos confirmar con un código enviado a tu teléfono."}
            </p>
            <button
              type="button"
              onClick={() => void autorizar()}
              disabled={paso === "enviando" || paso === "verificando"}
              style={{
                width: "100%",
                background: "#34D399",
                color: "#07140E",
                border: "none",
                borderRadius: 10,
                padding: "13px 16px",
                fontWeight: 700,
                fontSize: 14,
                cursor: paso === "revisar" ? "pointer" : "default",
                opacity: paso === "revisar" ? 1 : 0.7,
              }}
            >
              {paso === "enviando" ? "Enviando código…" : paso === "verificando" ? "Registrando…" : "Autorizo el cobro recurrente"}
            </button>
            {err && <p style={{ fontSize: 12.5, color: "#F87171", marginTop: 12, marginBottom: 0 }}>{err}</p>}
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
