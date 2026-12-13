/**
 * El enlace del MCP debe quedar copiado aunque la API moderna del
 * portapapeles falle (por ejemplo al abrir otra pestaña en el mismo toque).
 * Usa un document mínimo de prueba, sin navegador real.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { copiarConSeleccion, copiarTexto } from "@/lib/copiar-texto";

function documentoFalso(resultadoCopia: boolean) {
  const hijos = new Set<unknown>();
  const area = {
    value: "",
    style: { cssText: "" },
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
  };
  const doc = {
    activeElement: null,
    createElement: vi.fn(() => area),
    body: {
      appendChild: vi.fn((n: unknown) => hijos.add(n)),
      removeChild: vi.fn((n: unknown) => hijos.delete(n)),
    },
    execCommand: vi.fn(() => resultadoCopia),
  };
  vi.stubGlobal("document", doc);
  return { doc, hijos, area };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copiarTexto", () => {
  it("copia dentro del mismo toque con un textarea y lo quita al terminar", () => {
    const { doc, hijos, area } = documentoFalso(true);
    expect(copiarConSeleccion("https://saldado-zeta.vercel.app/api/mcp")).toBe(true);
    expect(area.value).toBe("https://saldado-zeta.vercel.app/api/mcp");
    expect(doc.execCommand).toHaveBeenCalledWith("copy");
    expect(hijos.size).toBe(0);
  });

  it("da por copiado si la API moderna falla pero el textarea funcionó", async () => {
    documentoFalso(true);
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(() => Promise.reject(new Error("Document is not focused"))) } });
    await expect(copiarTexto("x")).resolves.toBe(true);
  });

  it("da por copiado si solo funcionó la API moderna", async () => {
    documentoFalso(false);
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    await expect(copiarTexto("x")).resolves.toBe(true);
  });

  it("avisa que falló si ningún método funcionó", async () => {
    documentoFalso(false);
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(() => Promise.reject(new Error("denied"))) } });
    await expect(copiarTexto("x")).resolves.toBe(false);
  });
});
