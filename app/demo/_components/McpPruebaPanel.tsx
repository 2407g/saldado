"use client";

/**
 * Panel "Pruébalo desde tu IA" (Tanda 4, E2): el juez conecta el MCP público
 * de Saldado a su propia IA sin llave y le habla en español. Usa solo el modo
 * demo público de /api/mcp (cartera, estatus y cobro por QR/enlace, sin envíos
 * por WhatsApp/SMS ni llamadas), así que no expone ninguna llave.
 */
import { useEffect, useState } from "react";

const FRASES = ["¿Quién me debe más?", "Mándale a Juan un enlace de pago de $1", "¿Ya pagó María?"];

export default function McpPruebaPanel() {
  const [origen, setOrigen] = useState("https://saldado-zeta.vercel.app");
  const [copiado, setCopiado] = useState<string | null>(null);

  useEffect(() => {
    setOrigen(window.location.origin);
  }, []);

  const url = `${origen}/api/mcp`;
  const comando = `claude mcp add --transport http saldado ${url}`;

  async function copiar(clave: string, texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(clave);
      setTimeout(() => setCopiado(null), 1800);
    } catch {
      setCopiado(null);
    }
  }

  return (
    <div className="cc-mcp-try" aria-label="Pruébalo desde tu IA">
      <div className="cc-mcp-try-title">Pruébalo desde tu IA</div>
      <p className="cc-mcp-try-sub">Sin llave: conecta este servidor MCP y pídele cosas en español.</p>

      <div className="cc-mcp-try-label">Claude Code (una línea)</div>
      <div className="cc-mcp-try-row">
        <code>{comando}</code>
        <button type="button" onClick={() => void copiar("cmd", comando)}>
          {copiado === "cmd" ? "Copiado ✓" : "Copiar"}
        </button>
      </div>

      <div className="cc-mcp-try-label">Claude Desktop o Cursor (agrega un conector con esta URL)</div>
      <div className="cc-mcp-try-row">
        <code>{url}</code>
        <button type="button" onClick={() => void copiar("url", url)}>
          {copiado === "url" ? "Copiado ✓" : "Copiar"}
        </button>
      </div>

      <div className="cc-mcp-try-label">Prueba con</div>
      <ul className="cc-mcp-try-frases">
        {FRASES.map((f) => (
          <li key={f}>“{f}”</li>
        ))}
      </ul>
    </div>
  );
}
