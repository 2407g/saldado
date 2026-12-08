"use client";

/**
 * Tarjetas de ERP México (Alegra / Bind), Webhook HMAC y Servidor MCP para el panel Integraciones.
 */
import { CopyIcon } from "@/components/Icons";

interface Props {
  loading: boolean;
  alegraEmail: string;
  setAlegraEmail: (v: string) => void;
  alegraToken: string;
  setAlegraToken: (v: string) => void;
  bindKey: string;
  setBindKey: (v: string) => void;
  copiedMcp: boolean;
  onCopyMcp: () => void;
  webhookConnected: boolean;
  mcpConnected: boolean;
  onImportarEfimero: (
    provider: "hubspot" | "salesforce" | "alegra" | "bind",
    ephemeralCredentials: Record<string, string>,
  ) => Promise<void>;
}

export default function IntegracionesInfraCards({
  loading,
  alegraEmail,
  setAlegraEmail,
  alegraToken,
  setAlegraToken,
  bindKey,
  setBindKey,
  copiedMcp,
  onCopyMcp,
  webhookConnected,
  mcpConnected,
  onImportarEfimero,
}: Props) {
  return (
    <>
      {/* ERP México: Alegra + Bind */}
      <div className="receipt-box" style={{ marginTop: 0, padding: "12px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>ERP México: Alegra &amp; Bind ERP</strong>
          <span className="pill">CFDI + RFC directo</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
          <input
            className="input"
            placeholder="Correo Alegra (admin@pyme.mx)"
            value={alegraEmail}
            onChange={(e) => setAlegraEmail(e.target.value)}
          />
          <input
            className="input"
            type="password"
            placeholder="API Token Alegra"
            value={alegraToken}
            onChange={(e) => setAlegraToken(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading || !alegraEmail.trim() || alegraToken.trim().length < 6}
            onClick={() =>
              void onImportarEfimero("alegra", {
                email: alegraEmail.trim(),
                token: alegraToken.trim(),
              })
            }
          >
            Importar facturas abiertas de Alegra (sesión)
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            marginTop: 10,
            paddingTop: 10,
            borderTop: "1px solid var(--cc-border)",
          }}
        >
          <input
            className="input"
            type="password"
            placeholder="API Key Bearer de Bind ERP (api.bind.com.mx)"
            value={bindKey}
            onChange={(e) => setBindKey(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading || bindKey.trim().length < 8}
            onClick={() => void onImportarEfimero("bind", { apiKey: bindKey.trim() })}
          >
            Importar facturas de Bind ERP (sesión)
          </button>
        </div>
      </div>

      {/* Webhook Zapier / Make — protegido en demo */}
      <div className="receipt-box" style={{ marginTop: 0, padding: "12px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>Webhook Zapier / Make (HMAC-SHA256)</strong>
          <span className="badge badge-vigente">Protegido en demo</span>
        </div>
        <p className="hint" style={{ fontSize: 11.5, margin: "8px 0" }}>
          Estado del servidor:{" "}
          <strong>{webhookConnected ? "Secreto activo cifrado AES-256-GCM" : "Sin configurar"}</strong>. La
          generación o rotación de secretos HMAC requiere cuenta de negocio autenticada.
        </p>
        <div className="kv">
          <span>Endpoint receptor</span>
          <code>POST /api/cartera/webhook</code>
        </div>
        <div className="kv">
          <span>Firma requerida</span>
          <code>X-Saldado-Signature (HMAC-SHA256)</code>
        </div>
      </div>

      {/* Servidor MCP — protegido en demo */}
      <div className="receipt-box" style={{ marginTop: 0, padding: "12px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>Servidor MCP de Saldado (Claude / Agentes IA)</strong>
          <span className="badge badge-vigente">Protegido en demo</span>
        </div>
        <p className="hint" style={{ fontSize: 11.5, margin: "8px 0" }}>
          6 herramientas MCP productivas ({mcpConnected ? "API key activa cifrada en servidor" : "requiere auth"}).
          La rotación pública está deshabilitada para evitar sobrescribir credenciales ajenas.
        </p>
        <div className="kv">
          <span>Endpoint remoto</span>
          <code>POST /api/mcp</code>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={onCopyMcp}>
          <CopyIcon size={12} />
          {copiedMcp ? "Plantilla MCP copiada ✓" : "Copiar plantilla claude_desktop_config.json"}
        </button>
      </div>
    </>
  );
}
