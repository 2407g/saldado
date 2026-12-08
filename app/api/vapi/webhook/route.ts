/**
 * POST /api/vapi/webhook — receptor en vivo fail-closed de Vapi (Tool Calling + reporte de llamada).
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAction } from "@/lib/audit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { isProductionEnv, serverEnv } from "@/lib/env";
import { sanitizePhoneText } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { executeVapiToolCalls, type VapiToolCallItem } from "@/lib/vapi/webhook-tools";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

function timingSafeSecretMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const secret = serverEnv.vapiWebhookSecret;
  if (!secret) {
    if (isProductionEnv()) {
      return NextResponse.json({ error: "vapi_webhook_secret_missing" }, { status: 500 });
    }
  } else if (!timingSafeSecretMatch(req.headers.get("x-vapi-secret"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    message?: {
      type?: string;
      endedReason?: string;
      durationSeconds?: number;
      summary?: string;
      analysis?: { summary?: string };
      call?: {
        id?: string;
        customer?: { number?: string };
        metadata?: { cuentaId?: string; negocioId?: string; payerPhone?: string };
      };
      toolCalls?: VapiToolCallItem[];
      toolCallList?: VapiToolCallItem[];
      toolWithToolCallList?: VapiToolCallItem[];
    };
  } | null;

  const message = body?.message;
  if (!message) {
    return NextResponse.json({ ok: true });
  }

  if (message.type === "end-of-call-report") {
    const meta = message.call?.metadata;
    const rawNegocioId = meta?.negocioId;
    const negocioId =
      rawNegocioId && UuidSchema.safeParse(rawNegocioId).success
        ? rawNegocioId
        : "00000000-0000-0000-0000-0000000000a1";
    const cuentaId = meta?.cuentaId && UuidSchema.safeParse(meta.cuentaId).success ? meta.cuentaId : null;
    const durationSeconds =
      typeof message.durationSeconds === "number" && Number.isFinite(message.durationSeconds)
        ? Math.max(0, Math.round(message.durationSeconds))
        : null;
    const rawSummary = message.summary ?? message.analysis?.summary ?? "";
    const cleanSummary = sanitizePhoneText(rawSummary.trim()) ?? "";
    const parts = [
      durationSeconds !== null ? `${durationSeconds}s` : null,
      message.endedReason ? `fin=${message.endedReason}` : null,
      cleanSummary ? cleanSummary.slice(0, 180) : null,
    ].filter(Boolean);

    await logAction(supabaseAdmin(), {
      negocioId,
      accion: "vapi.reporte",
      detalle: parts.join(" · ") || "Llamada finalizada",
      meta: {
        callId: message.call?.id ?? null,
        cuentaId,
        durationSeconds,
        endedReason: message.endedReason ?? null,
      },
    });
    return NextResponse.json({ ok: true });
  }

  if (message.type !== "tool-calls") {
    return NextResponse.json({ ok: true });
  }

  const rawList = message.toolCalls ?? message.toolCallList ?? message.toolWithToolCallList ?? [];
  const results = await executeVapiToolCalls(supabaseAdmin(), rawList, {
    origin: resolvePublicOrigin(req.nextUrl.origin),
    callId: message.call?.id,
    callMeta: message.call?.metadata,
    customerNumber: message.call?.customer?.number,
  });

  return NextResponse.json({ results });
}
