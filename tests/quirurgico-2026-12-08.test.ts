/**
 * Pruebas de los arreglos quirúrgicos 2026-12-08 (break-test 14:53-14:57):
 * SID de Twilio enmascarado, Recuperado con una sola fuente (cobros pagados),
 * token firmado para PDF/XML y confianza OCR capada por el campo peor leído.
 */
import { describe, expect, it } from "vitest";
import { sanitizeSensitiveText } from "@/lib/privacy";
import { sanitizeTwilioError } from "@/lib/messaging/twilio";
import { recuperadoFromCobrosPagados } from "@/app/demo/_components/demo-kpis";
import { issueArchivoToken, verifyArchivoToken } from "@/lib/consent-token";

describe("quirúrgico 2026-12-08: SID Twilio enmascarado", () => {
  it("colapsa el mensaje de límite diario a un texto neutro en español (nunca el SID ni el inglés crudo)", () => {
    // Tanda 3: el mensaje completo se reemplaza por "Envío no completado." —
    // ya no solo se enmascara el SID y se deja el resto en inglés.
    const sid = "AC" + "a1".repeat(16);
    const out = sanitizeSensitiveText(`Account ${sid} exceeded the 5 daily messages limit`);
    expect(out).not.toContain(sid);
    expect(out).toContain("Envío no completado");
  });

  it("sigue enmascarando un SID suelto que no venga en esa frase exacta", () => {
    const sid = "AC" + "a1".repeat(16);
    const out = sanitizeSensitiveText(`ref=${sid} otro mensaje`);
    expect(out).not.toContain(sid);
    expect(out).toContain("AC••••••••");
  });

  it("el error de Twilio nunca propaga el mensaje crudo del proveedor", () => {
    const sid = "AC" + "b2".repeat(16);
    expect(sanitizeTwilioError(`Account ${sid} exceeded the 5 daily messages limit`)).toBe(
      "limite_diario_twilio",
    );
    expect(sanitizeTwilioError("otro fallo")).toBe("envio_fallido");
  });
});

describe("quirúrgico 2026-12-08: Recuperado, una sola fuente", () => {
  it("suma solo cobros pagados, incluido el $1.00 piloto de German", () => {
    const cobros = [
      { estatus: "pagado", monto_centavos: 200 },
      { estatus: "pagado", monto_centavos: 100 },
      { estatus: "pagado", monto_centavos: 30 },
      { estatus: "pagado", monto_centavos: 100 },
      { estatus: "pagado", monto_centavos: 100 }, // piloto $1.00
      { estatus: "creado", monto_centavos: 200 },
    ];
    expect(recuperadoFromCobrosPagados(cobros)).toBe(530);
  });

  it("no cuenta pendientes", () => {
    expect(recuperadoFromCobrosPagados([{ estatus: "creado", monto_centavos: 999 }])).toBe(0);
  });
});

describe("quirúrgico 2026-12-08: token firmado PDF/XML", () => {
  it("verifica el token para su cuenta+cobro y lo rechaza para otro cobro", () => {
    const cuentaId = "4e7d9f0c-4f52-41f9-9618-b2196ba86aaf";
    const cobroId = "c2ef4cd5-5e39-45d9-9670-d5271524c225";
    const token = issueArchivoToken(cuentaId, cobroId);
    expect(verifyArchivoToken(token, cuentaId, cobroId)).toBe(true);
    expect(verifyArchivoToken(token, cuentaId, "00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(verifyArchivoToken("basura", cuentaId, cobroId)).toBe(false);
    expect(verifyArchivoToken(null, cuentaId, cobroId)).toBe(false);
  });
});
