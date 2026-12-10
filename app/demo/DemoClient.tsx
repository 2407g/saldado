"use client";

/**
 * Tablero operativo de Saldado (/demo) — 2 COLUMNAS MINIMALISTAS.
 * Orquesta estado, guard de secuencia, Realtime con debounce y vistas modulares (<400 líneas).
 */
import { useMemo } from "react";
import type { PoliticaCobranza } from "@/lib/cobranza/policy";
import AgendaDeudores from "./_components/AgendaDeudores";
import CommandSidebar, { type NavId } from "./_components/CommandSidebar";
import CommandTopbar from "./_components/CommandTopbar";
import DemoSecondaryViews from "./_components/DemoSecondaryViews";
import FlujoCobroPanel from "./_components/FlujoCobroPanel";
import KpiSummaryRow from "./_components/KpiSummaryRow";
import OnboardingWizard from "./_components/OnboardingWizard";
import { ONBOARDING_STEPS } from "./_components/onboarding-data";
import SessionStatusBar from "./_components/SessionStatusBar";
import type { AbonoDetalle, ChannelStatus, Cuenta, DemoVistasSnapshot, PlanResumen } from "./_components/types";
import { useCarteraActions } from "./_hooks/useCarteraActions";
import { useDemoActions } from "./_hooks/useDemoActions";
import { useDemoRealtime } from "./_hooks/useDemoRealtime";
import { useDemoState } from "./_hooks/useDemoState";

export type { Cuenta, ChannelStatus } from "./_components/types";

export default function DemoClient({
  initialCuentas,
  initialPlanesByCuenta,
  initialPolitica,
  initialVistas,
  channels,
  configured,
}: {
  initialCuentas: Cuenta[];
  initialPlanesByCuenta: Record<string, PlanResumen>;
  initialFacturasCount?: number;
  initialPolitica: PoliticaCobranza;
  initialVistas: DemoVistasSnapshot;
  channels: ChannelStatus;
  configured: boolean;
}) {
  const s = useDemoState({ initialCuentas, initialPlanesByCuenta, initialPolitica, initialVistas });

  useDemoRealtime({
    configured,
    activeId: s.activeId,
    setCuentas: s.setCuentas,
    setLogs: s.setLogs,
    setVapiResult: s.setVapiResult,
    cargarDetalle: s.cargarDetalle,
    recargarVistas: s.recargarVistas,
    renderCobroVisual: s.renderCobroVisual,
  });

  const actions = useDemoActions({
    activeCuenta: s.activeCuenta,
    saldoCuentaActiva: s.saldoCuentaActiva,
    montoACobrar: s.montoACobrar,
    payerPhone: s.payerPhone,
    usarRfc: s.usarRfc,
    rfc: s.rfc,
    vapiPhone: s.vapiPhone,
    politica: s.politica,
    chatInput: s.chatInput,
    setCuentas: s.setCuentas,
    setPlanesByCuenta: s.setPlanesByCuenta,
    setMontoElegidoCentavos: s.setMontoElegidoCentavos,
    cobroActivo: s.cobroActivo,
    setCobroActivo: s.setCobroActivo,
    setLoadingCobro: s.setLoadingCobro,
    setCobroError: s.setCobroError,
    setShowQrModal: s.setShowQrModal,
    setPlanLoading: s.setPlanLoading,
    setWaState: s.setWaState,
    setChatInput: s.setChatInput,
    setChatLoading: s.setChatLoading,
    setDescuentoPctByCuenta: s.setDescuentoPctByCuenta,
    setVapiResult: s.setVapiResult,
    appendChat: s.appendChat,
    cargarDetalle: s.cargarDetalle,
    recargarVistas: s.recargarVistas,
    renderCobroVisual: s.renderCobroVisual,
  });

  const carteraActions = useCarteraActions({
    activeCuenta: s.activeCuenta,
    activeId: s.activeId,
    politicaForm: s.politicaForm,
    agendarForm: s.agendarForm,
    agendaForm: s.agendaForm,
    sheetUrl: s.sheetUrl,
    setCuentas: s.setCuentas,
    setActiveId: s.setActiveId,
    setAgendaForm: s.setAgendaForm,
    setShowAgendaForm: s.setShowAgendaForm,
    setAgendaStatus: s.setAgendaStatus,
    setSheetStatus: s.setSheetStatus,
    setPolitica: s.setPolitica,
    setPoliticaForm: s.setPoliticaForm,
    setPoliticaStatus: s.setPoliticaStatus,
    setCronState: s.setCronState,
    setAgendarStatus: s.setAgendarStatus,
    setShowAgendarForm: s.setShowAgendarForm,
    cargarDetalle: s.cargarDetalle,
  });

  function abrirPasoMcp() {
    s.setWizardMode("step");
    s.setWizardStep(ONBOARDING_STEPS.length - 1);
    s.setWizardOpen(true);
  }

  function terminarWizard() {
    s.cerrarWizard();
    s.setShowPilotoModal(true);
  }

  function handleSelectNav(nav: NavId) {
    s.setActiveNav(nav);
    s.setActiveView(nav);
    if (nav === "cobranza") s.setSearchQuery("");
  }

  function abrirCuentaDesdeVista(cuentaId: string) {
    const foundActive = s.cuentasCartera.find((c) => c.id === cuentaId);
    if (foundActive) {
      s.setActiveId(foundActive.id);
      s.setActiveView("cobranza");
      s.setActiveNav("cobranza");
      return;
    }
    const hist = s.cuentas.find((c) => c.id === cuentaId);
    const matchByName = hist ? s.cuentasCartera.find((c) => c.cliente_nombre === hist.cliente_nombre) : undefined;
    if (matchByName) {
      s.setActiveId(matchByName.id);
      s.setActiveView("cobranza");
      s.setActiveNav("cobranza");
      return;
    }
    // Sin contraparte "viva" en cartera (cuenta histórica ya liquidada, p. ej.
    // desde Pipeline o el botón "Expediente" de CoDi): no hay cobro que operar,
    // así que se muestra directamente su comprobante CFDI en vez de dejar la
    // vista de Cobranza vacía ("0 deudores") sin ninguna explicación.
    const factura = s.facturasVista.find((f) => f.cuenta_id === cuentaId);
    if (factura) {
      s.setVerifyTarget({
        cuentaId: factura.cuenta_id,
        cobroId: factura.cobro_id,
        clienteNombre: factura.cliente_nombre,
        concepto: factura.concepto,
        montoCentavos: factura.monto_centavos,
        numRef: factura.num_ref,
        uuidCfdi: factura.uuid_cfdi,
        pagadoEl: factura.timbrado_el,
        merkleRoot: factura.merkleRoot,
      });
      return;
    }
    // Tampoco hay CFDI (cobro aún pendiente, p. ej. de una cuenta "piloto" que
    // nunca entra a la cartera visible): muestra su QR/enlace directo desde
    // la vista de CoDi, que sí tiene los datos del cobro, en vez de no hacer nada.
    const cobro = s.cobrosVista.find((c) => c.cuenta_id === cuentaId);
    if (cobro) {
      const metodo = cobro.metodo === "qr" || cobro.metodo === "pn" || cobro.metodo === "enlace" ? cobro.metodo : "enlace";
      s.setCobroActivo({
        cobroId: cobro.id,
        chargeId: cobro.pey_transaction_id ?? cobro.id,
        metodo,
        numRef: cobro.num_ref,
        montoCentavos: cobro.monto_centavos,
        qrDataUrl: null,
        codiId: null,
        paymentUrl: cobro.payment_url,
        cuentaId: cobro.cuenta_id,
        clienteNombre: cobro.cliente_nombre,
      });
      s.setShowQrModal(true);
    }
  }

  function openVerifyFromAccount(abono?: AbonoDetalle) {
    if (abono) {
      s.setVerifyTarget({
        cuentaId: s.activeCuenta?.id ?? "",
        cobroId: abono.cobroId,
        clienteNombre: s.activeCuenta?.cliente_nombre ?? "Cliente",
        concepto: s.activeCuenta?.concepto ?? "Comprobante CFDI 4.0",
        montoCentavos: abono.montoCentavos,
        numRef: abono.numRef,
        uuidCfdi: abono.factura?.uuidCfdi,
        pagadoEl: abono.pagadoEl,
        merkleRoot: abono.merkle.root,
      });
      return;
    }
    const latestFac = s.facturasVista.find((f) => s.activeCuenta && f.cliente_nombre === s.activeCuenta.cliente_nombre) ?? s.facturasVista[0];
    if (latestFac) {
      s.setVerifyTarget({
        cuentaId: latestFac.cuenta_id,
        cobroId: latestFac.cobro_id,
        clienteNombre: latestFac.cliente_nombre,
        concepto: latestFac.concepto,
        montoCentavos: latestFac.monto_centavos,
        uuidCfdi: latestFac.uuid_cfdi,
        pagadoEl: latestFac.timbrado_el,
        merkleRoot: latestFac.merkleRoot,
      });
    }
  }

  const cuotaModalLabel = useMemo(() => {
    if (!s.cobroActivo) return undefined;
    if (s.totalCuotasPlan > 1 && s.cobroActivo.montoCentavos < s.saldoCuentaActiva) {
      const totFmt = s.activeCuenta
        ? new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(s.activeCuenta.monto_centavos) / 100)
        : "";
      return `Cuota ${s.cuotaNumeroActual} de ${s.totalCuotasPlan} · Plan ${totFmt}`;
    }
    return "Liquidación total";
  }, [s.cobroActivo, s.totalCuotasPlan, s.cuotaNumeroActual, s.saldoCuentaActiva, s.activeCuenta]);

  return (
    <div className="demo-shell" data-theme={s.theme}>
      <CommandSidebar activeNav={s.activeNav} onSelectNav={handleSelectNav} />
      <div className="cc-main">
        <CommandTopbar
          theme={s.theme} onToggleTheme={s.toggleTheme} activeView={s.activeView}
          onOpenPiloto={() => s.setShowPilotoModal(true)} onOpenHelp={s.abrirMenuAyuda} onOpenMcp={abrirPasoMcp}
        />
        <SessionStatusBar channels={channels} onResetDemo={s.reiniciarDemo} />
        <main className={`cc-content ${s.activeView !== "cobranza" ? "cc-content-scroll" : ""}`}>
          {s.activeView === "cobranza" && (
            <>
              <KpiSummaryRow
                porCobrarCentavos={s.kpis.porCobrarCentavos}
                cuentasConSaldoCount={s.kpis.cuentasConSaldoCount}
                recuperadoCentavos={s.kpis.recuperadoCentavos}
                pagadasCount={s.kpis.pagadasCount}
                abonosExtraCount={s.kpis.abonosExtraCount}
                ahorroCodiCentavos={s.kpis.ahorroCodiCentavos}
              />
              <div className="cc-workspace-2col">
                <section className="cc-col" aria-label="Lista de deudores">
                  <AgendaDeudores
                    cuentas={s.cuentasCartera} planesByCuenta={s.planesByCuenta} activeId={s.activeCuenta?.id ?? s.activeId}
                    setActiveId={s.setActiveId} configured={configured} descuentoPctByCuenta={s.descuentoPctByCuenta}
                    searchQuery={s.searchQuery} setSearchQuery={s.setSearchQuery} showAgendaForm={s.showAgendaForm}
                    setShowAgendaForm={s.setShowAgendaForm} showSheetBox={s.showSheetBox} setShowSheetBox={s.setShowSheetBox}
                    agendaForm={s.agendaForm} setAgendaForm={s.setAgendaForm} agendaStatus={s.agendaStatus}
                    registrarDeudor={carteraActions.registrarDeudor} sheetUrl={s.sheetUrl} setSheetUrl={s.setSheetUrl}
                    sheetStatus={s.sheetStatus} sincronizarCartera={carteraActions.sincronizarCartera}
                    onOpenPiloto={() => s.setShowPilotoModal(true)}
                  />
                </section>
                <section className="cc-col" aria-label="Flujo de cobro y simulador">
                  <FlujoCobroPanel
                    activeCuenta={s.activeCuenta} activePlan={s.activePlan} detalle={s.detalle} detalleLoading={s.detalleLoading}
                    saldoCuentaActiva={s.saldoCuentaActiva} montoACobrar={s.montoACobrar} cuotaActivaCentavos={s.cuotaActivaCentavos}
                    cuotaNumeroActual={s.cuotaNumeroActual} totalCuotasPlan={s.totalCuotasPlan} prontoPagoPct={s.activeProntoPagoPct}
                    onToggleProntoPago={() => {
                      if (!s.activeCuenta) return;
                      const pct = s.politica.maxDescuentoProntoPago || 0.05;
                      s.setDescuentoPctByCuenta((prev) => ({ ...prev, [s.activeCuenta!.id]: (prev[s.activeCuenta!.id] ?? 0) > 0 ? 0 : pct }));
                      s.setMontoElegidoCentavos(null);
                      s.setCobroActivo(null);
                    }}
                    setMontoElegidoCentavos={s.setMontoElegidoCentavos} setCobroActivo={s.setCobroActivo} cargarDetalle={s.cargarDetalle}
                    onChangePlan={actions.cambiarPlan} planLoading={s.planLoading} showAgendarForm={s.showAgendarForm}
                    setShowAgendarForm={s.setShowAgendarForm} agendarForm={s.agendarForm} setAgendarForm={s.setAgendarForm}
                    agendarStatus={s.agendarStatus} agendarSeguimiento={carteraActions.agendarSeguimiento}
                    cancelarSeguimiento={carteraActions.cancelarSeguimiento} cronState={s.cronState} correrCron={carteraActions.correrCron}
                    generarCobroMetodo={actions.generarCobroMetodo} loadingCobro={s.loadingCobro} cobroError={s.cobroError}
                    cobroActivo={s.cobroActivo} onOpenQrModal={() => s.setShowQrModal(true)}
                    onOpenVerifyModal={openVerifyFromAccount} payerPhone={s.payerPhone} setPayerPhone={s.setPayerPhone}
                    usarRfc={s.usarRfc} setUsarRfc={s.setUsarRfc} rfc={s.rfc} setRfc={s.setRfc} vapiPhone={s.vapiPhone}
                    setVapiPhone={s.setVapiPhone} vapiPhonePreview={s.vapiPhonePreview} vapiResult={s.vapiResult}
                    lanzarVapi={actions.lanzarVapi} waState={s.waState}
                    enviarRecordatorioWhatsApp={actions.enviarRecordatorioWhatsApp} chatInput={s.chatInput}
                    setChatInput={s.setChatInput} chatHistory={s.chatHistory} chatLoading={s.chatLoading}
                    enviarNegociacion={actions.enviarNegociacion}
                  />
                </section>
              </div>
            </>
          )}
          <DemoSecondaryViews
            activeView={s.activeView} cuentasCartera={s.cuentasCartera} cuentas={s.cuentas} recuperadoCentavos={s.kpis.recuperadoCentavos} setCuentas={s.setCuentas}
            setActiveId={s.setActiveId} setActiveView={s.setActiveView} setActiveNav={s.setActiveNav} logs={s.logs}
            cobrosVista={s.cobrosVista} facturasVista={s.facturasVista} vistasLoading={s.vistasLoading}
            recargarVistas={s.recargarVistas} abrirCuentaDesdeVista={abrirCuentaDesdeVista}
            setVerifyTarget={s.setVerifyTarget} verifyTarget={s.verifyTarget} resetSignal={s.resetSignal}
            reiniciarDemo={s.reiniciarDemo} politica={s.politica} showPoliticaPanel={s.showPoliticaPanel}
            setShowPoliticaPanel={s.setShowPoliticaPanel} politicaForm={s.politicaForm} setPoliticaForm={s.setPoliticaForm}
            politicaStatus={s.politicaStatus} guardarPolitica={carteraActions.guardarPolitica} cronState={s.cronState}
            correrCron={carteraActions.correrCron} showQrModal={s.showQrModal} setShowQrModal={s.setShowQrModal}
            cobroActivo={s.cobroActivo} activeCuenta={s.activeCuenta} cuotaModalLabel={cuotaModalLabel}
            detalle={s.detalle} openVerifyFromAccount={openVerifyFromAccount}
            showPilotoModal={s.showPilotoModal} setShowPilotoModal={s.setShowPilotoModal}
          />
        </main>
      </div>

      <OnboardingWizard
        open={s.wizardOpen}
        mode={s.wizardMode}
        stepIndex={s.wizardStep}
        onClose={s.cerrarWizard}
        onStart={() => {
          s.setWizardMode("step");
          s.setWizardStep(0);
        }}
        onPrev={() => s.setWizardStep((n) => Math.max(0, n - 1))}
        onNext={() => s.setWizardStep((n) => Math.min(ONBOARDING_STEPS.length - 1, n + 1))}
        onJumpTo={(i) => {
          s.setWizardMode("step");
          s.setWizardStep(i);
        }}
        onOpenMenu={s.abrirMenuAyuda}
        onNavigate={handleSelectNav}
        onFinish={terminarWizard}
      />
    </div>
  );
}
