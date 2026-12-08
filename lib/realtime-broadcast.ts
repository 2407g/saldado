/**
 * Emisor de eventos Realtime por Broadcast desde el servidor (`saldado:demo`, `saldado:cobro:<id>`).
 * Permite notificar actualizaciones de estado sin exponer columnas sensibles en postgres_changes a `anon`.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type DemoBroadcastEvent =
  | { type: "cuenta_actualizada"; cuentaId: string; estatus?: string }
  | { type: "cobro_actualizado"; cobroId: string; cuentaId?: string; estatus: string };

/** Publica un evento efímero vía canal broadcast sin PII ni payloads sensibles. */
export async function broadcastDemoUpdate(
  sb: SupabaseClient,
  event: DemoBroadcastEvent
): Promise<void> {
  try {
    const channels = ["saldado:demo"];
    if (event.type === "cobro_actualizado" && event.cobroId) {
      channels.push(`saldado:cobro:${event.cobroId}`);
    }
    await Promise.all(
      channels.map(async (topic) => {
        const ch = sb.channel(topic);
        await ch.httpSend(event.type, event);
        await sb.removeChannel(ch);
      })
    );
  } catch (err) {
    console.error("[realtime-broadcast] aviso al emitir broadcast:", err instanceof Error ? err.message : "error");
  }
}
