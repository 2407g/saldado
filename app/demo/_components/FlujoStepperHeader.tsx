"use client";

/**
 * Encabezado de cuenta activa, stepper de 5 etapas y banda de cuenta liquidada en FlujoCobroPanel.
 */
import { CheckIcon } from "@/components/Icons";
import { mxn, type AbonoDetalle, type Cuenta, type DetalleResponse } from "./types";

// Zona horaria fija (igual que lib/dates-mx.ts): sin esto, formatear con el
// huso del runtime hace que el servidor (Vercel, UTC) y el navegador del
// visitante difieran en el texto renderizado -> error de hidratación de React.
const MX_TZ = "America/Mexico_City";

function shortDateOrTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return (
    d.toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: MX_TZ }) +
    " " +
    d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: MX_TZ })
  );
}

interface Props {
  activeCuenta: Cuenta;
  detalle: DetalleResponse | null;
  /** `true` mientras se pide `/api/cuentas/[id]/detalle` al cambiar de cuenta. */
  detalleLoading?: boolean;
  saldoCuentaActiva: number;
  prontoPagoPct: number;
  isPagada: boolean;
  onOpenVerifyModal: (abono?: AbonoDetalle) => void;
}

export default function FlujoStepperHeader({
  activeCuenta,
  detalle,
  detalleLoading,
  saldoCuentaActiva,
  prontoPagoPct,
  isPagada,
  onOpenVerifyModal,
}: Props) {
  const abonadoCentavos = detalle?.ok
    ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos
    : Number(activeCuenta.pagado_centavos ?? 0);
  const primerAbono = detalle?.abonos?.[0] ?? null;
  const idSuffix = activeCuenta.id.replace(/-/g, "").slice(-4).toUpperCase();

  // Liquidada de verdad (saldo $0) — a diferencia de "tuvo algún abono", que
  // antes marcaba "Cobro" como completado incluso con saldo pendiente (p. ej.
  // cuota 2 de 3 ya abonada, $2 de $3 aún por cobrar).
  const liquidada = isPagada || saldoCuentaActiva <= 0;
  const haAbonado = abonadoCentavos > 0 || isPagada;
  const stampedDone = Boolean(primerAbono?.factura);
  const totalCuotas = detalle?.plan && detalle.plan.parcialidades > 1 ? detalle.plan.parcialidades : null;
  const negociado = Boolean(detalle?.plan);
  // Cuántas cuotas del calendario ya están marcadas `pagada` (fuente real del
  // propio detalle, no una inferencia local) — sirve tanto para "Cobro" como
  // para "Verificación" sin duplicar lógica de conteo.
  const cuotasPagadas = detalle?.calendario?.filter((c) => c.pagada).length ?? (haAbonado ? 1 : 0);
  const cuotaEnCurso = detalle?.siguienteCuota?.numero ?? (totalCuotas ? Math.min(totalCuotas, cuotasPagadas + 1) : null);

  const steps = [
    { label: "Agenda", sub: shortDateOrTime(activeCuenta.creado_el) ?? "Registrada", state: "done" as const },
    {
      label: "Negociación",
      sub: negociado
        ? `Plan de ${detalle!.plan!.parcialidades} pagos · ${shortDateOrTime(detalle!.plan!.acordadoEl) ?? "acordado"}`
        : "Pago único",
      state: negociado ? ("done" as const) : ("pending" as const),
    },
    {
      label: "Cobro",
      sub: liquidada
        ? (shortDateOrTime(primerAbono?.pagadoEl) ?? "Completado")
        : totalCuotas && cuotaEnCurso
          ? `Pago ${cuotaEnCurso} de ${totalCuotas} en curso`
          : "En curso",
      state: liquidada ? ("done" as const) : ("active" as const),
    },
    {
      label: "Verificación",
      sub: !haAbonado
        ? "Pendiente"
        : totalCuotas
          ? `Cuota ${Math.max(1, cuotasPagadas)}/${totalCuotas} validada`
          : (shortDateOrTime(primerAbono?.pagadoEl) ?? "Validado"),
      state: haAbonado ? ("done" as const) : ("pending" as const),
    },
    {
      label: "Timbrado",
      sub: !stampedDone
        ? "Pendiente"
        : totalCuotas
          ? `CFDI cuota ${Math.max(1, cuotasPagadas)}/${totalCuotas}`
          : (shortDateOrTime(primerAbono?.factura?.timbradoEl) ?? "CFDI 4.0 ✓"),
      state: stampedDone ? ("done" as const) : ("pending" as const),
    },
  ];

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.02em" }}>
            Flujo de cobro — {activeCuenta.cliente_nombre}
          </h2>
          <div className="concepto" style={{ marginTop: 4, fontSize: 13 }}>
            <strong className="tabular" style={{ color: isPagada ? "var(--cc-ok)" : "var(--cc-text)" }}>
              {mxn(saldoCuentaActiva)}
            </strong>{" "}
            • {activeCuenta.concepto} • ID: #SAL-{idSuffix}
            {prontoPagoPct > 0 && !isPagada ? ` • ${Math.round(prontoPagoPct * 100)}% pronto pago` : ""}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{
            borderRadius: 999,
            borderColor: "rgba(52, 211, 153, 0.45)",
            color: "var(--cc-ok)",
            padding: "5px 12px",
          }}
          onClick={() => onOpenVerifyModal(primerAbono ?? undefined)}
        >
          <span>CFDI 4.0 + Merkle</span>
          <CheckIcon size={12} />
        </button>
      </div>

      <div className="cc-tabsteps" id="cc-pipeline-stepper">
        {detalleLoading && !detalle
          ? // Esqueleto mientras carga el detalle real (plan, calendario de
            // cuotas): sin esto se alcanzaba a ver "Pago único / En curso"
            // durante ~1s y luego saltaba al estado real ("Plan de 3 pagos
            // / Pago 2 de 3"), un parpadeo que se nota feo frente al jurado.
            steps.map((st) => (
              <div key={st.label} className="cc-tabstep" style={{ opacity: 0.55 }}>
                <div className="cc-tabstep-top">
                  <div className="cc-tabstep-circle" />
                  <span className="cc-tabstep-title">{st.label}</span>
                </div>
                <span
                  className="cc-tabstep-sub"
                  style={{ display: "inline-block", width: "70%", height: 11, borderRadius: 4, background: "currentColor", opacity: 0.18 }}
                />
              </div>
            ))
          : steps.map((st) => (
              <div
                key={st.label}
                className={`cc-tabstep ${st.state === "done" ? "cc-tabstep-done" : st.state === "active" ? "cc-tabstep-active" : ""}`}
              >
                <div className="cc-tabstep-top">
                  <div className="cc-tabstep-circle">
                    {st.state === "done" ? <CheckIcon size={11} /> : st.state === "active" ? <span className="cc-tabstep-dot" /> : null}
                  </div>
                  <span className="cc-tabstep-title">{st.label}</span>
                </div>
                <span className="cc-tabstep-sub">{st.sub}</span>
              </div>
            ))}
      </div>

      {isPagada && (
        <div
          className="cc-flujo-band"
          style={{
            borderColor: "rgba(52, 211, 153, 0.4)",
            background: "var(--cc-ok-soft)",
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "var(--cc-ok)" }}>
              PAGADO · $0.00 pendiente ✓
            </div>
            <div className="hint" style={{ fontSize: 12, marginTop: 2 }}>
              Cuenta liquidada ({mxn(activeCuenta.monto_centavos)}). Verifica en vivo o descarga PDF/XML.
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm" onClick={() => onOpenVerifyModal(primerAbono ?? undefined)}>
              <CheckIcon size={13} />
              Verificar en vivo
            </button>
            {primerAbono?.factura && (
              <>
                <a className="btn btn-secondary btn-sm" href={primerAbono.factura.pdfUrl} target="_blank" rel="noreferrer">
                  Ver PDF
                </a>
                <a className="btn btn-secondary btn-sm" href={primerAbono.factura.xmlUrl} target="_blank" rel="noreferrer">
                  Ver XML
                </a>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
