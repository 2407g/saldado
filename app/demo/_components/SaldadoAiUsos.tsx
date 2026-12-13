/**
 * Bloque del punto 8 del wizard: la orden de ejemplo de Saldado AI, lo que
 * hace hoy en vivo y lo que viene, con un enlace para probarlo con la voz.
 */
import Link from "next/link";
import type { ExtraSaldadoAi } from "./onboarding-data";

export default function SaldadoAiUsos({ extra }: { extra: ExtraSaldadoAi }) {
  return (
    <div className="cc-sai-usos">
      <blockquote className="cc-sai-ejemplo">“{extra.ejemplo}”</blockquote>
      <p className="cc-sai-explica">{extra.explicacion}</p>
      <Link className="cc-sai-probar" href="/ai">
        Pruébalo con tu voz en Saldado AI →
      </Link>
      <h3 className="cc-sai-subtitulo">{extra.usosTitulo}</h3>
      <ul className="cc-sai-lista">
        {extra.usos.map((u) => (
          <li key={u.texto} className={`cc-sai-uso cc-sai-${u.estado}`}>
            <span className="cc-sai-uso-texto">
              {u.texto}
              {u.nota ? <small>{u.nota}</small> : null}
            </span>
            <span className="cc-sai-marca">{u.estado === "vivo" ? "En vivo" : "Próximamente"}</span>
          </li>
        ))}
      </ul>
      <p className="cc-sai-dif">
        <b>Diferenciador.</b> {extra.diferenciador}
      </p>
      <p className="cc-sai-cierre">{extra.cierre}</p>
    </div>
  );
}
