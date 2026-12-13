"use client";

/**
 * Línea de tiempo de una orden de cobro en Saldado AI. Cada etapa sale de lo
 * que las herramientas regresaron de verdad; lo que aún no pasa (el pago, el
 * saldo, el CFDI) se muestra pendiente, con un botón para preguntar si ya pagó.
 */
import { etapasOrden, type EstadoEtapa, type PasoOrden } from "@/lib/saldado-ai/orden";

const MARCA: Record<EstadoEtapa, string> = {
  hecho: "Hecho",
  pendiente: "Pendiente",
  tablero: "En el tablero",
  error: "Falló",
};

interface Props {
  pasos: PasoOrden[];
  ocupado: boolean;
  onPreguntarPago: () => void;
}

export default function OrdenCompleta({ pasos, ocupado, onPreguntarPago }: Props) {
  const etapas = etapasOrden(pasos);
  const hayCobro = etapas.some((e) => e.id === "codi" && e.estado === "hecho");
  const pagado = etapas.some((e) => e.id === "pago" && e.estado === "hecho");
  return (
    <section className="sai-orden" aria-label="Avance de la orden de cobro">
      <h2 className="sai-orden-titulo">La orden, paso a paso</h2>
      <ol className="sai-orden-lista">
        {etapas.map((e) => (
          <li key={e.id} className={`sai-etapa sai-etapa-${e.estado}`}>
            <span className="sai-etapa-punto" aria-hidden />
            <span className="sai-etapa-cuerpo">
              <span className="sai-etapa-titulo">{e.titulo}</span>
              <span className="sai-etapa-detalle">{e.detalle}</span>
            </span>
            <span className="sai-etapa-marca">{MARCA[e.estado]}</span>
          </li>
        ))}
      </ol>
      {hayCobro && !pagado ? (
        <button type="button" className="sai-orden-boton" onClick={onPreguntarPago} disabled={ocupado}>
          ¿Ya pagó?
        </button>
      ) : null}
    </section>
  );
}
