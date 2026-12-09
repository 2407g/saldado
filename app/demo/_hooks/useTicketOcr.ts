"use client";

/**
 * Hook de lectura OCR asistida de tickets/facturas para prellenado seguro del alta de deuda.
 */
import { useEffect, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";

export interface AgendaFormState {
  clienteNombre: string;
  telefono: string;
  concepto: string;
  referencia?: string;
  montoPesos: string;
  venceEl?: string;
}

export interface OcrAssistState {
  loading: boolean;
  fromOcr: boolean;
  fileName?: string;
  rfc?: string;
  fecha?: string;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  calculado?: number;
  desglosaImpuestos?: boolean;
  confianzaGeneral?: number;
  confianzaMonto?: number;
  confianzaReferencia?: number;
  alertaMatematica?: boolean;
  alertaReferencia?: boolean;
  segundaPasada?: boolean;
  totalEnDisputa?: boolean;
  referenciaEnDisputa?: boolean;
  warn?: string;
}

export const MAX_OCR_PER_SESSION = 20;
const OCR_USED_KEY = "saldado_ocr_used_v1";
// Tipos que el servidor acepta tal cual (valida magic bytes JPEG/PNG/WEBP).
// Cualquier otra imagen (p. ej. HEIC/HEIF de iPhone) se reconvierte a JPEG.
const SERVER_READY_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

/** Reconvierte un dataURL a JPEG (maxSide 1600) vía canvas; si falla, devuelve el original. */
function reencodeToJpeg(rawDataUrl: string): Promise<string> {
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      // Resolución alta: los centavos del TOTAL son dígitos pequeños; a 1600px
      // se perdían. 2200px + calidad 0.92 los deja legibles sin pasarse del
      // límite de imagen de la API.
      const maxSide = 2200;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

async function prepareTicketDataUrl(file: File): Promise<string> {
  const type = file.type.toLowerCase();
  // Aceptamos cualquier imagen (incluye HEIC/HEIF sin `type` fiable en iOS);
  // solo rechazamos lo que claramente NO es imagen (PDF, etc.).
  if (type && !type.startsWith("image/")) {
    throw new Error("Sube una foto del ticket (imagen JPG, PNG, WebP o HEIC).");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    reader.readAsDataURL(file);
  });

  // Reconvertir a JPEG si el formato no lo soporta el servidor (HEIC de iPhone,
  // etc.) o si la foto pesa >1.4 MB (fotos de celular). Garantiza que lo que
  // llega al endpoint tenga magic bytes JPEG válidos.
  const serverReady = SERVER_READY_MIME.has(type);
  if (serverReady && file.size <= 1_400_000) return rawDataUrl;
  return reencodeToJpeg(rawDataUrl);
}

export function useTicketOcr(opts: {
  setShowAgendaForm: Dispatch<SetStateAction<boolean>>;
  setShowSheetBox: Dispatch<SetStateAction<boolean>>;
  setAgendaForm: Dispatch<SetStateAction<AgendaFormState>>;
}) {
  const { setShowAgendaForm, setShowSheetBox, setAgendaForm } = opts;
  const [ocrState, setOcrState] = useState<OcrAssistState>({ loading: false, fromOcr: false });
  const [ocrUsed, setOcrUsed] = useState<number>(0);

  useEffect(() => {
    try {
      const saved = Number(window.sessionStorage.getItem(OCR_USED_KEY) ?? "0");
      if (Number.isFinite(saved) && saved >= 0) {
        setOcrUsed(Math.min(MAX_OCR_PER_SESSION, saved));
      }
    } catch (err) {
      console.warn("[ocr] sessionStorage no disponible:", err instanceof Error ? err.message : "error");
    }
  }, []);

  function bumpOcrUsage(serverRemaining?: number) {
    setOcrUsed((prev) => {
      const next =
        typeof serverRemaining === "number" && Number.isFinite(serverRemaining)
          ? Math.min(MAX_OCR_PER_SESSION, Math.max(prev + 1, MAX_OCR_PER_SESSION - serverRemaining))
          : Math.min(MAX_OCR_PER_SESSION, prev + 1);
      try {
        window.sessionStorage.setItem(OCR_USED_KEY, String(next));
      } catch (err) {
        console.warn("[ocr] no se pudo persistir cuota local:", err instanceof Error ? err.message : "error");
      }
      return next;
    });
  }

  async function handleTicketFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setShowAgendaForm(true);
    setShowSheetBox(false);

    if (ocrUsed >= MAX_OCR_PER_SESSION) {
      setAgendaForm({ clienteNombre: "", telefono: "", concepto: "", referencia: "", montoPesos: "", venceEl: "" });
      setOcrState({
        loading: false,
        fromOcr: false,
        fileName: file.name,
        warn: `Usaste tus ${MAX_OCR_PER_SESSION} lecturas OCR de esta sesión. Puedes capturar la deuda manualmente sin límite.`,
      });
      return;
    }

    setOcrState({ loading: true, fromOcr: false, fileName: file.name });

    try {
      const image = await prepareTicketDataUrl(file);
      const res = await fetch("/api/ocr/ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        detail?: string;
        remaining?: number;
        datos?: {
          negocio: string;
          rfc: string;
          fecha: string;
          numero_ticket: string;
          concepto: string;
          subtotal: number;
          iva: number;
          descuento: number;
          total: number;
          celular: string;
          confianza_general: number;
          confianza_campos: { monto: number; referencia: number };
          calculado: number;
          desglosa_impuestos: boolean;
          alerta_matematica: boolean;
          alerta_referencia: boolean;
          segunda_pasada: boolean;
          total_en_disputa?: boolean;
          referencia_en_disputa?: boolean;
        };
      };

      if (res.status === 429) {
        bumpOcrUsage(0);
        throw new Error(data.detail ?? `Límite de ${MAX_OCR_PER_SESSION} lecturas por sesión alcanzado. Captura manualmente.`);
      }

      bumpOcrUsage(data.remaining);
      if (!res.ok || !data.ok || !data.datos) {
        throw new Error(data.detail ?? "No pudimos leer el ticket. Captura los datos manualmente.");
      }

      const d = data.datos;
      const cleanRef = (d.numero_ticket ?? "").replace(/[^a-zA-Z0-9]/g, "");
      setAgendaForm({
        clienteNombre: d.negocio ?? "",
        telefono: d.celular ?? "",
        concepto: d.concepto ?? (cleanRef ? `Ticket ${cleanRef}` : ""),
        referencia: cleanRef,
        montoPesos: d.total >= 0.01 ? d.total.toFixed(2) : "",
        venceEl: d.fecha ?? "",
      });

      const warnParts: string[] = [];
      if (d.alerta_matematica && d.desglosa_impuestos) {
        warnParts.push(
          `El desglose calculado ($${d.calculado.toFixed(2)}) difiere del TOTAL impreso ($${d.total.toFixed(2)}). Revisa el monto antes de guardar.`,
        );
      }
      // Disputa entre las dos lecturas o confianza baja: el dato NO es
      // fiable aunque venga prellenado. Antes solo se avisaba si el
      // desglose no cuadraba; el caso CLIKSTORE (total y folio mal leídos
      // con 92% de confianza) no mostraba ninguna advertencia.
      if (d.total_en_disputa) {
        warnParts.push(
          "El TOTAL quedó en disputa entre las dos lecturas del ticket: revisa el monto en la foto y corrígelo antes de guardar.",
        );
      }
      if (d.referencia_en_disputa) {
        warnParts.push(
          "El folio quedó en disputa entre las dos lecturas del ticket: revisa el número en la foto y corrígelo antes de guardar.",
        );
      }
      if (!d.total_en_disputa && !d.referencia_en_disputa && d.confianza_general < 50) {
        warnParts.push(
          "Lectura con baja confianza: revisa monto y folio en la foto antes de guardar.",
        );
      }
      if (d.alerta_referencia && !d.referencia_en_disputa) {
        warnParts.push("El folio no se leyó con certeza: revísalo antes de guardar.");
      }
      if (!d.negocio || d.total < 0.01) {
        warnParts.push("Faltó leer algún dato obligatorio en el ticket. Complétalo antes de guardar.");
      }

      setOcrState({
        loading: false,
        fromOcr: true,
        fileName: file.name,
        rfc: d.rfc,
        fecha: d.fecha,
        subtotal: d.subtotal,
        iva: d.iva,
        descuento: d.descuento,
        calculado: d.calculado,
        desglosaImpuestos: d.desglosa_impuestos,
        confianzaGeneral: d.confianza_general,
        confianzaMonto: d.confianza_campos.monto,
        confianzaReferencia: d.confianza_campos.referencia,
        alertaMatematica: d.alerta_matematica,
        alertaReferencia: d.alerta_referencia,
        segundaPasada: d.segunda_pasada,
        totalEnDisputa: d.total_en_disputa ?? false,
        referenciaEnDisputa: d.referencia_en_disputa ?? false,
        warn: warnParts.length > 0 ? warnParts.join(" ") : undefined,
      });
    } catch (err) {
      setAgendaForm({ clienteNombre: "", telefono: "", concepto: "", referencia: "", montoPesos: "", venceEl: "" });
      setOcrState({
        loading: false,
        fromOcr: false,
        fileName: file.name,
        warn: err instanceof Error ? err.message : "No pudimos leer el ticket. Captura los datos manualmente.",
      });
    }
  }

  const remainingOcr = Math.max(0, MAX_OCR_PER_SESSION - ocrUsed);
  return { ocrState, setOcrState, remainingOcr, handleTicketFile };
}
