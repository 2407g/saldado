"use client";

/**
 * Hook de acciones de cartera, política, cron y seguimientos para `/demo`.
 */
import { useRef, type Dispatch, type SetStateAction } from "react";
import type { PoliticaCobranza } from "@/lib/cobranza/policy";
import { maskPhone } from "@/lib/privacy";
import type { CronReport, Cuenta } from "../_components/types";
import type { AgendaFormState } from "./useTicketOcr";

export interface PoliticaFormState {
  maxParcialidades: string;
  minPrimerPagoPct: string;
  maxDescuentoPct: string;
  diasEntrePagos: string;
  autoEscalarVoz: boolean;
  cobrosPausados: boolean;
  montoMaximoPorCobroPesos: string;
  maxCobrosPorDia: string;
}

export function useCarteraActions(deps: {
  activeCuenta: Cuenta | null;
  activeId: string | null;
  politicaForm: PoliticaFormState;
  agendarForm: { dias: string; canal: "voz" | "whatsapp"; motivo: string };
  agendaForm: AgendaFormState;
  sheetUrl: string;
  setCuentas: Dispatch<SetStateAction<Cuenta[]>>;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  setAgendaForm: Dispatch<SetStateAction<AgendaFormState>>;
  setShowAgendaForm: Dispatch<SetStateAction<boolean>>;
  setAgendaStatus: Dispatch<SetStateAction<{ loading: boolean; ok?: string; err?: string }>>;
  setSheetStatus: Dispatch<SetStateAction<{ loading: boolean; msg?: string; err?: string }>>;
  setPolitica: Dispatch<SetStateAction<PoliticaCobranza>>;
  setPoliticaForm: Dispatch<SetStateAction<PoliticaFormState>>;
  setPoliticaStatus: Dispatch<SetStateAction<{ loading: boolean; ok?: string; err?: string }>>;
  setCronState: Dispatch<SetStateAction<{ loading: boolean; report?: CronReport; err?: string }>>;
  setAgendarStatus: Dispatch<SetStateAction<{ loading: boolean; ok?: string; err?: string }>>;
  setShowAgendarForm: Dispatch<SetStateAction<boolean>>;
  cargarDetalle: (cuentaId: string) => Promise<void>;
}) {
  const altaLockRef = useRef(false);

  async function registrarDeudor() {
    if (altaLockRef.current) return;
    const montoNum = Number(deps.agendaForm.montoPesos);
    if (!Number.isFinite(montoNum) || montoNum < 0.01) {
      deps.setAgendaStatus({ loading: false, err: "Ingresa un monto válido mayor a $0.00 MXN" });
      return;
    }
    const cleanRef = (deps.agendaForm.referencia ?? "").replace(/[^a-zA-Z0-9]/g, "");
    const conceptoFinal =
      cleanRef && !deps.agendaForm.concepto.includes(cleanRef)
        ? `${deps.agendaForm.concepto.trim()} · Ticket ${cleanRef}`.slice(0, 120)
        : deps.agendaForm.concepto.trim().slice(0, 120);

    altaLockRef.current = true;
    deps.setAgendaStatus({ loading: true, ok: undefined });
    try {
      const res = await fetch("/api/cuentas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clienteNombre: deps.agendaForm.clienteNombre.trim(),
          telefono: deps.agendaForm.telefono.trim(),
          concepto: conceptoFinal,
          montoPesos: montoNum,
          ...(deps.agendaForm.venceEl?.trim() ? { venceEl: deps.agendaForm.venceEl.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo guardar el deudor");
      const rawNueva = data.cuenta as Cuenta;
      const nueva: Cuenta = {
        ...rawNueva,
        cliente_tel: maskPhone(rawNueva.cliente_tel),
        has_phone: rawNueva.has_phone ?? Boolean(rawNueva.cliente_tel),
        sessionOnly: Boolean(data.sessionOnly),
      };
      deps.setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
      deps.setActiveId(nueva.id);
      deps.setAgendaForm({ clienteNombre: "", telefono: "", concepto: "", referencia: "", montoPesos: "", venceEl: "" });
      // No se cierra el formulario de inmediato: así el aviso de abajo (sobre
      // todo el de "cuenta de prueba, se borra al refrescar") queda visible en
      // vez de desaparecer junto con la caja que lo contiene.
      deps.setAgendaStatus({
        loading: false,
        ok: data.sessionOnly
          ? "Cuenta de prueba creada solo en tu sesión (se borra al refrescar la página) — no se guarda en la base compartida."
          : "Deudor registrado.",
      });
    } catch (e) {
      deps.setAgendaStatus({ loading: false, err: e instanceof Error ? e.message : "Error guardando" });
    } finally {
      altaLockRef.current = false;
    }
  }

  async function sincronizarCartera(useDemoSheet: boolean) {
    deps.setSheetStatus({ loading: true });
    try {
      const res = await fetch("/api/cartera/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(useDemoSheet ? { useDemoSheet: true } : { sheetUrl: deps.sheetUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error sincronizando");
      const rawNuevas = (data.cuentas ?? []) as Cuenta[];
      if (rawNuevas.length) {
        const nuevas = rawNuevas.map((n) => ({
          ...n,
          cliente_tel: maskPhone(n.cliente_tel),
          has_phone: n.has_phone ?? Boolean(n.cliente_tel),
        }));
        deps.setCuentas((prev) => {
          const ids = new Set(prev.map((c) => c.id));
          return [...nuevas.filter((n) => !ids.has(n.id)), ...prev];
        });
        deps.setActiveId(nuevas[0].id);
      }
      deps.setSheetStatus({
        loading: false,
        msg: `Importadas ${data.importedCount} cuentas (${data.skippedCount} duplicadas omitidas).`,
      });
    } catch (e) {
      deps.setSheetStatus({ loading: false, err: e instanceof Error ? e.message : "Error sincronizando cartera" });
    }
  }

  async function guardarPolitica() {
    deps.setPoliticaStatus({ loading: true });
    try {
      const res = await fetch("/api/politica", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxParcialidades: Math.min(12, Math.max(1, Math.round(Number(deps.politicaForm.maxParcialidades) || 6))),
          minPrimerPago: Math.min(1, Math.max(0.1, (Number(deps.politicaForm.minPrimerPagoPct) || 30) / 100)),
          maxDescuentoProntoPago: Math.min(0.25, Math.max(0, (Number(deps.politicaForm.maxDescuentoPct) || 0) / 100)),
          diasEntrePagos: Math.min(60, Math.max(1, Math.round(Number(deps.politicaForm.diasEntrePagos) || 14))),
          autoEscalarVoz: deps.politicaForm.autoEscalarVoz,
          cobrosPausados: deps.politicaForm.cobrosPausados,
          montoMaximoPorCobroCentavos: Math.max(
            0,
            Math.round((Number(deps.politicaForm.montoMaximoPorCobroPesos) || 0) * 100),
          ),
          maxCobrosPorDia: Math.max(0, Math.round(Number(deps.politicaForm.maxCobrosPorDia) || 0)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo guardar la política");
      const next = data.politica as PoliticaCobranza;
      deps.setPolitica(next);
      deps.setPoliticaForm({
        maxParcialidades: String(next.maxParcialidades),
        minPrimerPagoPct: String(Math.round(next.minPrimerPago * 100)),
        maxDescuentoPct: String(Math.round(next.maxDescuentoProntoPago * 100)),
        diasEntrePagos: String(next.diasEntrePagos),
        autoEscalarVoz: next.autoEscalarVoz,
        cobrosPausados: next.cobrosPausados,
        montoMaximoPorCobroPesos: next.montoMaximoPorCobroCentavos ? String(next.montoMaximoPorCobroCentavos / 100) : "",
        maxCobrosPorDia: next.maxCobrosPorDia ? String(next.maxCobrosPorDia) : "",
      });
      deps.setPoliticaStatus({
        loading: false,
        ok: data.sessionOnly ? "Política aplicada en tu sesión de prueba." : "Política guardada y aplicada en vivo.",
      });
      if (deps.activeId) void deps.cargarDetalle(deps.activeId);
    } catch (e) {
      deps.setPoliticaStatus({ loading: false, err: e instanceof Error ? e.message : "Error guardando política" });
    }
  }

  async function correrCron(dryRun: boolean, seguimientoId?: string) {
    deps.setCronState({ loading: true });
    try {
      const res = await fetch("/api/cron/cobros-programados", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun, ...(seguimientoId ? { seguimientoId } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "Error ejecutando cron");
      deps.setCronState({ loading: false, report: data as CronReport });
      if (!dryRun && deps.activeId) void deps.cargarDetalle(deps.activeId);
    } catch (e) {
      deps.setCronState({ loading: false, err: e instanceof Error ? e.message : "Error de cron" });
    }
  }

  async function agendarSeguimiento() {
    if (!deps.activeCuenta) return;
    deps.setAgendarStatus({ loading: true });
    try {
      const res = await fetch("/api/seguimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentaId: deps.activeCuenta.id,
          dias: Math.min(90, Math.max(1, Math.round(Number(deps.agendarForm.dias) || 15))),
          canal: deps.agendarForm.canal,
          motivo: deps.agendarForm.motivo.trim() || "Seguimiento agendado desde tablero",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo agendar");
      deps.setAgendarStatus({
        loading: false,
        ok: `Agendado para el ${data.seguimiento?.fechaTexto} (${data.seguimiento?.fechaIso}).`,
      });
      deps.setShowAgendarForm(false);
      if (!data.sessionOnly) void deps.cargarDetalle(deps.activeCuenta.id);
    } catch (e) {
      deps.setAgendarStatus({ loading: false, err: e instanceof Error ? e.message : "Error agendando" });
    }
  }

  async function cancelarSeguimiento(seguimientoId: string) {
    await fetch("/api/seguimientos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seguimientoId, estatus: "cancelado" }),
    });
    if (deps.activeCuenta) void deps.cargarDetalle(deps.activeCuenta.id);
  }

  return {
    registrarDeudor,
    sincronizarCartera,
    guardarPolitica,
    correrCron,
    agendarSeguimiento,
    cancelarSeguimiento,
  };
}
