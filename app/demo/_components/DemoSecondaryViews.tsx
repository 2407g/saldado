"use client";

/**
 * Vistas secundarias de la barra lateral (Pipeline, Voz IA, CoDi, CFDI 4.0, Integraciones, Política)
 * y modales activos (`QrCodiModal`, `CfdiVerifyModal`, `PilotoModal`) para `/demo`.
 */
import type { Dispatch, SetStateAction } from "react";
import type { PoliticaCobranza } from "@/lib/cobranza/policy";
import { maskPhone } from "@/lib/privacy";
import CfdiVerifyModal, { type VerifyModalTarget } from "./CfdiVerifyModal";
import CfdiView from "./CfdiView";
import CobrameInlineCard from "./CobrameInlineCard";
import AutorizacionesView from "./AutorizacionesView";
import CobrosCodiView from "./CobrosCodiView";
import type { NavId } from "./CommandSidebar";
import type { TopView } from "./CommandTopbar";
import IntegracionesPanel from "./IntegracionesPanel";
import PilotoModal from "./PilotoModal";
import PipelineView from "./PipelineView";
import PoliticaCronStrip from "./PoliticaCronStrip";
import QrCodiModal from "./QrCodiModal";
import VozLogsView from "./VozLogsView";
import type {
  AuditLogItem,
  CobroActivo,
  CobroVistaItem,
  CronReport,
  Cuenta,
  DetalleResponse,
  FacturaVistaItem,
} from "./types";

interface Props {
  activeView: TopView;
  cuentasCartera: Cuenta[];
  cuentas: Cuenta[];
  recuperadoCentavos: number;
  setCuentas: Dispatch<SetStateAction<Cuenta[]>>;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  setActiveView: Dispatch<SetStateAction<TopView>>;
  setActiveNav: Dispatch<SetStateAction<NavId>>;
  logs: AuditLogItem[];
  cobrosVista: CobroVistaItem[];
  facturasVista: FacturaVistaItem[];
  vistasLoading: boolean;
  recargarVistas: () => Promise<void>;
  abrirCuentaDesdeVista: (cuentaId: string) => void;
  setVerifyTarget: Dispatch<SetStateAction<VerifyModalTarget | null>>;
  verifyTarget: VerifyModalTarget | null;
  resetSignal: number;
  reiniciarDemo: () => void;
  politica: PoliticaCobranza;
  showPoliticaPanel: boolean;
  setShowPoliticaPanel: Dispatch<SetStateAction<boolean>>;
  politicaForm: {
    maxParcialidades: string;
    minPrimerPagoPct: string;
    maxDescuentoPct: string;
    diasEntrePagos: string;
    autoEscalarVoz: boolean;
  };
  setPoliticaForm: Dispatch<
    SetStateAction<{
      maxParcialidades: string;
      minPrimerPagoPct: string;
      maxDescuentoPct: string;
      diasEntrePagos: string;
      autoEscalarVoz: boolean;
    }>
  >;
  politicaStatus: { loading: boolean; ok?: string; err?: string };
  guardarPolitica: () => Promise<void>;
  cronState: { loading: boolean; report?: CronReport; err?: string };
  correrCron: (dryRun: boolean, seguimientoId?: string) => Promise<void>;
  showQrModal: boolean;
  setShowQrModal: Dispatch<SetStateAction<boolean>>;
  cobroActivo: CobroActivo | null;
  activeCuenta: Cuenta | null;
  cuotaModalLabel?: string;
  detalle: DetalleResponse | null;
  openVerifyFromAccount: (abono?: NonNullable<DetalleResponse["abonos"]>[number]) => void;
  showPilotoModal: boolean;
  setShowPilotoModal: Dispatch<SetStateAction<boolean>>;
}

export default function DemoSecondaryViews({
  activeView,
  cuentasCartera,
  cuentas,
  recuperadoCentavos,
  setCuentas,
  setActiveId,
  setActiveView,
  setActiveNav,
  logs,
  cobrosVista,
  facturasVista,
  vistasLoading,
  recargarVistas,
  abrirCuentaDesdeVista,
  setVerifyTarget,
  verifyTarget,
  resetSignal,
  reiniciarDemo,
  politica,
  showPoliticaPanel,
  setShowPoliticaPanel,
  politicaForm,
  setPoliticaForm,
  politicaStatus,
  guardarPolitica,
  cronState,
  correrCron,
  showQrModal,
  setShowQrModal,
  cobroActivo,
  activeCuenta,
  cuotaModalLabel,
  detalle,
  openVerifyFromAccount,
  showPilotoModal,
  setShowPilotoModal,
}: Props) {
  return (
    <>
      {activeView === "pipeline" && (
        <PipelineView cuentas={cuentas} recuperadoCentavos={recuperadoCentavos} onSelectCuenta={abrirCuentaDesdeVista} />
      )}

      {activeView === "voz" && <VozLogsView logs={logs} loading={vistasLoading} onRefresh={() => void recargarVistas()} />}

      {activeView === "codi" && (
        <CobrosCodiView
          cobros={cobrosVista}
          loading={vistasLoading}
          onRefresh={() => void recargarVistas()}
          onSelectCuenta={abrirCuentaDesdeVista}
        />
      )}

      {activeView === "cfdi" && (
        <CfdiView
          facturas={facturasVista}
          loading={vistasLoading}
          onRefresh={() => void recargarVistas()}
          onSelectCuenta={abrirCuentaDesdeVista}
          onOpenVerify={(f) =>
            setVerifyTarget({
              cuentaId: f.cuenta_id,
              cobroId: f.cobro_id,
              clienteNombre: f.cliente_nombre,
              concepto: f.concepto,
              montoCentavos: f.monto_centavos,
              numRef: f.num_ref,
              uuidCfdi: f.uuid_cfdi,
              pagadoEl: f.timbrado_el,
              merkleRoot: f.merkleRoot,
            })
          }
        />
      )}

      {activeView === "recurrentes" && <AutorizacionesView />}

      {activeView === "integraciones" && (
        <IntegracionesPanel
          resetSignal={resetSignal}
          onResetSession={reiniciarDemo}
          onCuentasImportadas={(nuevas) => {
            if (!nuevas.length) return;
            const masked = nuevas.map((n) => ({
              ...n,
              cliente_tel: maskPhone(n.cliente_tel),
              has_phone: Boolean(n.cliente_tel),
            }));
            setCuentas((prev) => {
              const ids = new Set(prev.map((c) => c.id));
              return [...masked.filter((n) => !ids.has(n.id)), ...prev];
            });
            setActiveId(masked[0].id);
            setActiveView("cobranza");
            setActiveNav("cobranza");
          }}
        />
      )}

      {activeView === "politica" && (
        <PoliticaCronStrip
          politica={politica}
          showPoliticaPanel={showPoliticaPanel}
          setShowPoliticaPanel={setShowPoliticaPanel}
          politicaForm={politicaForm}
          setPoliticaForm={setPoliticaForm}
          politicaStatus={politicaStatus}
          guardarPolitica={guardarPolitica}
          cronState={cronState}
          correrCron={correrCron}
        />
      )}

      <QrCodiModal
        open={showQrModal}
        onClose={() => setShowQrModal(false)}
        cobro={cobroActivo}
        clienteNombre={activeCuenta?.cliente_nombre ?? "Cliente"}
        cuotaLabel={cuotaModalLabel}
        pagadoEnVivo={Boolean(activeCuenta && activeCuenta.estatus === "pagada")}
        onOpenVerify={() => {
          setShowQrModal(false);
          openVerifyFromAccount(detalle?.abonos?.[0]);
        }}
      />

      <CfdiVerifyModal target={verifyTarget} onClose={() => setVerifyTarget(null)} />

      <PilotoModal open={showPilotoModal} onClose={() => setShowPilotoModal(false)}>
        <CobrameInlineCard
          key={resetSignal}
          cuentas={cuentas}
          logs={logs}
          onAutoClose={() => setShowPilotoModal(false)}
          onCuentaCreada={(nueva) => {
            setCuentas((prev) => (prev.some((c) => c.id === nueva.id) ? prev : [nueva, ...prev]));
            setActiveId(nueva.id);
          }}
        />
      </PilotoModal>
    </>
  );
}
