"use client";

/**
 * Hook de suscripción única Realtime para `/demo`: combina `postgres_changes` con debounce de 400ms
 * y el canal broadcast `saldado:demo` para mantener el tablero en vivo sin fugas PII.
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { maskPhone, sanitizeAuditMeta, sanitizePhoneText } from "@/lib/privacy";
import type { AuditLogItem, Cuenta } from "../_components/types";

interface VisualCobroInput {
  cobroId?: string;
  id?: string;
  chargeId: string;
  metodo: "qr" | "pn" | "enlace";
  numRef: string;
  montoCentavos?: number;
  qrPayload?: string | null;
  codiId?: string | null;
  paymentUrl?: string | null;
  smsEnviado?: boolean;
}

interface VapiResultSetter {
  (
    updater: (prev: {
      phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
      callId?: string | null;
      mode?: string;
      msg?: string;
      script?: string;
      err?: string;
      cobroLive?: {
        cobroId: string;
        metodo: string;
        montoCentavos: number;
        numRef: string;
        paymentUrl: string | null;
      };
    }) => {
      phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
      callId?: string | null;
      mode?: string;
      msg?: string;
      script?: string;
      err?: string;
      cobroLive?: {
        cobroId: string;
        metodo: string;
        montoCentavos: number;
        numRef: string;
        paymentUrl: string | null;
      };
    },
  ): void;
}

export function useDemoRealtime(params: {
  configured: boolean;
  activeId: string | null;
  setCuentas: Dispatch<SetStateAction<Cuenta[]>>;
  setLogs: Dispatch<SetStateAction<AuditLogItem[]>>;
  setVapiResult: VapiResultSetter;
  cargarDetalle: (cuentaId: string) => Promise<void>;
  recargarVistas: () => Promise<void>;
  renderCobroVisual: (data: VisualCobroInput, fallbackMontoCentavos: number) => Promise<void>;
}) {
  const { configured, activeId, setCuentas, setLogs, setVapiResult, cargarDetalle, recargarVistas, renderCobroVisual } = params;
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!configured) return;
    const sb = supabaseBrowser();

    const triggerRefresh = (cuentaId?: string) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        void recargarVistas();
        const target = cuentaId ?? activeId;
        if (target) void cargarDetalle(target);
      }, 400);
    };

    const dbChannel = sb
      .channel("cuentas-demo")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cuentas_por_cobrar" }, (payload) => {
        const row = payload.new as Cuenta;
        setCuentas((prev) =>
          prev.map((c) =>
            c.id === row.id
              ? {
                  ...c,
                  estatus: row.estatus,
                  monto_centavos: row.monto_centavos,
                  pagado_centavos: row.pagado_centavos,
                  has_phone: c.has_phone ?? Boolean(row.cliente_tel),
                }
              : c,
          ),
        );
        if (row.id === activeId) {
          if (row.estatus === "en_cobro") {
            setVapiResult((prev) => (prev.phase === "in_call" ? { ...prev, phase: "cobro_enviado" } : prev));
          }
          triggerRefresh(row.id);
        }
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cuentas_por_cobrar" }, (payload) => {
        const row = payload.new as Cuenta;
        if (row.origen === "piloto") return;
        const sanitized: Cuenta = {
          ...row,
          cliente_tel: maskPhone(row.cliente_tel),
          has_phone: Boolean(row.cliente_tel),
        };
        setCuentas((prev) => (prev.some((c) => c.id === sanitized.id) ? prev : [sanitized, ...prev]));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cobros" }, (payload) => {
        const row = payload.new as {
          id: string;
          cuenta_id: string;
          pey_charge_id?: string | null;
          num_ref: string;
          metodo: "qr" | "pn" | "enlace";
          monto_centavos: number;
          qr_payload?: string | null;
          payment_url?: string | null;
        };
        triggerRefresh(row.cuenta_id);
        if (row.cuenta_id !== activeId) return;
        setVapiResult((prev) =>
          prev.phase === "in_call" || prev.phase === "cobro_enviado"
            ? {
                ...prev,
                phase: "cobro_enviado",
                cobroLive: {
                  cobroId: row.id,
                  metodo: row.metodo,
                  montoCentavos: Number(row.monto_centavos),
                  numRef: row.num_ref,
                  paymentUrl: row.payment_url ?? null,
                },
              }
            : prev,
        );
        void renderCobroVisual(
          {
            cobroId: row.id,
            chargeId: row.pey_charge_id ?? row.id,
            metodo: row.metodo,
            numRef: row.num_ref,
            montoCentavos: Number(row.monto_centavos),
            qrPayload: row.qr_payload ?? null,
            paymentUrl: row.payment_url ?? null,
          },
          Number(row.monto_centavos),
        );
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cobros" }, () => triggerRefresh())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "facturas" }, () => triggerRefresh())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "logs_auditoria" }, (payload) => {
        const row = payload.new as {
          id: string;
          accion: string;
          detalle?: string | null;
          meta?: Record<string, unknown> | null;
          creado_el: string;
        };
        if (String(row.accion) === "integracion.desconectada") return;
        const cleanLog: AuditLogItem = {
          id: String(row.id),
          accion: String(row.accion),
          detalle: sanitizePhoneText(row.detalle ?? null),
          meta: sanitizeAuditMeta(row.meta ?? {}),
          creado_el: String(row.creado_el ?? new Date().toISOString()),
        };
        setLogs((prev) => [cleanLog, ...prev.slice(0, 79)]);
      })
      .subscribe();

    const broadcastChannel = sb
      .channel("saldado:demo")
      .on("broadcast", { event: "cobro_actualizado" }, (msg) => {
        const p = msg.payload as { cuentaId?: string } | undefined;
        triggerRefresh(p?.cuentaId);
      })
      .on("broadcast", { event: "cuenta_actualizada" }, (msg) => {
        const p = msg.payload as { cuentaId?: string } | undefined;
        triggerRefresh(p?.cuentaId);
      })
      .subscribe();

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      void sb.removeChannel(dbChannel);
      void sb.removeChannel(broadcastChannel);
    };
  }, [configured, activeId, cargarDetalle, recargarVistas, renderCobroVisual, setCuentas, setLogs, setVapiResult]);
}
