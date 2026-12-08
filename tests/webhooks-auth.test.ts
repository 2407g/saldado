/**
 * Pruebas unitarias base para autenticación de webhooks y cron (Regla AURBIT 8–11).
 * Valida fail-closed cuando faltan secretos o cabeceras en entorno de producción.
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const TEST_KEY_B64 = Buffer.alloc(32, 0xcd).toString("base64");

describe("Seguridad fail-closed de cron y webhooks", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("cron rechaza x-vercel-cron: 1 sin CRON_SECRET", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://demo.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv");
    vi.stubEnv("PEY_API_KEY", "pey");
    vi.stubEnv("FACTURAPI_KEY", "fact");
    vi.stubEnv("SALDADO_ENCRYPTION_KEY", TEST_KEY_B64);

    const { GET } = await import("@/app/api/cron/cobros-programados/route");
    const req = new NextRequest("https://saldado.test/api/cron/cobros-programados", {
      headers: { "x-vercel-cron": "1" },
    });
    const res = await GET(req);
    expect([401, 403, 500]).toContain(res.status);
  });

  it("vapi webhook rechaza petición sin x-vapi-secret cuando falta secreto en prod", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VAPI_WEBHOOK_SECRET", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://demo.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv");
    vi.stubEnv("PEY_API_KEY", "pey");
    vi.stubEnv("FACTURAPI_KEY", "fact");
    vi.stubEnv("SALDADO_ENCRYPTION_KEY", TEST_KEY_B64);

    const { POST } = await import("@/app/api/vapi/webhook/route");
    const req = new NextRequest("https://saldado.test/api/vapi/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: { type: "status-update", status: "ended" } }),
    });
    const res = await POST(req);
    expect([401, 403, 500]).toContain(res.status);
  });
});
