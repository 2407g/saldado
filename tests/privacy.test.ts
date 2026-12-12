/**
 * Pruebas unitarias de enmascaramiento de teléfonos y saneamiento de bitácoras.
 */
import { describe, expect, it } from "vitest";
import { maskPhone, maskSecret, sanitizeAuditMeta, sanitizePhoneText } from "@/lib/privacy";

describe("lib/privacy PII masking", () => {
  it("enmascara teléfonos conservando máximo los últimos 4 dígitos", () => {
    expect(maskPhone("+525512345678")).toMatch(/5678$/);
    expect(maskPhone("+525512345678")).not.toContain("1234");
  });

  it("elimina teléfonos embebidos en texto libre", () => {
    const out = sanitizePhoneText("Llamar a +525512345678 hoy");
    expect(out).not.toContain("5512345678");
  });

  it("no mutila un UUID real aunque el texto también traiga un teléfono real", () => {
    const uuid = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
    const out = sanitizePhoneText(`cuenta=${uuid} telefono=5512345678`);
    // El UUID debe sobrevivir intacto: sus 5 segmentos (8-4-4-4-12) nunca
    // miden exactamente 10 dígitos, así que el regex no debe tocarlos.
    expect(out).toContain(uuid);
    // El teléfono de 10 dígitos sí debe quedar enmascarado.
    expect(out).not.toContain("5512345678");
    expect(out).toContain("5678");
  });

  it("enmascara secretos dejando solo prefijo y sufijo", () => {
    const out = maskSecret("sk-ant-api03-secreto-largo-1234", 6, 4);
    expect(out.startsWith("sk-ant")).toBe(true);
    expect(out.endsWith("1234")).toBe(true);
    expect(out).not.toContain("secreto-largo");
  });

  it("remueve llaves sensibles como credencialesCifradas o telefono en meta", () => {
    const sanitized = sanitizeAuditMeta({
      cuentaId: "abc",
      credencialesCifradas: "iv:tag:ct",
      telefono: "+525512345678",
    });
    expect(sanitized).toBeDefined();
    expect(JSON.stringify(sanitized)).not.toContain("iv:tag:ct");
    expect(JSON.stringify(sanitized)).not.toContain("5512345678");
  });
});
