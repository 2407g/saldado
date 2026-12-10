/**
 * Token OTP del mandato recurrente (código de confirmación antes de activar).
 */
import { describe, expect, it } from "vitest";
import { issueOtpToken, verifyOtpToken } from "@/lib/consent-token";

describe("OTP de mandato recurrente", () => {
  it("acepta el código correcto", () => {
    const token = issueOtpToken({ tel: "+525512345678", mandatoToken: "mand-abc", codigo: "123456" });
    const r = verifyOtpToken(token, "123456");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.payload.tel).toBe("+525512345678");
      expect(r.payload.mandatoToken).toBe("mand-abc");
    }
  });

  it("rechaza un código incorrecto", () => {
    const token = issueOtpToken({ tel: "+525512345678", mandatoToken: "mand-abc", codigo: "123456" });
    const r = verifyOtpToken(token, "999999");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("codigo_incorrecto");
  });

  it("rechaza un token expirado", () => {
    const token = issueOtpToken({ tel: "+525512345678", mandatoToken: "mand-abc", codigo: "123456" }, -1);
    const r = verifyOtpToken(token, "123456");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("expirado");
  });

  it("rechaza un token manipulado", () => {
    const token = issueOtpToken({ tel: "+525512345678", mandatoToken: "mand-abc", codigo: "123456" });
    const manipulado = token.slice(0, -2) + "xx";
    const r = verifyOtpToken(manipulado, "123456");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("token_invalido");
  });

  it("nunca filtra el código en claro dentro del token", () => {
    const token = issueOtpToken({ tel: "+525512345678", mandatoToken: "mand-abc", codigo: "654321" });
    expect(token).not.toContain("654321");
  });
});
