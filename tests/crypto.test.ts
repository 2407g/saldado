/**
 * Pruebas unitarias de cifrado AES-256-GCM y rechazo de formatos corruptos/texto plano.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const TEST_KEY_B64 = Buffer.alloc(32, 0xab).toString("base64");

describe("lib/crypto AES-256-GCM", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("cifra y descifra un secreto correctamente usando formato iv:tag:ct", async () => {
    vi.stubEnv("SALDADO_ENCRYPTION_KEY", TEST_KEY_B64);
    const { encrypt, decrypt } = await import("@/lib/crypto");
    const cipher = encrypt("hubspot-token-secreto");
    expect(cipher.split(":").length).toBe(3);
    expect(decrypt(cipher)).toBe("hubspot-token-secreto");
  });

  it("rechaza texto plano o etiqueta alterada tras el endurecimiento", async () => {
    vi.stubEnv("SALDADO_ENCRYPTION_KEY", TEST_KEY_B64);
    const { encrypt, decrypt } = await import("@/lib/crypto");
    const cipher = encrypt("secreto-api");
    const [iv, tag, ct] = cipher.split(":");
    const tamperedTag = Buffer.from(tag, "base64");
    tamperedTag[0] ^= 0xff;
    expect(() => decrypt(`${iv}:${tamperedTag.toString("base64")}:${ct}`)).toThrow();
    expect(() => decrypt("secreto-en-texto-plano")).toThrow();
  });
});
