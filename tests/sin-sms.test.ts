/**
 * SMS eliminado como canal de envío (2026-12-13): ningún flujo manda SMS
 * Twilio; WhatsApp es el canal de mensajería y Push CoDi/enlace/QR el cobro.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendCobroSms, sendProactivo, sendSms } from "@/lib/messaging/twilio";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sin SMS", () => {
  it("sendSms y sendCobroSms son no-op y nunca llaman a Twilio", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC-test");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "token-test");
    vi.stubEnv("TWILIO_PHONE_NUMBER", "+10000000000");

    await expect(sendSms({ to: "5500000000", body: "hola" })).resolves.toMatchObject({
      ok: false,
      skipped: true,
      error: "sms_desactivado",
    });
    await expect(
      sendCobroSms({
        to: "5500000000",
        negocioNombre: "Demo",
        montoCentavos: 100,
        numRef: "123",
        paymentUrl: "https://example.test/pagar/1",
      }),
    ).resolves.toMatchObject({ ok: false, skipped: true, error: "sms_desactivado" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendProactivo sin WhatsApp configurado no cae a SMS", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC-test");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "token-test");
    vi.stubEnv("TWILIO_PHONE_NUMBER", "+10000000000");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "");

    await expect(sendProactivo({ to: "5500000000", body: "hola" })).resolves.toMatchObject({
      ok: false,
      canal: "ninguno",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendProactivo envía solo por WhatsApp", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ sid: "SM-test" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC-test");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "token-test");
    vi.stubEnv("TWILIO_PHONE_NUMBER", "+10000000000");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "+5215500000000");

    await expect(sendProactivo({ to: "5500000000", body: "hola" })).resolves.toMatchObject({
      ok: true,
      canal: "whatsapp",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const llamada = fetchMock.mock.calls[0] as unknown as [unknown, { body?: unknown }] | undefined;
    const body = String(llamada?.[1]?.body ?? "");
    expect(decodeURIComponent(body)).toContain("To=whatsapp:");
    expect(decodeURIComponent(body)).toContain("From=whatsapp:");
  });
});
