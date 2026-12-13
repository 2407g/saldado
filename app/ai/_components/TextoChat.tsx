/**
 * Texto de una burbuja de Saldado AI con formato mínimo: **negritas** se ven
 * en negritas y las líneas citadas ("> ...") pierden el signo. El resto queda
 * como texto plano (la burbuja respeta saltos de línea). Solo los enlaces del
 * propio sitio (mismo origen, p. ej. /pagar/...) se vuelven clicables.
 */
import { Fragment } from "react";

/** Vuelve clicables solo los enlaces que empiezan con el origen del sitio. */
function conEnlaces(texto: string, clave: string, origen?: string) {
  if (!origen) return texto;
  const partes = texto.split(/(https?:\/\/[^\s)"']+)/g);
  return partes.map((p, i) => {
    const limpio = p.replace(/[.,;:]+$/, "");
    if (limpio.startsWith(`${origen}/`)) {
      return (
        <Fragment key={`${clave}-e${i}`}>
          <a
            className="sai-enlace"
            href={limpio}
            target="_blank"
            rel="noopener noreferrer"
          >
            {limpio}
          </a>
          {p.slice(limpio.length)}
        </Fragment>
      );
    }
    return <Fragment key={`${clave}-e${i}`}>{p}</Fragment>;
  });
}

/** Parte una línea en trozos normales y en negritas marcadas con **. */
function conNegritas(linea: string, clave: string, origen?: string) {
  const partes = linea.split(/(\*\*[^*]+\*\*)/g);
  return partes.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={`${clave}-${i}`}>{p.slice(2, -2)}</strong>
    ) : (
      <Fragment key={`${clave}-${i}`}>
        {conEnlaces(p.replace(/\*\*/g, ""), `${clave}-${i}`, origen)}
      </Fragment>
    ),
  );
}

export function TextoChat({
  texto,
  origen,
}: {
  texto: string;
  origen?: string;
}) {
  const lineas = texto.split("\n");
  return (
    <>
      {lineas.map((l, i) => {
        const cita = /^>\s?/.test(l);
        const limpia = cita ? l.replace(/^>\s?/, "") : l;
        return (
          <Fragment key={i}>
            {cita ? (
              <span className="sai-cita">
                {conNegritas(limpia, String(i), origen)}
              </span>
            ) : (
              conNegritas(limpia, String(i), origen)
            )}
            {i < lineas.length - 1 ? "\n" : null}
          </Fragment>
        );
      })}
    </>
  );
}
