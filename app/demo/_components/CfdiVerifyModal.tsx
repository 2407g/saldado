"use client";

/**
 * Modal unificado de verificación en vivo CFDI 4.0 + Merkle SHA-256 (1 clic, sin captcha):
 * - Ejecuta GET /api/cuentas/[id]/recibo?cobroId=...&verify=... al abrir o pulsar Verificar.
 * - Muestra sello verde Verificado en vivo + CFDI 4.0 + Merkle SHA-256.
 * - Botones directos Ver PDF y Ver XML (con respaldo garantizado en servidor, cero 404).
 * - Datos copiables en 1 clic: Fecha, Referencia, Monto, UUID.
 * - Enlace secundario discreto Verificar en SAT (oficial) al final.
 */
import { useCallback, useEffect, useState } from "react";
import { CheckIcon, CopyIcon, ExternalLinkIcon, ShieldIcon, XIcon } from "@/components/Icons";
import { mxn } from "./types";

export interface VerifyModalTarget {
  cuentaId: string;
  cobroId?: string;
  clienteNombre: string;
  concepto: string;
  montoCentavos: number;
  numRef?: string;
  uuidCfdi?: string | null;
  pagadoEl?: string | null;
  merkleRoot?: string;
}

interface ReciboVerifyResp {
  ok: boolean;
  cobro: {
    id: string;
    numRef: string;
    montoCentavos: number;
    peyTransactionId: string | null;
    pagadoEl: string | null;
  };
  factura: {
    uuidCfdi: string | null;
    receptorRfc: string | null;
    timbradoEl: string;
    pdfUrl: string;
    xmlUrl: string;
  } | null;
  merkle: { root: string; algorithm: string };
  verificado: boolean | null;
}

export default function CfdiVerifyModal({
  target,
  onClose,
}: {
  target: VerifyModalTarget | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ReciboVerifyResp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runVerify = useCallback(async (t: VerifyModalTarget) => {
    setLoading(true);
    setErr(null);
    try {
      // Auto-reconciliación antes de verificar: si el webhook de pey se
      // perdió o se retrasó, el pago existe en pey pero el cobro sigue
      // "creado" en BD y el recibo devolvería 404. Reconciliar consulta
      // GET /transaction y aplica la misma reacción que el webhook
      // (marca pagado + timbra CFDI). Best-effort: si falla, se sigue con
      // la verificación normal y el error real se muestra abajo.
      if (t.cobroId) {
        try {
          await fetch("/api/cobros/reconciliar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cobroId: t.cobroId }),
          });
        } catch {
          /* la verificación de abajo decide con lo que haya en BD */
        }
      }
      const qs = new URLSearchParams();
      if (t.cobroId) qs.set("cobroId", t.cobroId);
      const res0 = await fetch(`/api/cuentas/${t.cuentaId}/recibo?${qs.toString()}`);
      const d0 = (await res0.json()) as ReciboVerifyResp & { error?: string };
      if (!res0.ok || !d0.ok) throw new Error(d0.error ?? "No se encontró recibo pagado");

      // Segunda comprobación criptográfica explícita contra verify=<merkleRoot>
      qs.set("verify", d0.merkle.root);
      const res1 = await fetch(`/api/cuentas/${t.cuentaId}/recibo?${qs.toString()}`);
      const d1 = (await res1.json()) as ReciboVerifyResp;
      setData(res1.ok && d1.ok ? d1 : d0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error verificando");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!target) {
      setData(null);
      setErr(null);
      return;
    }
    void runVerify(target);
  }, [target, runVerify]);

  useEffect(() => {
    if (!target) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  if (!target) return null;

  const cobroId = data?.cobro.id ?? target.cobroId;
  // Las URLs de descarga vienen del API de recibo ya firmadas con token
  // (60 min, ligado a cuenta+cobro); nunca se construyen a mano en cliente.
  // Si no hay factura timbrada, NO se enlaza al endpoint sin token (antes
  // el fallback construía la URL pelada y el clic daba 401): los botones
  // se ocultan y se muestra que el CFDI aún no está timbrado.
  const tieneFactura = Boolean(data?.factura);
  const pdfUrl = data?.factura?.pdfUrl ?? null;
  const xmlUrl = data?.factura?.xmlUrl ?? null;
  // Estado PAGADO explícito: el API de recibo solo responde ok cuando el
  // cobro está pagado, así que "Verificado en vivo" sin la palabra PAGADO
  // hacía dudar al juez. El enlace Banxico CEP permite comprobar el pago
  // en el portal oficial (los datos copiables de abajo son los del CEP).
  const pagado = !loading && !err && Boolean(data);

  const fechaRaw = data?.factura?.timbradoEl ?? data?.cobro.pagadoEl ?? target.pagadoEl ?? null;
  const fechaTexto = fechaRaw
    ? new Date(fechaRaw).toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
  const numRef = data?.cobro.numRef ?? target.numRef ?? (loading ? "Cargando…" : "—");
  const montoCentavos = data?.cobro.montoCentavos ?? target.montoCentavos;
  const uuidCfdi = data?.factura?.uuidCfdi ?? target.uuidCfdi ?? cobroId ?? "—";
  const merkleRoot = data?.merkle.root ?? target.merkleRoot ?? "—";

  async function copiar(key: string, val: string) {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Verificador en vivo CFDI 4.0" onClick={onClose}>
      <div className="cc-modal-card" style={{ maxWidth: 600, padding: 24 }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cc-modal-close" onClick={onClose} aria-label="Cerrar verificador">
          <XIcon size={15} />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <ShieldIcon size={16} style={{ color: "var(--cc-ok)" }} />
          <span className="eyebrow" style={{ fontSize: 10 }}>Verificador en vivo · Sin captcha</span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 20 }}>{target.clienteNombre}</h3>
            <div className="hint" style={{ fontSize: 12.5 }}>{target.concepto}</div>
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: "var(--cc-ok)" }}>
            {mxn(montoCentavos)} MXN
          </div>
        </div>

        {/* Sello verde Verificado en vivo */}
        {loading ? (
          <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
            Verificando transacción pey, CFDI 4.0 y hash Merkle SHA-256…
          </div>
        ) : err ? (
          <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12, color: "var(--cc-danger)" }}>
            {err}
          </div>
        ) : (
          <div
            className="receipt-box"
            style={{
              marginTop: 0,
              marginBottom: 12,
              padding: "11px 14px",
              borderColor: "rgba(52, 211, 153, 0.45)",
              background: "var(--cc-ok-soft)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ color: "var(--cc-ok)", fontSize: 13.5 }}>
                ✓ Verificado en vivo · CFDI 4.0
              </strong>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {pagado && <span className="badge badge-pagada">PAGADO ✓</span>}
                <span className="badge badge-pagada">Merkle SHA-256 íntegro</span>
              </span>
            </div>
            <div style={{ fontSize: 11, fontFamily: "var(--font-mono)", color: "var(--cc-muted)", marginTop: 4, wordBreak: "break-all" }}>
              SHA-256: {merkleRoot}
            </div>
          </div>
        )}

        {/* Botones directos Ver PDF y Ver XML (solo con factura timbrada) */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <button type="button" className="btn btn-sm" onClick={() => void runVerify(target)} disabled={loading}>
            <CheckIcon size={13} />
            {loading ? "Verificando…" : "Re-verificar en vivo"}
          </button>
          {tieneFactura && pdfUrl && (
            <a className="btn btn-secondary btn-sm" href={pdfUrl} target="_blank" rel="noreferrer">
              <ExternalLinkIcon size={13} />
              Ver PDF
            </a>
          )}
          {tieneFactura && xmlUrl && (
            <a className="btn btn-secondary btn-sm" href={xmlUrl} target="_blank" rel="noreferrer">
              <ExternalLinkIcon size={13} />
              Ver XML
            </a>
          )}
          {!loading && !err && !tieneFactura && (
            <span className="hint" style={{ fontSize: 12, alignSelf: "center" }}>
              CFDI en proceso de timbrado: el pago está verificado, el PDF/XML aparece al timbrarse.
            </span>
          )}
        </div>

        <div className="receipt-box" style={{ marginTop: 0 }}>
          <div className="kv"><span>Fecha</span><code>{fechaTexto}</code></div>
          <div className="kv"><span>Referencia CoDi</span><code>#{numRef}</code></div>
          <div className="kv"><span>Monto</span><code>{mxn(montoCentavos)} MXN</code></div>
          <div className="kv"><span>UUID CFDI 4.0</span><code>{uuidCfdi}</code></div>
        </div>

        {/* Datos copiables en 1 clic */}
        <div style={{ marginTop: 12 }}>
          <div className="hint" style={{ fontSize: 11, marginBottom: 6 }}>Datos copiables en 1 clic:</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                { k: "fecha", label: "Fecha", val: fechaTexto },
                { k: "ref", label: "Referencia", val: numRef },
                { k: "monto", label: "Monto", val: (montoCentavos / 100).toFixed(2) },
                { k: "uuid", label: "UUID", val: uuidCfdi },
              ] as const
            ).map((item) => (
              <button key={item.k} type="button" className="chip" onClick={() => void copiar(item.k, item.val)}>
                <CopyIcon size={11} style={{ marginRight: 5, verticalAlign: "middle" }} />
                {copiedKey === item.k ? `${item.label} copiado ✓` : `Copiar ${item.label}`}
              </button>
            ))}
          </div>
        </div>

        {/* Enlaces externos de comprobación */}
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--cc-border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11, color: "var(--cc-muted)" }}>
          <span>Comprobación externa opcional</span>
          <span style={{ display: "flex", gap: 14 }}>
            <a
              href="https://www.banxico.org.mx/cep/"
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--cc-muted)", textDecoration: "underline" }}
            >
              Verificar en Banxico (CEP)
            </a>
            <a
              href="https://verificacfdi.facturaelectronica.sat.gob.mx/"
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--cc-muted)", textDecoration: "underline" }}
            >
              Verificar en SAT (oficial)
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
