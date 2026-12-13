/**
 * Pruebas del permiso de micrófono de la nota de voz de Saldado AI: que pida
 * el micrófono, libere las pistas y explique cada bloqueo en vez de callar.
 */
import { describe, expect, it, vi } from "vitest";
import { clasificarErrorMicrofono, pedirMicrofono } from "@/app/ai/_components/permisoMicrofono";

function errorConNombre(nombre: string): Error {
  const e = new Error(nombre);
  e.name = nombre;
  return e;
}

describe("pedirMicrofono", () => {
  it("pide el micrófono y suelta las pistas", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    const r = await pedirMicrofono({ seguro: true, medios: { getUserMedia } });
    expect(r).toBe("ok");
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalled();
  });

  it("avisa cuando la página no es segura", async () => {
    expect(await pedirMicrofono({ seguro: false })).toBe("inseguro");
  });

  it("avisa cuando la política de la página bloquea el micrófono", async () => {
    const r = await pedirMicrofono({ seguro: true, politica: { allowsFeature: () => false } });
    expect(r).toBe("bloqueado");
  });

  it("distingue permiso negado de micrófono ausente", async () => {
    const negado = vi.fn().mockRejectedValue(errorConNombre("NotAllowedError"));
    expect(await pedirMicrofono({ seguro: true, medios: { getUserMedia: negado } })).toBe("denegado");
    const ausente = vi.fn().mockRejectedValue(errorConNombre("NotFoundError"));
    expect(await pedirMicrofono({ seguro: true, medios: { getUserMedia: ausente } })).toBe("sin-microfono");
  });

  it("deja que el dictado pida permiso si no hay getUserMedia", async () => {
    expect(await pedirMicrofono({ seguro: true, medios: {} })).toBe("sin-acceso");
    expect(clasificarErrorMicrofono("NotReadableError")).toBe("ocupado");
  });
});
