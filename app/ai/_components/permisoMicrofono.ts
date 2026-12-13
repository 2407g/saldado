/**
 * Pide el micrófono antes de dictar, para que el navegador muestre su aviso
 * de permiso y, si algo lo impide, Saldado AI diga por qué en vez de quedarse
 * callado. Devuelve un resultado simple que NotaDeVoz convierte en mensaje.
 */

export type ResultadoMicrofono =
  | "ok"
  | "inseguro"
  | "bloqueado"
  | "denegado"
  | "sin-microfono"
  | "ocupado"
  | "sin-acceso";

interface MediosMinimos {
  getUserMedia?: (c: { audio: boolean }) => Promise<{ getTracks: () => { stop: () => void }[] }>;
}

interface PoliticaMinima {
  allowsFeature?: (feature: string) => boolean;
}

export interface EntornoMicrofono {
  seguro: boolean;
  medios?: MediosMinimos;
  politica?: PoliticaMinima;
}

export const MENSAJES_MICROFONO: Record<Exclude<ResultadoMicrofono, "ok" | "sin-acceso">, string> = {
  inseguro: "La nota de voz solo funciona en una página segura (https).",
  bloqueado: "Esta página no tiene permiso de micrófono. Recárgala e intenta otra vez.",
  denegado:
    "El micrófono está bloqueado para Saldado. Ábrelo desde el candado junto a la dirección, permite el micrófono y vuelve a tocar el botón.",
  "sin-microfono": "No encontré micrófono en este equipo.",
  ocupado: "Otra app está usando el micrófono. Ciérrala e intenta otra vez.",
};

/** Clasifica el error de getUserMedia por su nombre (DOMException). */
export function clasificarErrorMicrofono(nombre: string): ResultadoMicrofono {
  if (nombre === "NotAllowedError" || nombre === "SecurityError" || nombre === "PermissionDeniedError") return "denegado";
  if (nombre === "NotFoundError" || nombre === "DevicesNotFoundError" || nombre === "OverconstrainedError") return "sin-microfono";
  if (nombre === "NotReadableError" || nombre === "TrackStartError" || nombre === "AbortError") return "ocupado";
  return "sin-acceso";
}

/**
 * Revisa el contexto y pide el micrófono. Si el navegador no tiene
 * getUserMedia devuelve "sin-acceso" y deja que el dictado pida el permiso.
 */
export async function pedirMicrofono(entorno: EntornoMicrofono): Promise<ResultadoMicrofono> {
  if (!entorno.seguro) return "inseguro";
  if (entorno.politica?.allowsFeature && !entorno.politica.allowsFeature("microphone")) return "bloqueado";
  const pedir = entorno.medios?.getUserMedia;
  if (!pedir) return "sin-acceso";
  try {
    const flujo = await pedir.call(entorno.medios, { audio: true });
    flujo.getTracks().forEach((pista) => pista.stop());
    return "ok";
  } catch (error) {
    const nombre = error instanceof Error ? error.name : "";
    return clasificarErrorMicrofono(nombre);
  }
}

/** Arma el entorno real del navegador sin tocar APIs en el servidor. */
export function entornoNavegador(): EntornoMicrofono {
  if (typeof window === "undefined") return { seguro: false };
  const doc = document as Document & { permissionsPolicy?: PoliticaMinima; featurePolicy?: PoliticaMinima };
  return {
    seguro: window.isSecureContext,
    medios: navigator.mediaDevices as MediosMinimos | undefined,
    politica: doc.permissionsPolicy ?? doc.featurePolicy,
  };
}
