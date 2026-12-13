/**
 * Copia texto al portapapeles de forma confiable en Safari de iPhone y en
 * Chrome de escritorio.
 *
 * Primero copia de forma síncrona con un textarea temporal (sigue funcionando
 * dentro del mismo toque, aunque justo después se abra otra pestaña) y luego
 * intenta la API moderna del portapapeles. Devuelve true si alguno funcionó.
 */

/** Copia dentro del mismo toque, sin esperas. Devuelve true si el navegador lo aceptó. */
export function copiarConSeleccion(texto: string): boolean {
  if (typeof document === "undefined") return false;
  const area = document.createElement("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  // 16px evita que Safari de iPhone haga zoom; fuera de pantalla para que no se vea.
  area.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0;font-size:16px;";
  document.body.appendChild(area);
  const enfocadoAntes = document.activeElement as HTMLElement | null;
  let ok = false;
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, texto.length);
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(area);
    enfocadoAntes?.focus?.();
  }
  return ok;
}

/** Copia con el textarea y además con navigator.clipboard cuando existe. */
export async function copiarTexto(texto: string): Promise<boolean> {
  const okSincrono = copiarConSeleccion(texto);
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      return okSincrono;
    }
  }
  return okSincrono;
}
