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

/**
 * Mejora la foto para OCR: (1) recorta el fondo oscuro de la foto quedándose
 * con el ticket (sube la resolución efectiva del texto), (2) escala el lado
 * largo a ~1700 px —upscale si la foto es chica, downscale si es enorme— y
 * (3) aplica gris + contraste suave para realzar la impresión térmica. Siempre
 * devuelve JPEG (magic bytes válidos). Si algo falla, devuelve el original.
 */
function enhanceForOcr(rawDataUrl: string): Promise<string> {
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const W = img.width, H = img.height;
        // 1. Bounding box de píxeles claros (el ticket) sobre fondo oscuro.
        const probe = document.createElement("canvas");
        probe.width = W;
        probe.height = H;
        const pctx = probe.getContext("2d");
        if (!pctx) return resolve(rawDataUrl);
        pctx.drawImage(img, 0, 0);
        const d0 = pctx.getImageData(0, 0, W, H).data;
        const stepPx = Math.max(1, Math.floor(Math.max(W, H) / 700));
        let minX = W, minY = H, maxX = 0, maxY = 0, found = false;
        for (let y = 0; y < H; y += stepPx) {
          for (let x = 0; x < W; x += stepPx) {
            const i = (y * W + x) * 4;
            const lum = 0.299 * d0[i] + 0.587 * d0[i + 1] + 0.114 * d0[i + 2];
            if (lum > 55) {
              found = true;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        let sx = 0, sy = 0, sw = W, sh = H;
        if (found) {
          const pad = Math.round(Math.max(W, H) * 0.015);
          const cx0 = Math.max(0, minX - pad), cy0 = Math.max(0, minY - pad);
          const cx1 = Math.min(W - 1, maxX + pad), cy1 = Math.min(H - 1, maxY + pad);
          const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
          // Recortar solo si elimina un borde significativo (>8% del área).
          if (cw * ch < 0.92 * W * H && cw > 40 && ch > 40) {
            sx = cx0; sy = cy0; sw = cw; sh = ch;
          }
        }
        // 2. Escalar el lado largo a ~1700 px (cap de upscale 3x).
        const target = 1700;
        const scale = Math.min(3, target / Math.max(sw, sh, 1));
        const ow = Math.max(1, Math.round(sw * scale)), oh = Math.max(1, Math.round(sh * scale));
        const oc = document.createElement("canvas");
        oc.width = ow;
        oc.height = oh;
        const ox = oc.getContext("2d");
        if (!ox) return resolve(rawDataUrl);
        ox.imageSmoothingEnabled = true;
        ox.imageSmoothingQuality = "high";
        ox.drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh);
        // 3. Gris + contraste suave (realza texto térmico tenue).
        const id = ox.getImageData(0, 0, ow, oh);
        const d = id.data;
        const contrast = 1.18;
        for (let i = 0; i < d.length; i += 4) {
          let y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          y = (y - 128) * contrast + 128;
          y = y < 0 ? 0 : y > 255 ? 255 : y;
          d[i] = d[i + 1] = d[i + 2] = y;
        }
        ox.putImageData(id, 0, 0);
        resolve(oc.toDataURL("image/jpeg", 0.92));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

/**
 * Acercamiento del folio: el folio va impreso chiquito en una sola línea
 * cerca del top del ticket ("Ticket: 0041BC1A1872"), y a resolución de
 * ticket completo el modelo se come letras (la "B") y confunde 1 con I.
 * Recorta el 32% superior del ticket ya mejorado y lo amplía hasta ~1700 px
 * de lado largo, para que el modelo lea esa línea a ~3x de resolución
 * efectiva. Devuelve null si algo falla (el flujo sigue con la imagen
 * completa). Técnica estándar de OCR por líneas: detectar, recortar la
 * línea y reconocerla por separado (así trabajan PaddleOCR/Tesseract).
 */
function cropFolioZoom(enhancedDataUrl: string): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const W = img.width, H = img.height;
        // Top 32% del ticket, con un poco de margen abajo por si el folio
        // viene más abajo en otros formatos.
        const sh = Math.max(40, Math.round(H * 0.32));
        const scale = Math.min(3, 1700 / Math.max(W, sh, 1));
        const ow = Math.max(1, Math.round(W * scale)), oh = Math.max(1, Math.round(sh * scale));
        const oc = document.createElement("canvas");
        oc.width = ow;
        oc.height = oh;
        const ox = oc.getContext("2d");
        if (!ox) return resolve(null);
        ox.imageSmoothingEnabled = true;
        ox.imageSmoothingQuality = "high";
        ox.drawImage(img, 0, 0, W, sh, 0, 0, ow, oh);
        const id = ox.getImageData(0, 0, ow, oh);
        const d = id.data;
        const contrast = 1.18;
        for (let i = 0; i < d.length; i += 4) {
          let y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          y = (y - 128) * contrast + 128;
          y = y < 0 ? 0 : y > 255 ? 255 : y;
          d[i] = d[i + 1] = d[i + 2] = y;
        }
        ox.putImageData(id, 0, 0);
        resolve(oc.toDataURL("image/jpeg", 0.92));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = enhancedDataUrl;
  });
}

async function prepareTicketDataUrl(file: File): Promise<{ image: string; folioImage?: string }> {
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

  // Siempre mejoramos para OCR (recorte + escala + realce). Garantiza JPEG con
  // magic bytes válidos y sube la legibilidad de fotos reales de baja calidad.
  let image: string;
  try {
    image = await enhanceForOcr(rawDataUrl);
  } catch {
    image = rawDataUrl;
  }
  // Acercamiento del folio (opcional, no bloquea si falla).
  const folioImage = await cropFolioZoom(image).catch(() => null);
  return folioImage ? { image, folioImage } : { image };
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
      const { image, folioImage } = await prepareTicketDataUrl(file);
      const res = await fetch("/api/ocr/ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image, folioImage }),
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
