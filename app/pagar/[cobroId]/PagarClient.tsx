"use client";

/**
 * Vista interactiva de pago CoDi hospedado (/pagar/[cobroId]).
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { SaldadoLogo } from "@/components/Icons";
import { supabaseBrowser } from "@/lib/supabase-browser";

export type EstatusPagarVista = "pagada" | "pendiente" | "expirado";

const ETIQUETA_ESTATUS: Record<EstatusPagarVista, string> = {
  pagada: "Pagado",
  pendiente: "Pendiente de pago",
  expirado: "Expirado",
};

interface PagarProps {
  cobro: {
    id: string;
    cuentaId: string;
    negocioNombre: string;
    clienteNombre: string;
    concepto: string;
    montoCentavos: number;
    numRef: string;
    estatus: EstatusPagarVista;
    qrPayload: string | null;
  };
}

interface ReciboData {
  cobro: {
    peyTransactionId: string | null;
    codiQrId: string | null;
    numRef: string;
  };
  factura: {
    uuidCfdi: string | null;
    receptorRfc: string | null;
    pdfUrl: string;
    xmlUrl: string;
  } | null;
  merkle: { root: string; algorithm: string };
}

const mxn = (centavos: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(centavos / 100);

export default function PagarClient({ cobro }: PagarProps) {
  const [estatus, setEstatus] = useState<EstatusPagarVista>(cobro.estatus);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [phone, setPhone] = useState("");
  const [pushState, setPushState] = useState<{ loading: boolean; ok?: string; error?: string }>({
    loading: false,
  });
  const [recibo, setRecibo] = useState<ReciboData | null>(null);

  useEffect(() => {
    if (!cobro.qrPayload) return;
    QRCode.toDataURL(cobro.qrPayload, { margin: 1, width: 260 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [cobro.qrPayload]);

  useEffect(() => {
    if (estatus !== "pagada") return;
    fetch(`/api/cuentas/${cobro.cuentaId}/recibo`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ok) setRecibo(data);
      })
      .catch(() => {});
  }, [estatus, cobro.cuentaId]);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;
    const sb = supabaseBrowser();
    const channel = sb
      .channel(`pagar-${cobro.cuentaId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "cuentas_por_cobrar",
          filter: `id=eq.${cobro.cuentaId}`,
        },
        (payload) => {
          // Solo "pagada" es una transición válida desde aquí: un evento
          // viejo/fuera de orden con "vencida"/"en_cobro" no debe regresar
          // la vista a "pendiente" si ya mostramos "Pagado" o "Expirado".
          const next = (payload.new as { estatus?: string })?.estatus;
          if (next === "pagada") setEstatus("pagada");
        },
      )
      .subscribe();
    const bcast = sb
      .channel(`saldado:cobro:${cobro.id}`)
      .on("broadcast", { event: "cobro_actualizado" }, (msg) => {
        const payload = msg.payload as { estatus?: string } | undefined;
        if (payload?.estatus === "pagado" || payload?.estatus === "pagada") {
          setEstatus("pagada");
        }
      })
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
      void sb.removeChannel(bcast);
    };
  }, [cobro.cuentaId, cobro.id]);

  async function copiarPayload() {
    if (!cobro.qrPayload) return;
    await navigator.clipboard.writeText(cobro.qrPayload);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function enviarPush() {
    const clean = phone.replace(/\D/g, "");
    if (!/^\d{10}$/.test(clean)) {
      setPushState({ loading: false, error: "Ingresa un teléfono de 10 dígitos." });
      return;
    }
    setPushState({ loading: true });
    try {
      const res = await fetch("/api/cobros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cuentaId: cobro.cuentaId, metodo: "pn", payerPhone: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo enviar el push");
      setPushState({
        loading: false,
        ok: `Notificación CoDi enviada al ${clean} (folio ${data.codiId ?? data.chargeId}).`,
      });
    } catch (err) {
      setPushState({
        loading: false,
        error: err instanceof Error ? err.message : "Error enviando push",
      });
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
      <div className="card" style={{ width: "100%", maxWidth: 440, padding: 24 }}>
        <div className="brand" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <SaldadoLogo size={24} />
            <h1>Saldado</h1>
          </div>
          <span className={`badge badge-${estatus === "pagada" ? "pagada" : estatus === "expirado" ? "vencida" : "en_cobro"}`}>
            {ETIQUETA_ESTATUS[estatus]}
          </span>
        </div>
        <p className="subtitle" style={{ marginBottom: 16 }}>
          Cobro directo CoDi para <strong>{cobro.negocioNombre}</strong> · 0% comisión
        </p>

        <div className="card" style={{ background: "var(--panel-2)", marginBottom: 16 }}>
          <div className="card-row">
            <div>
              <div className="cliente">{cobro.clienteNombre}</div>
              <div className="concepto">{cobro.concepto}</div>
              <div className="concepto">Ref. CoDi #{cobro.numRef}</div>
            </div>
            <div className="monto" style={{ fontSize: 24 }}>{mxn(cobro.montoCentavos)}</div>
          </div>
        </div>

        {estatus === "pagada" ? (
          <div style={{ textAlign: "center" }}>
            <div className="paid" style={{ fontSize: 32 }}>PAGADO ✓</div>
            <p className="hint" style={{ marginTop: 6 }}>
              Liquidación CoDi confirmada y factura CFDI 4.0 timbrada.
            </p>
            {recibo && (
              <div className="receipt-box" style={{ textAlign: "left", marginTop: 14 }}>
                <div className="kv"><span>Transacción pey</span><code>{recibo.cobro.peyTransactionId ?? "—"}</code></div>
                <div className="kv"><span>UUID CFDI 4.0</span><code>{recibo.factura?.uuidCfdi ?? "Pendiente"}</code></div>
                <div className="kv"><span>RFC Receptor</span><code>{recibo.factura?.receptorRfc ?? "XAXX010101000"}</code></div>
                <div className="kv"><span>Merkle Root</span><code>{recibo.merkle.root.slice(0, 20)}…</code></div>
                {recibo.factura && (
                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <a className="btn" href={recibo.factura.pdfUrl} target="_blank" rel="noreferrer">
                      Descargar PDF
                    </a>
                    <a className="btn btn-secondary" href={recibo.factura.xmlUrl} target="_blank" rel="noreferrer">
                      Descargar XML
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : estatus === "expirado" ? (
          <div style={{ textAlign: "center" }}>
            <div className="hint" style={{ fontSize: 32 }}>⏱️</div>
            <p className="hint" style={{ marginTop: 6 }}>
              Este enlace de cobro ya expiró (más de 24 h sin pagarse). Pide al comercio uno nuevo.
            </p>
          </div>
        ) : (
          <>
            {qrDataUrl && (
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <img
                  src={qrDataUrl}
                  alt="QR CoDi"
                  style={{ background: "white", padding: 12, borderRadius: 12, width: 220, height: 220 }}
                />
                <p className="hint">Escanea con la app de tu banco (CoDi).</p>
                <button className="btn btn-secondary" onClick={copiarPayload} type="button">
                  {copied ? "Cadena CoDi copiada ✓" : "Copiar cadena CoDi"}
                </button>
              </div>
            )}

            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, marginTop: 14 }}>
              <div className="concepto" style={{ marginBottom: 8 }}>
                ¿Estás en el mismo teléfono? Recibe notificación Push CoDi en tu app bancaria:
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="input"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Teléfono 10 dígitos"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <button className="btn" type="button" disabled={pushState.loading} onClick={enviarPush}>
                  {pushState.loading ? "Enviando…" : "Enviar Push"}
                </button>
              </div>
              {pushState.ok && <p className="hint" style={{ color: "var(--ok)", marginTop: 8 }}>{pushState.ok}</p>}
              {pushState.error && <p className="hint" style={{ color: "var(--danger)", marginTop: 8 }}>{pushState.error}</p>}
            </div>
          </>
        )}

        <div style={{ marginTop: 18, textAlign: "center" }}>
          <Link href="/demo" className="pay-link">← Volver al tablero Saldado</Link>
        </div>
      </div>
    </main>
  );
}
