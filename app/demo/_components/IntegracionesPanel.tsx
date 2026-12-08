"use client";

/**
 * Panel de conectores CRM (HubSpot/Salesforce OAuth), ERP México (Alegra/Bind),
 * Webhook HMAC (Zapier/Make) y Servidor MCP (HTTP + Claude Desktop).
 */
import { useCallback, useEffect, useState } from "react";
import { CopyIcon, ExternalLinkIcon, RefreshIcon } from "@/components/Icons";
import type { Cuenta } from "./types";

type ProviderId = "hubspot" | "salesforce" | "alegra" | "bind" | "webhook" | "mcp";

interface ConexionPublica {
  provider: ProviderId;
  connected: boolean;
  tipo: string | null;
  accountLabel: string | null;
  instanceUrl: string | null;
  actualizadoEl: string | null;
}

export default function IntegracionesPanel({
  onCuentasImportadas,
}: {
  onCuentasImportadas: (nuevas: Cuenta[]) => void;
}) {
  const [conexiones, setConexiones] = useState<ConexionPublica[]>([]);
  const [oauthReady, setOauthReady] = useState<{ hubspot?: boolean; salesforce?: boolean }>({});
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok?: string; err?: string }>({});

  // Inputs manuales por proveedor
  const [hsToken, setHsToken] = useState("");
  const [sfUrl, setSfUrl] = useState("");
  const [sfToken, setSfToken] = useState("");
  const [alegraEmail, setAlegraEmail] = useState("");
  const [alegraToken, setAlegraToken] = useState("");
  const [bindKey, setBindKey] = useState("");

  // Confirmaciones enmascaradas (nunca texto plano en demo pública)
  const [webhookSecretInfo, setWebhookSecretInfo] = useState<{ url: string; masked: string } | null>(null);
  const [mcpInfo, setMcpInfo] = useState<{ url: string; masked: string; configJson: string } | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/integraciones");
      const data = await res.json();
      if (res.ok && data.ok) {
        setConexiones(data.conexiones ?? []);
        setOauthReady(data.oauthReady ?? {});
      }
    } catch {
      // Silencioso en carga inicial.
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      const payload = ev.data as { type?: string; message?: string; provider?: string } | null;
      if (!payload?.type) return;
      if (payload.type === "OAUTH_SUCCESS") {
        setStatusMsg({ ok: "Conexión OAuth completada." });
        void cargar();
      } else if (payload.type === "OAUTH_ERROR") {
        setStatusMsg({ err: payload.message ?? "OAuth no disponible todavía." });
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [cargar]);

  const isConnected = (p: ProviderId) => conexiones.some((c) => c.provider === p && c.connected);

  function abrirOAuth(provider: "hubspot" | "salesforce") {
    setStatusMsg({});
    window.open(
      `/api/integraciones/oauth/${provider}/connect`,
      `oauth_${provider}`,
      "width=540,height=680,noopener=no",
    );
  }

  async function guardarConector(body: Record<string, unknown>) {
    setLoading(true);
    setStatusMsg({});
    try {
      const res = await fetch("/api/integraciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo conectar");

      if (body.provider === "webhook" && data.secretMasked) {
        setWebhookSecretInfo({ url: data.webhookUrl, masked: data.secretMasked });
      }
      if (body.provider === "mcp" && data.apiKeyMasked) {
        setMcpInfo({
          url: data.mcpUrl,
          masked: data.apiKeyMasked,
          configJson: JSON.stringify(data.claudeDesktopConfig, null, 2),
        });
      }
      setStatusMsg({
        ok:
          data.nota ??
          `Conector ${String(body.provider).toUpperCase()} guardado cifrado con AES-256-GCM.`,
      });
      await cargar();
    } catch (e) {
      setStatusMsg({ err: e instanceof Error ? e.message : "Error conectando" });
    } finally {
      setLoading(false);
    }
  }

  async function importarProveedor(provider: "hubspot" | "salesforce" | "alegra" | "bind") {
    setLoading(true);
    setStatusMsg({});
    try {
      const res = await fetch("/api/cartera/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? `Error importando ${provider}`);
      const nuevas = (data.cuentas ?? []) as Cuenta[];
      if (nuevas.length > 0) onCuentasImportadas(nuevas);
      setStatusMsg({
        ok: `${provider.toUpperCase()}: importadas ${data.importedCount} cuentas (${data.skippedCount} duplicadas omitidas).`,
      });
    } catch (e) {
      setStatusMsg({ err: e instanceof Error ? e.message : "Error importando" });
    } finally {
      setLoading(false);
    }
  }

  async function desconectar(provider: ProviderId) {
    setLoading(true);
    try {
      await fetch("/api/integraciones", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      await cargar();
      setStatusMsg({ ok: `Conector ${provider.toUpperCase()} desconectado.` });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="cc-section-card" style={{ borderColor: "var(--cc-border)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div className="eyebrow" style={{ fontSize: 10 }}>Ecosistema &amp; Conectores</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginTop: 2 }}>
            Conectores CRM, ERP México, Webhook &amp; Servidor MCP
          </div>
        </div>
        <button
          className="btn btn-secondary btn-sm"
          type="button"
          onClick={() => {
            void cargar();
            setRefreshedAt(true);
            setTimeout(() => setRefreshedAt(false), 2200);
          }}
        >
          <RefreshIcon size={12} />
          {refreshedAt ? "Actualizado ✓" : "Refrescar"}
        </button>
      </div>

      {statusMsg.ok && (
        <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 12, margin: "0 0 10px" }}>
          {statusMsg.ok}
        </p>
      )}
      {statusMsg.err && (
        <p className="hint" style={{ color: "var(--cc-danger)", fontSize: 12, margin: "0 0 10px" }}>
          {statusMsg.err}
        </p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 12 }}>
        {/* HubSpot CRM */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "11px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>HubSpot CRM (OAuth 1-clic / Token)</strong>
            <span className={`badge ${isConnected("hubspot") ? "badge-pagada" : "badge-vigente"}`}>
              {isConnected("hubspot") ? "Conectado" : "Disponible"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
            {oauthReady.hubspot ? (
              <button
                type="button"
                className="btn btn-sm"
                disabled={loading}
                onClick={() => abrirOAuth("hubspot")}
              >
                <ExternalLinkIcon size={12} />
                OAuth HubSpot
              </button>
            ) : (
              <span className="pill">Token Private App manual</span>
            )}
            {isConnected("hubspot") && (
              <>
                <button type="button" className="btn btn-ok btn-sm" disabled={loading} onClick={() => importarProveedor("hubspot")}>
                  Importar cartera
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => desconectar("hubspot")}>
                  Desconectar
                </button>
              </>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <input
              className="input"
              type="password"
              placeholder="Token Private App HubSpot (pat-na1-...)"
              value={hsToken}
              onChange={(e) => setHsToken(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || !hsToken.trim()}
              onClick={() => {
                void guardarConector({ provider: "hubspot", accessToken: hsToken });
                setHsToken("");
              }}
            >
              Guardar
            </button>
          </div>
        </div>

        {/* Salesforce CRM */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "11px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Salesforce CRM (SOQL + OAuth)</strong>
            <span className={`badge ${isConnected("salesforce") ? "badge-pagada" : "badge-vigente"}`}>
              {isConnected("salesforce") ? "Conectado" : "Disponible"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
            {oauthReady.salesforce ? (
              <button
                type="button"
                className="btn btn-sm"
                disabled={loading}
                onClick={() => abrirOAuth("salesforce")}
              >
                <ExternalLinkIcon size={12} />
                OAuth Salesforce
              </button>
            ) : (
              <span className="pill">Token Salesforce manual</span>
            )}
            {isConnected("salesforce") && (
              <>
                <button type="button" className="btn btn-ok btn-sm" disabled={loading} onClick={() => importarProveedor("salesforce")}>
                  Importar cartera
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => desconectar("salesforce")}>
                  Desconectar
                </button>
              </>
            )}
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <input
              className="input"
              placeholder="Instance URL (https://...salesforce.com)"
              value={sfUrl}
              onChange={(e) => setSfUrl(e.target.value)}
            />
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                type="password"
                placeholder="Access Token"
                value={sfToken}
                onChange={(e) => setSfToken(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loading || !sfUrl.trim() || !sfToken.trim()}
                onClick={() => {
                  void guardarConector({ provider: "salesforce", instanceUrl: sfUrl, accessToken: sfToken });
                  setSfToken("");
                }}
              >
                Guardar
              </button>
            </div>
          </div>
        </div>

        {/* ERP México: Alegra + Bind */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "11px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>ERP México: Alegra &amp; Bind ERP</strong>
            <span className="pill">CFDI + RFC directo</span>
          </div>

          <div className="form-grid" style={{ marginTop: 8 }}>
            <input
              className="input"
              placeholder="Correo Alegra (admin@pyme.mx)"
              value={alegraEmail}
              onChange={(e) => setAlegraEmail(e.target.value)}
            />
            <div style={{ display: "flex", gap: 6 }}>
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
                disabled={loading || !alegraEmail.trim() || !alegraToken.trim()}
                onClick={() => {
                  void guardarConector({ provider: "alegra", email: alegraEmail, token: alegraToken });
                  setAlegraToken("");
                }}
              >
                Conectar
              </button>
            </div>
          </div>
          {isConnected("alegra") && (
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button type="button" className="btn btn-ok btn-sm" disabled={loading} onClick={() => importarProveedor("alegra")}>
                Importar Alegra
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => desconectar("alegra")}>
                Desconectar Alegra
              </button>
            </div>
          )}

          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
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
              disabled={loading || !bindKey.trim()}
              onClick={() => {
                void guardarConector({ provider: "bind", apiKey: bindKey });
                setBindKey("");
              }}
            >
              Conectar Bind
            </button>
          </div>
          {isConnected("bind") && (
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button type="button" className="btn btn-ok btn-sm" disabled={loading} onClick={() => importarProveedor("bind")}>
                Importar Bind
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => desconectar("bind")}>
                Desconectar Bind
              </button>
            </div>
          )}
        </div>

        {/* Webhook Zapier / Make */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "11px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Webhook Zapier / Make (HMAC-SHA256)</strong>
            <span className={`badge ${isConnected("webhook") ? "badge-pagada" : "badge-vigente"}`}>
              {isConnected("webhook") ? "Activo" : "Sin secreto"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={() => guardarConector({ provider: "webhook" })}
            >
              {isConnected("webhook") ? "Rotar secreto HMAC" : "Generar secreto HMAC"}
            </button>
            <code style={{ fontSize: 11, color: "var(--muted)", alignSelf: "center" }}>
              POST /api/cartera/webhook
            </code>
          </div>
          {webhookSecretInfo && (
            <div style={{ marginTop: 8, fontSize: 11.5 }}>
              <div className="kv"><span>URL</span><code>{webhookSecretInfo.url}</code></div>
              <div className="kv"><span>Secreto HMAC (enmascarado)</span><code>{webhookSecretInfo.masked}</code></div>
              <div style={{ fontSize: 10.5, color: "var(--cc-muted)", marginTop: 4 }}>
                Rotado y cifrado en servidor (AES-256-GCM). Oculto en demo pública.
              </div>
            </div>
          )}
        </div>

        {/* Servidor MCP */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "11px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Servidor MCP de Saldado (Claude / Agentes IA)</strong>
            <span className={`badge ${isConnected("mcp") ? "badge-pagada" : "badge-vigente"}`}>
              {isConnected("mcp") ? "API Key Activa" : "6 tools"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={() => guardarConector({ provider: "mcp" })}
            >
              {isConnected("mcp") ? "Rotar API key MCP" : "Generar API key MCP"}
            </button>
            <code style={{ fontSize: 11, color: "var(--muted)", alignSelf: "center" }}>
              POST /api/mcp (HTTP + stdio)
            </code>
          </div>
          {mcpInfo && (
            <div style={{ marginTop: 8, fontSize: 11.5 }}>
              <div className="kv"><span>Endpoint remoto</span><code>{mcpInfo.url}</code></div>
              <div className="kv"><span>Bearer API Key (enmascarada)</span><code>{mcpInfo.masked}</code></div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: 6 }}
                onClick={async () => {
                  await navigator.clipboard.writeText(mcpInfo.configJson);
                  setCopiedMcp(true);
                  setTimeout(() => setCopiedMcp(false), 2000);
                }}
              >
                <CopyIcon size={12} />
                {copiedMcp ? "Plantilla MCP copiada ✓" : "Copiar plantilla claude_desktop_config.json"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
