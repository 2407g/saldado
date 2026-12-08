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
