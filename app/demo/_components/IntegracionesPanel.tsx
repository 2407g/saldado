"use client";

/**
 * Panel de conectores CRM (HubSpot/Salesforce), ERP México (Alegra/Bind),
 * Webhook HMAC (Zapier/Make) y Servidor MCP.
 *
 * Seguridad en demo pública sin login:
 * - Ningún token ingresado por un visitante se persiste en la base de datos compartida.
 * - La importación de HubSpot / Salesforce / Alegra / Bind corre en memoria efímera de la sesión.
 * - La generación y rotación de secretos HMAC / API keys MCP está bloqueada (403) en demo pública.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CopyIcon, ExternalLinkIcon, RefreshIcon, ShieldIcon } from "@/components/Icons";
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
  resetSignal = 0,
  onResetSession,
}: {
  onCuentasImportadas: (nuevas: Cuenta[]) => void;
  resetSignal?: number;
  onResetSession?: () => void;
}) {
  const [conexiones, setConexiones] = useState<ConexionPublica[]>([]);
  const [oauthReady, setOauthReady] = useState<{ hubspot?: boolean; salesforce?: boolean }>({});
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok?: string; err?: string }>({});

  // Credenciales efímeras solo en memoria / sessionStorage (nunca BD pública)
  const [hsToken, setHsToken] = useState("");
  const [sfUrl, setSfUrl] = useState("");
  const [sfToken, setSfToken] = useState("");
  const [alegraEmail, setAlegraEmail] = useState("");
  const [alegraToken, setAlegraToken] = useState("");
  const [bindKey, setBindKey] = useState("");
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState(false);

  useEffect(() => {
    setHsToken("");
    setSfUrl("");
    setSfToken("");
    setAlegraEmail("");
    setAlegraToken("");
    setBindKey("");
  }, [resetSignal]);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/integraciones");
      const data = await res.json();
      if (res.ok && data.ok) {
        setConexiones(data.conexiones ?? []);
        setOauthReady(data.oauthReady ?? {});
      }
    } catch {
      /* silencioso */
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      const payload = ev.data as { type?: string; message?: string } | null;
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

  function reiniciarDemo() {
    setHsToken("");
    setSfUrl("");
    setSfToken("");
    setAlegraEmail("");
    setAlegraToken("");
    setBindKey("");
    onResetSession?.();
    setStatusMsg({ ok: "Sesión reiniciada. Todas las credenciales temporales fueron borradas de pantalla." });
    void cargar();
  }

  async function importarEfimero(
    provider: "hubspot" | "salesforce" | "alegra" | "bind",
    ephemeralCredentials: Record<string, string>,
  ) {
    setLoading(true);
    setStatusMsg({});
    try {
      const res = await fetch("/api/cartera/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, ephemeralCredentials }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? `Error importando ${provider}`);
      const nuevas = (data.cuentas ?? []) as Cuenta[];
      if (nuevas.length > 0) onCuentasImportadas(nuevas);
      setStatusMsg({
        ok: `${provider.toUpperCase()} (sesión local): importadas ${data.importedCount} cuentas (${data.skippedCount} omitidas). Tu clave no se guardó en servidor.`,
      });
    } catch (e) {
      setStatusMsg({ err: e instanceof Error ? e.message : "Error importando" });
    } finally {
      setLoading(false);
    }
  }

  const templateJson = JSON.stringify(
    {
      mcpServers: {
        saldado: {
          command: "npx",
          args: ["-y", "tsx", "packages/saldado-mcp/src/index.ts"],
          env: {
            SALDADO_API_URL:
              typeof window !== "undefined" ? window.location.origin : "https://saldado-zeta.vercel.app",
            SALDADO_MCP_API_KEY: "<TU_API_KEY_MCP>",
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="cc-section-card" style={{ borderColor: "var(--cc-border)" }}>
      {/* Banner explícito de privacidad / sesión efímera */}
      <div
        className="receipt-box"
        style={{
          marginTop: 0,
          marginBottom: 14,
          padding: "11px 14px",
          background: "var(--cc-gold-soft)",
          borderColor: "rgba(212, 175, 55, 0.35)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <ShieldIcon size={16} style={{ color: "var(--cc-gold)", flexShrink: 0 }} />
          <div>
            <strong style={{ fontSize: 12.5 }}>Sesión de prueba · Tus claves no se guardan</strong>
            <div style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
              Cada visitante prueba con su propio token solo en memoria para esta sesión. Para guardar conectores OAuth permanentes usa{" "}
              <Link href="/login" style={{ color: "var(--cc-gold)", textDecoration: "underline" }}>
                Iniciar sesión
              </Link>
              .
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={reiniciarDemo}>
            Reiniciar demo
          </button>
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
      </div>

      <div style={{ marginBottom: 12 }}>
        <div className="eyebrow" style={{ fontSize: 10 }}>Ecosistema &amp; Conectores</div>
        <div style={{ fontWeight: 700, fontSize: 16, marginTop: 2 }}>
          Conectores CRM, ERP México, Webhook &amp; Servidor MCP
        </div>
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
        <div className="receipt-box" style={{ marginTop: 0, padding: "12px 14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 13 }}>HubSpot CRM</strong>
            <span className="badge badge-pagada" style={{ fontSize: 9.5 }}>
              {hsToken.trim()
                ? "Sesión local · token propio"
                : "CONECTADO · token manual · cuenta de prueba vacía · 0 contactos"}
            </span>
          </div>
          <p className="hint" style={{ fontSize: 11.5, margin: "6px 0 8px" }}>
            Estado demo: CONECTADO · token manual · cuenta de prueba vacía · 0 contactos. Pega un
            token propio para probar importación en esta sesión sin guardar en BD.
          </p>
          {oauthReady.hubspot && (
            <div style={{ marginBottom: 8 }}>
              <button type="button" className="btn btn-sm" disabled={loading} onClick={() => abrirOAuth("hubspot")}>
                <ExternalLinkIcon size={12} />
                Conectar con OAuth 1-clic
              </button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <input
              className="input"
              type="password"
              placeholder="Token Private App HubSpot (pat-na1-...)"
              value={hsToken}
              onChange={(e) => setHsToken(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading || hsToken.trim().length < 8}
              onClick={() => void importarEfimero("hubspot", { accessToken: hsToken.trim() })}
            >
              Probar e importar (solo esta sesión)
            </button>
          </div>
        </div>

        {/* Salesforce CRM */}
        <div className="receipt-box" style={{ marginTop: 0, padding: "12px 14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Salesforce CRM (SOQL)</strong>
            <span className={`badge ${sfToken.trim() ? "badge-en_cobro" : "badge-vigente"}`}>
              {sfToken.trim() ? "Sesión local" : "Sin guardar en demo"}
            </span>
          </div>
          <p className="hint" style={{ fontSize: 11.5, margin: "6px 0 8px" }}>
            Consulta Opportunities abiertas vía SOQL con tu Access Token efímero de esta sesión.
          </p>
          {oauthReady.salesforce && (
            <div style={{ marginBottom: 8 }}>
              <button type="button" className="btn btn-sm" disabled={loading} onClick={() => abrirOAuth("salesforce")}>
                <ExternalLinkIcon size={12} />
                Conectar con OAuth 1-clic
              </button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <input
              className="input"
              placeholder="Instance URL (https://mi-org.my.salesforce.com)"
              value={sfUrl}
              onChange={(e) => setSfUrl(e.target.value)}
            />
            <input
              className="input"
              type="password"
              placeholder="Access Token de Salesforce"
              value={sfToken}
              onChange={(e) => setSfToken(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading || !sfUrl.trim() || sfToken.trim().length < 8}
              onClick={() =>
                void importarEfimero("salesforce", {
                  instanceUrl: sfUrl.trim(),
                  accessToken: sfToken.trim(),
                })
              }
            >
              Probar e importar (solo esta sesión)
            </button>
          </div>
        </div>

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
                void importarEfimero("alegra", {
                  email: alegraEmail.trim(),
                  token: alegraToken.trim(),
                })
              }
            >
              Importar facturas abiertas de Alegra (sesión)
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--cc-border)" }}>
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
              onClick={() => void importarEfimero("bind", { apiKey: bindKey.trim() })}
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
            <strong>{isConnected("webhook") ? "Secreto activo cifrado AES-256-GCM" : "Sin configurar"}</strong>.
            La generación o rotación de secretos HMAC requiere cuenta de negocio autenticada.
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
            6 herramientas MCP productivas ({isConnected("mcp") ? "API key activa cifrada en servidor" : "requiere auth"}).
            La rotación pública está deshabilitada para evitar sobrescribir credenciales ajenas.
          </p>
          <div className="kv">
            <span>Endpoint remoto</span>
            <code>POST /api/mcp</code>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginTop: 8 }}
            onClick={async () => {
              await navigator.clipboard.writeText(templateJson);
              setCopiedMcp(true);
              setTimeout(() => setCopiedMcp(false), 2000);
            }}
          >
            <CopyIcon size={12} />
            {copiedMcp ? "Plantilla MCP copiada ✓" : "Copiar plantilla claude_desktop_config.json"}
          </button>
        </div>
      </div>
    </div>
  );
}
