"use client";

/**
 * Panel "Conecta Saldado a tu IA": el juez copia el enlace del MCP público de
 * Saldado con un toque y sigue los pasos cortos de su IA (Claude, ChatGPT,
 * Gemini, Grok o terminal). Usa solo el modo demo público de /api/mcp
 * (cartera, estatus y cobro por QR/enlace, sin WhatsApp/SMS ni llamadas), así
 * que no expone ninguna llave.
 */
import { useEffect, useState } from "react";
import { CLIENTES_IA, comandosTerminal, type ClienteIaId } from "@/lib/mcp/clientes-ia";

const FRASES = ["¿Quién me debe más?", "Mándale a Juan un enlace de pago de $1", "¿Ya pagó María?"];

export default function McpPruebaPanel() {
  const [origen, setOrigen] = useState("https://saldado-zeta.vercel.app");
  const [copiado, setCopiado] = useState<string | null>(null);
  const [activo, setActivo] = useState<ClienteIaId>("claude");

  useEffect(() => {
    setOrigen(window.location.origin);
  }, []);

  const url = `${origen}/api/mcp`;
  const cliente = CLIENTES_IA.find((c) => c.id === activo) ?? CLIENTES_IA[0];

  async function copiar(clave: string, texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(clave);
      setTimeout(() => setCopiado((c) => (c === clave ? null : c)), 2000);
    } catch {
      setCopiado(null);
    }
  }

  return (
    <div className="cc-mcp-try" aria-label="Conecta Saldado a tu IA">
      <div className="cc-mcp-try-title">Conecta Saldado a tu IA</div>
      <p className="cc-mcp-try-sub">Sin llave ni registro: copia el enlace, pégalo en tu IA y pídele cosas en español.</p>

      <div className="cc-mcp-try-row cc-mcp-url">
        <code>{url}</code>
        <button type="button" className="cc-mcp-copy-main" onClick={() => void copiar("url", url)}>
          {copiado === "url" ? "Copiado ✓" : "Copiar enlace"}
        </button>
      </div>

      <div className="cc-mcp-tabs" role="tablist" aria-label="Elige tu IA">
        {CLIENTES_IA.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === activo}
            className={`cc-mcp-tab ${c.id === activo ? "cc-mcp-tab-active" : ""}`}
            onClick={() => setActivo(c.id)}
          >
            {c.nombre}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="cc-mcp-pasos">
        <ol>
          {cliente.pasos.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>

        {cliente.abrirUrl && (
          // Enlace real (no window.open) para que el navegador no lo bloquee;
          // el mismo toque deja copiada la URL del MCP para pegarla allá.
          <a
            className="cc-mcp-abrir"
            href={cliente.abrirUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copiar(`abrir-${cliente.id}`, url)}
          >
            {copiado === `abrir-${cliente.id}`
              ? `Enlace copiado ✓ · pégalo en ${cliente.nombre}`
              : `Copiar enlace y abrir ${cliente.nombre}`}
          </a>
        )}

        {cliente.id === "terminal" &&
          comandosTerminal(url).map((t) => (
            <div key={t.nombre}>
              <div className="cc-mcp-try-label">{t.nombre}</div>
              <div className="cc-mcp-try-row">
                <code>{t.comando}</code>
                <button type="button" onClick={() => void copiar(t.nombre, t.comando)}>
                  {copiado === t.nombre ? "Copiado ✓" : "Copiar"}
                </button>
              </div>
            </div>
          ))}

        {cliente.nota && <p className="cc-mcp-nota">{cliente.nota}</p>}
      </div>

      <div className="cc-mcp-try-label">Ya conectado, prueba con</div>
      <ul className="cc-mcp-try-frases">
        {FRASES.map((f) => (
          <li key={f}>“{f}”</li>
        ))}
      </ul>
    </div>
  );
}
