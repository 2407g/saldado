"use client";

/**
 * Panel "Conecta Saldado a tu IA": el juez copia el enlace del MCP público de
 * Saldado (paso 1), abre su IA (paso 2) y lo pega siguiendo los pasos de esa
 * app (paso 3). La copia se confirma en pantalla antes de salir de la página,
 * y el enlace queda visible y seleccionable por si el portapapeles falla.
 * Usa solo el modo demo público de /api/mcp (cartera, estatus y cobro por
 * QR/enlace, sin WhatsApp/SMS ni llamadas), así que no expone ninguna llave.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { CLIENTES_IA, comandosTerminal, type ClienteIaId } from "@/lib/mcp/clientes-ia";
import { copiarConSeleccion, copiarTexto } from "@/lib/copiar-texto";

const FRASES = ["¿Quién me debe más?", "Mándale a Juan un enlace de pago de $1", "¿Ya pagó María?"];

type EstadoCopia = "copiado" | "fallo" | null;

export default function McpPruebaPanel() {
  const [origen, setOrigen] = useState("https://saldado-zeta.vercel.app");
  const [urlCopiada, setUrlCopiada] = useState<EstadoCopia>(null);
  const [comandoCopiado, setComandoCopiado] = useState<string | null>(null);
  const [activo, setActivo] = useState<ClienteIaId>("terminal");

  useEffect(() => {
    setOrigen(window.location.origin);
  }, []);

  const url = `${origen}/api/mcp`;
  const cliente = CLIENTES_IA.find((c) => c.id === activo) ?? CLIENTES_IA[0];

  async function copiarUrl() {
    setUrlCopiada((await copiarTexto(url)) ? "copiado" : "fallo");
  }

  async function copiarComando(nombre: string, comando: string) {
    if (await copiarTexto(comando)) {
      setComandoCopiado(nombre);
      setTimeout(() => setComandoCopiado((c) => (c === nombre ? null : c)), 2500);
    }
  }

  return (
    <div className="cc-mcp-try" aria-label="Conecta Saldado a tu IA">
      <div className="cc-mcp-try-title">Conecta Saldado a tu IA de escritorio</div>
      <p className="cc-mcp-try-sub">
        Para apps de escritorio y terminal: Claude Desktop, Claude Code, Cursor o Antigravity. Lo agregas una vez
        pegando este enlace, sin llave ni registro, y cobra desde el primer mensaje. En el chat web no se conecta
        igual: ahí usa Saldado AI, abajo.
      </p>

      <div className="cc-mcp-paso">1. Copia el enlace de Saldado</div>
      <div className="cc-mcp-try-row cc-mcp-url">
        <code>{url}</code>
        <button type="button" className="cc-mcp-copy-main" onClick={() => void copiarUrl()}>
          {urlCopiada === "copiado" ? "Enlace copiado ✓" : "Copiar enlace"}
        </button>
      </div>
      {urlCopiada === "copiado" && (
        <p className="cc-mcp-aviso" role="status">
          Listo, el enlace ya está en tu portapapeles. Ahora abre tu IA y pégalo.
        </p>
      )}
      {urlCopiada === "fallo" && (
        <p className="cc-mcp-aviso cc-mcp-aviso-error" role="status">
          Tu navegador no dejó copiarlo solo: mantén presionado el enlace de arriba y elige Copiar.
        </p>
      )}

      <div className="cc-mcp-paso">2. Elige tu IA</div>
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
        {cliente.abrirUrl && (
          <>
            <a
              className="cc-mcp-abrir"
              href={cliente.abrirUrl}
              target="_blank"
              rel="noopener noreferrer"
              // Copia de respaldo dentro del mismo toque por si se saltó el paso 1.
              onClick={() => {
                if (copiarConSeleccion(url)) setUrlCopiada("copiado");
              }}
            >
              Abrir {cliente.nombre} ↗
            </a>
            <div className="cc-mcp-paso">3. En {cliente.nombre}:</div>
          </>
        )}

        <ol>
          {cliente.pasos.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>

        {cliente.id === "terminal" &&
          comandosTerminal(url).map((t) => (
            <div key={t.nombre}>
              <div className="cc-mcp-try-label">{t.nombre}</div>
              <div className="cc-mcp-try-row">
                <code>{t.comando}</code>
                <button type="button" onClick={() => void copiarComando(t.nombre, t.comando)}>
                  {comandoCopiado === t.nombre ? "Copiado ✓" : "Copiar"}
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

      <Link className="cc-mcp-ai" href="/ai">
        <span>
          ¿Estás en el navegador? Prueba <b>Saldado AI</b>: nuestra IA que cobra y negocia por ti, aquí mismo.
        </span>
        <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
