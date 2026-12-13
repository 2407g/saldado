/**
 * Texto de una burbuja de Saldado AI con formato mínimo: **negritas** se ven
 * en negritas y las líneas citadas ("> ...") pierden el signo. El resto queda
 * como texto plano (la burbuja respeta saltos de línea).
 */
import { Fragment } from "react";

/** Parte una línea en trozos normales y en negritas marcadas con **. */
function conNegritas(linea: string, clave: string) {
  const partes = linea.split(/(\*\*[^*]+\*\*)/g);
  return partes.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={`${clave}-${i}`}>{p.slice(2, -2)}</strong>
    ) : (
      <Fragment key={`${clave}-${i}`}>{p.replace(/\*\*/g, "")}</Fragment>
    ),
  );
}

export function TextoChat({ texto }: { texto: string }) {
  const lineas = texto.split("\n");
  return (
    <>
      {lineas.map((l, i) => {
        const cita = /^>\s?/.test(l);
        const limpia = cita ? l.replace(/^>\s?/, "") : l;
        return (
          <Fragment key={i}>
            {cita ? (
              <span className="sai-cita">{conNegritas(limpia, String(i))}</span>
            ) : (
              conNegritas(limpia, String(i))
            )}
            {i < lineas.length - 1 ? "\n" : null}
          </Fragment>
        );
      })}
    </>
  );
}
