/**
 * Panel "Conecta Saldado a tu IA" y compatibilidad del /api/mcp con clientes
 * MCP por Streamable HTTP (Claude, ChatGPT, Gemini, Grok).
 */
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { CLIENTES_IA, comandosTerminal } from "@/lib/mcp/clientes-ia";
import { negociarVersion } from "@/lib/mcp/protocolo";
import { DELETE, GET, POST } from "@/app/api/mcp/route";

const URL_MCP = "https://saldado-zeta.vercel.app/api/mcp";

function post(body: unknown) {
  return new NextRequest(URL_MCP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });
}

describe("panel de conexión MCP", () => {
  it("ofrece Claude, ChatGPT, Gemini, Grok y Terminal", () => {
    expect(CLIENTES_IA.map((c) => c.id)).toEqual(["claude", "chatgpt", "gemini", "grok", "terminal"]);
  });

  it("cada IA web abre una página https de su propio dominio", () => {
    const dominios: Record<string, string> = {
      claude: "claude.ai",
      chatgpt: "chatgpt.com",
      gemini: "gemini.google.com",
      grok: "grok.com",
    };
    for (const c of CLIENTES_IA.filter((x) => x.abrirUrl)) {
      expect(new URL(c.abrirUrl!).protocol).toBe("https:");
      expect(new URL(c.abrirUrl!).hostname).toBe(dominios[c.id]);
    }
  });

  it("los comandos de terminal usan transporte http y la URL dada", () => {
    for (const t of comandosTerminal(URL_MCP)) {
      expect(t.comando).toContain("--transport http saldado");
      expect(t.comando.endsWith(URL_MCP)).toBe(true);
    }
  });
});

describe("/api/mcp con Streamable HTTP", () => {
  it("negocia la versión que pide el cliente si la entiende", () => {
    expect(negociarVersion("2025-06-18")).toBe("2025-06-18");
    expect(negociarVersion("2024-11-05")).toBe("2024-11-05");
    expect(negociarVersion("1999-01-01")).toBe("2025-11-25");
  });

  it("initialize responde con la versión pedida", async () => {
    const res = await POST(post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    const json = await res.json();
    expect(json.result.protocolVersion).toBe("2025-06-18");
    expect(json.result.capabilities.tools).toBeDefined();
  });

  it("notifications/initialized responde 202 sin cuerpo", async () => {
    const res = await POST(post({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
  });

  it("GET pidiendo flujo SSE responde 405 (solo POST)", async () => {
    const res = await GET(new NextRequest(URL_MCP, { headers: { accept: "text/event-stream" } }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("GET normal sigue mostrando la ficha pública", async () => {
    const res = await GET(new NextRequest(URL_MCP));
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("saldado-mcp");
  });

  it("DELETE responde 405", async () => {
    expect((await DELETE()).status).toBe(405);
  });
});

describe("pasos dentro de cada IA", () => {
  it("no dependen de un botón que copie y abra a la vez", () => {
    for (const c of CLIENTES_IA) {
      for (const p of c.pasos) expect(p).not.toMatch(/botón de abajo/i);
    }
  });

  it("cada IA web dice dónde pegar el enlace", () => {
    for (const c of CLIENTES_IA.filter((x) => x.abrirUrl)) {
      expect(c.pasos.some((p) => /pega el enlace/i.test(p))).toBe(true);
    }
  });
});
