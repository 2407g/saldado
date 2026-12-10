/**
 * Extractor OCR forense de 2 pasadas con Claude Vision (`temperature: 0` + tool_use estricto).
 * Valida magic bytes reales (`JPEG`, `PNG`, `WEBP`) y coherencia aritmética (`subtotal + iva - descuento`).
 */
import { serverEnv } from "@/lib/env";
import { extractTicketFieldsWithGemini } from "./gemini";
import { FOLIO_PROMPT, FOLIO_SCHEMA, PASS1_PROMPT, PASS1_SCHEMA, PASS2_SCHEMA, buildPass2Prompt } from "./ticket-prompts";
import {
  normalizarFolio,
  parseFolioLineaTexto,
  parseTotalEnLetra,
  parseTotalLineaTexto,
  resolverDisputaOcr,
  votarFolio,
  votarTotal,
} from "./disputa";
import {
  callClaudeTool,
  clampPct,
  roundMoney,
  sanitizeAlphanumericRef,
  sanitizeCelular,
  sanitizeFechaIso,
  sanitizeText,
} from "./ticket-helpers";

export { sanitizeAlphanumericRef };

const MAX_BASE64_CHARS = 8_000_000;
const ALLOWED_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface TicketOcrConfianzaCampos {
  monto: number;
  referencia: number;
}

export interface TicketOcrDatos {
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
  confianza_campos: TicketOcrConfianzaCampos;
  calculado: number;
  desglosa_impuestos: boolean;
  alerta_matematica: boolean;
  alerta_referencia: boolean;
  segunda_pasada: boolean;
  /** Gemini corrió como respaldo (total/fecha adoptados de Gemini, folio siempre en revisión manual). */
  gemini_respaldo: boolean;
  /** Las pasadas difieren (o el total no cuadra con su transcripción literal):
   *  el dato queda marcado para revisión manual obligatoria en la UI. */
  total_en_disputa: boolean;
  referencia_en_disputa: boolean;
}

export interface TicketOcrFields {
  nombre: string | null;
  montoPesos: number | null;
  fecha: string | null;
  referencia: string | null;
  concepto: string | null;
  celular: string;
  rfc: string;
  confianza: number;
}

export type TicketOcrOutcome =
  | { ok: true; datos: TicketOcrDatos; campos: TicketOcrFields; modelo: string }
  | { ok: false; status: number; error: string; detail: string };

interface Pass1ToolInput {
  es_ticket_valido?: boolean;
  negocio?: string;
  rfc?: string;
  fecha?: string;
  numero_ticket?: string;
  folio_linea_texto?: string;
  concepto?: string;
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  total_linea_texto?: string;
  total_en_letra?: string;
  celular?: string;
  confianza_general?: number;
  confianza_monto?: number;
  confianza_referencia?: number;
}

interface Pass2ToolInput {
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  total_linea_texto?: string;
  total_en_letra?: string;
  numero_ticket?: string;
  folio_linea_texto?: string;
  confianza_monto?: number;
  confianza_referencia?: number;
}

interface FolioToolInput {
  numero_ticket?: string;
  folio_linea_texto?: string;
  caracteres?: unknown;
  confianza_referencia?: number;
}

/** Valida un dataURL de imagen y devuelve mediaType + base64, o null si no vale. */
function parseImageDataUrl(imageDataUrl: string): { mediaType: string; base64Data: string } | null {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(imageDataUrl.trim());
  if (!match) return null;
  const rawMedia = match[1].toLowerCase();
  const mediaType = rawMedia === "image/jpg" ? "image/jpeg" : rawMedia;
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) return null;
  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data) return null;
  if (base64Data.length > MAX_BASE64_CHARS) return null;
  if (!hasValidImageMagicBytes(base64Data, mediaType)) return null;
  return { mediaType, base64Data };
}

function hasValidImageMagicBytes(base64Data: string, mediaType: string): boolean {
  const head = Buffer.from(base64Data.slice(0, 24), "base64");
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebp =
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP";
  return (
    (mediaType === "image/jpeg" && isJpeg) ||
    (mediaType === "image/png" && isPng) ||
    (mediaType === "image/webp" && isWebp)
  );
}

/** Extrae datos estructurados en 2 pasadas con validación aritmética, sin persistir en BD.
 * `folioImageDataUrl` es opcional: acercamiento del top del ticket (frontend)
 * para leer el folio a mayor resolución cuando las pasadas normales dudan. */
export async function extractTicketFieldsFromDataUrl(
  imageDataUrl: string,
  folioImageDataUrl?: string,
): Promise<TicketOcrOutcome> {
  if (typeof imageDataUrl !== "string" || !imageDataUrl.trim()) {
    return {
      ok: false,
      status: 400,
      error: "imagen_requerida",
      detail: "Sube una foto o captura de ticket antes de analizar.",
    };
  }

  const parsed = parseImageDataUrl(imageDataUrl);
  if (!parsed) {
    return {
      ok: false,
      status: 422,
      error: "formato_no_soportado",
      detail: "Formato no soportado. Usa una imagen JPG, PNG o WebP válida.",
    };
  }
  const { mediaType, base64Data } = parsed;
  // El acercamiento del folio es opcional y nunca tumba la lectura: si viene
  // mal formado, se ignora y el flujo sigue con la imagen completa.
  const folioParsed =
    typeof folioImageDataUrl === "string" && folioImageDataUrl.trim()
      ? parseImageDataUrl(folioImageDataUrl)
      : null;

  const apiKey = serverEnv.anthropicKey;
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: "ocr_no_configurado",
      detail: "Falta ANTHROPIC_API_KEY en el servidor. Completa los datos manualmente.",
    };
  }

  // Sonnet lee los centavos mucho mejor que Haiku (causa del fallo "por 4
  // centavos"). Se intenta el modelo más capaz y se degrada si no está
  // disponible en la cuenta (404/400). El modelo que funcione se reutiliza en
  // las pasadas de verificación para que el voto de mayoría sea homogéneo.
  // Cadena propia del OCR (NO usa ANTHROPIC_MODEL global: apuntaba a un Sonnet
  // ya retirado). Sonnet 5.5 primero por precisión; Haiku como respaldo.
  const modelCandidates = [
    "claude-sonnet-5-5",
    "claude-haiku-4-5-20251001",
    "claude-3-5-haiku-latest",
  ].filter((m, i, arr): m is string => Boolean(m) && arr.indexOf(m) === i);

  let pass1: Awaited<ReturnType<typeof callClaudeTool<Pass1ToolInput>>> | null = null;
  for (const model of modelCandidates) {
    pass1 = await callClaudeTool<Pass1ToolInput>({
      apiKey,
      model,
      mediaType,
      base64Data,
      prompt: PASS1_PROMPT,
      toolName: "extraer_ticket_estructurado",
      toolDescription: "Devuelve los campos exactos extraídos del ticket/factura sin inventar ni redondear.",
      inputSchema: PASS1_SCHEMA,
      maxTokens: 600,
    });
    if (pass1.ok) {
      if (model !== modelCandidates[0]) console.warn(`[ocr] modelo en uso: ${model} (primario no disponible)`);
      break;
    }
    console.error(`[ocr] modelo rechazado "${model}": status=${pass1.status} detail=${pass1.detail}`);
    // Seguir al siguiente modelo si: no existe/mal identificado (404/400) o no
    // devolvió estructura (502). Este último caso cubre a Sonnet 5.x bajo
    // tool_choice "auto" cuando responde texto en vez de llamar la tool (fotos
    // difíciles): se cae a Haiku, que SÍ fuerza la tool y nunca deja la lectura
    // "en 0". Ante auth/red/límite (401/403/429/504) se detiene.
    if (pass1.status !== 404 && pass1.status !== 400 && pass1.status !== 502) break;
  }

  if (!pass1 || !pass1.ok) {
    const status = pass1 && !pass1.ok ? pass1.status : 502;
    return {
      ok: false,
      status: status === 401 || status === 403 ? 503 : 502,
      error: "ocr_error",
      detail: "No pudimos leer el ticket en este momento. Captura los datos manualmente.",
    };
  }

  const modelUsed = pass1.model;
  const p1 = pass1.input;

  if (p1.es_ticket_valido === false) {
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  const negocio = sanitizeText(p1.negocio, 110);
  const rfc = sanitizeText(p1.rfc, 20).toUpperCase();
  let fecha = sanitizeFechaIso(p1.fecha);
  let numeroTicket = sanitizeAlphanumericRef(p1.numero_ticket);
  let desglosaImpuestos = Boolean(p1.desglosa_impuestos);
  let subtotal = roundMoney(p1.subtotal);
  let iva = roundMoney(p1.iva);
  let descuento = roundMoney(p1.descuento);
  let total = roundMoney(p1.total);
  const celular = sanitizeCelular(p1.celular);
  const conceptoRaw = sanitizeText(p1.concepto, 110);
  const confianzaGeneral = clampPct(p1.confianza_general, 0);
  let confianzaMonto = clampPct(p1.confianza_monto, confianzaGeneral);
  let confianzaReferencia = clampPct(p1.confianza_referencia, numeroTicket ? confianzaGeneral : 0);

  // Rechazar SOLO si no se extrajo absolutamente nada útil (ni total, ni
  // negocio, ni folio). La baja confianza NO rechaza: se extrae y se marca para
  // revisión manual (una foto térmica/comprimida sí es legible, aunque dudosa).
  if (total <= 0 && !negocio && !numeroTicket) {
    console.error(
      `[ocr-diag] ilegible p1: ev=${p1.es_ticket_valido} neg="${negocio}" tot=${total} tlt="${p1.total_linea_texto ?? ""}" folio="${numeroTicket}" cg=${confianzaGeneral}`,
    );
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  if (!desglosaImpuestos && subtotal === 0 && total > 0) {
    subtotal = total;
  }

  // Segunda pasada SIEMPRE (antes solo corría si el desglose no cuadraba o
  // la confianza era baja — y en el caso CLIKSTORE no corría con fuerza:
  // el desglose mal leído sumaba exactamente el total malo). La pasada 2 es
  // CIEGA (no recibe los valores de la 1) y la comparación la hace el
  // código en `resolverDisputaOcr`, nunca el modelo confirmándose a sí mismo.
  let segundaPasada = false;
  let totalEnDisputa = false;
  let referenciaEnDisputa = false;
  let totalEnLetraPass2: string | undefined;
  const pass2 = await callClaudeTool<Pass2ToolInput>({
    apiKey,
    model: modelUsed,
    mediaType,
    base64Data,
    prompt: buildPass2Prompt(),
    toolName: "verificar_total_y_folio",
    toolDescription: "Re-lee TOTAL impreso, subtotal/IVA/descuento y número de ticket carácter por carácter.",
    inputSchema: PASS2_SCHEMA,
    maxTokens: 350,
  });

  // Lecturas crudas e independientes del total y folio (para el voto de mayoría).
  const lecturasTotal: Array<{ total: number; confianza: number }> = [{ total, confianza: confianzaMonto }];
  const lecturasFolio: Array<{ folio: string; confianza: number }> = [{ folio: normalizarFolio(numeroTicket), confianza: confianzaReferencia }];

  if (pass2.ok) {
    segundaPasada = true;
    const p2 = pass2.input;
    totalEnLetraPass2 = typeof p2.total_en_letra === "string" ? p2.total_en_letra : undefined;
    const p2Total = roundMoney(p2.total);
    const p2Folio = normalizarFolio(sanitizeAlphanumericRef(p2.numero_ticket));
    const p2ConfMonto = clampPct(p2.confianza_monto, confianzaMonto);
    const p2ConfRef = clampPct(p2.confianza_referencia, confianzaReferencia);
    lecturasTotal.push({ total: p2Total, confianza: p2ConfMonto });
    lecturasFolio.push({ folio: p2Folio, confianza: p2ConfRef });

    const resuelta = resolverDisputaOcr(
      {
        total,
        totalLineaTexto: typeof p1.total_linea_texto === "string" ? p1.total_linea_texto : "",
        totalEnLetra: typeof p1.total_en_letra === "string" ? p1.total_en_letra : undefined,
        numeroTicket,
        folioLineaTexto: typeof p1.folio_linea_texto === "string" ? p1.folio_linea_texto : undefined,
        confianzaMonto,
        confianzaReferencia,
      },
      {
        total: p2Total,
        totalLineaTexto: typeof p2.total_linea_texto === "string" ? p2.total_linea_texto : "",
        totalEnLetra: totalEnLetraPass2,
        numeroTicket: p2Folio,
        folioLineaTexto: typeof p2.folio_linea_texto === "string" ? p2.folio_linea_texto : undefined,
        confianzaMonto: p2ConfMonto,
        confianzaReferencia: p2ConfRef,
      },
    );
    total = resuelta.total;
    numeroTicket = resuelta.numeroTicket;
    confianzaMonto = resuelta.confianzaMonto;
    confianzaReferencia = resuelta.confianzaReferencia;
    totalEnDisputa = resuelta.totalEnDisputa;
    referenciaEnDisputa = resuelta.referenciaEnDisputa;

    // Tercera pasada SOLO si las dos primeras no coinciden (el fallo "por N
    // centavos"): una lectura ciega extra rompe el empate por VOTO DE MAYORÍA.
    // Si 2 de 3 coinciden, ese valor gana con su confianza real y se levanta
    // la disputa; si las 3 difieren, se conserva la disputa (revisión manual).
    if (totalEnDisputa || referenciaEnDisputa) {
      const pass3 = await callClaudeTool<Pass2ToolInput>({
        apiKey,
        model: modelUsed,
        mediaType,
        base64Data,
        prompt: buildPass2Prompt(),
        toolName: "verificar_total_y_folio",
        toolDescription: "Tercera lectura independiente: TOTAL impreso y folio carácter por carácter.",
        inputSchema: PASS2_SCHEMA,
        maxTokens: 350,
      });
      if (pass3.ok) {
        const p3 = pass3.input;
        lecturasTotal.push({ total: roundMoney(p3.total), confianza: clampPct(p3.confianza_monto, 0) });
        lecturasFolio.push({ folio: normalizarFolio(sanitizeAlphanumericRef(p3.numero_ticket)), confianza: clampPct(p3.confianza_referencia, 0) });

        if (totalEnDisputa) {
          const voto = votarTotal(lecturasTotal);
          if (voto.acuerdo) {
            total = voto.total;
            confianzaMonto = voto.confianza;
            totalEnDisputa = false;
          }
        }
        if (referenciaEnDisputa) {
          const voto = votarFolio(lecturasFolio);
          if (voto.acuerdo) {
            numeroTicket = voto.folio;
            confianzaReferencia = voto.confianza;
            referenciaEnDisputa = false;
          }
        }
      }
    }

    // El desglose de la segunda pasada solo se adopta si no hay disputa
    // de total: si el total está en disputa, el desglose no es fiable y
    // se conserva el de la primera pasada como referencia informativa.
    if (!totalEnDisputa) {
      const sub2 = roundMoney(p2.subtotal);
      const iva2 = roundMoney(p2.iva);
      const desc2 = roundMoney(p2.descuento);
      if (sub2 > 0 || iva2 > 0 || desc2 > 0) {
        subtotal = sub2;
        iva = iva2;
        descuento = desc2;
        desglosaImpuestos = Boolean(p2.desglosa_impuestos);
      }
    }
  }

  // Pasada de FOLIO AMPLIADO: solo si el folio quedó en disputa, con baja
  // confianza o vacío, y el frontend mandó el acercamiento del top del
  // ticket. El modelo ve SOLO esa zona a ~3x de resolución efectiva y
  // deletrea el folio carácter por carácter. NO entra como un voto más:
  // las dos pasadas de ticket completo leen el folio mal de la MISMA forma
  // (determinista: 004I01CA1872 dos veces), así que un voto 2-a-1 nunca
  // podría corregirlas. El acercamiento es una observación estrictamente
  // mejor (misma línea, 3x de resolución), así que si es internamente
  // consistente (su folio, su línea literal y su deletreo coinciden, sin
  // "?") se ADOPTA como valor prellenado — pero con disputa y confianza
  // ≤50, porque contradice a las pasadas de ticket completo y el usuario
  // debe revisarlo. Si confirma el folio actual, solo sube su confianza.
  // Si es inconsistente o ilegible, se ignora por completo.
  if (folioParsed && (referenciaEnDisputa || confianzaReferencia < 95 || !numeroTicket)) {
    const fz = await callClaudeTool<FolioToolInput>({
      apiKey,
      model: modelUsed,
      mediaType: folioParsed.mediaType,
      base64Data: folioParsed.base64Data,
      prompt: FOLIO_PROMPT,
      toolName: "verificar_folio_ampliado",
      toolDescription: "Lee SOLO el folio del ticket desde un acercamiento de su parte superior, carácter por carácter.",
      inputSchema: FOLIO_SCHEMA,
      maxTokens: 300,
    });
    if (fz.ok) {
      const zFolio = normalizarFolio(sanitizeAlphanumericRef(fz.input.numero_ticket));
      const zConf = clampPct(fz.input.confianza_referencia, 0);
      const zLinea = typeof fz.input.folio_linea_texto === "string" ? fz.input.folio_linea_texto : "";
      const zToken = normalizarFolio(parseFolioLineaTexto(zLinea) ?? "");
      const zChars = Array.isArray(fz.input.caracteres) ? fz.input.caracteres : [];
      const zDeletreoOk =
        zChars.length === 0 ||
        (zChars.length === zFolio.length && zChars.every((c, i) => typeof c === "string" && c.toUpperCase() === zFolio[i]));
      const zConsistente =
        Boolean(zFolio) &&
        !zChars.some((c) => c === "?") &&
        zDeletreoOk &&
        (!zToken || zToken === zFolio);
      if (zConsistente) {
        if (zFolio !== numeroTicket) {
          numeroTicket = zFolio;
          confianzaReferencia = Math.min(50, zConf);
          referenciaEnDisputa = true;
        } else {
          confianzaReferencia = Math.max(confianzaReferencia, zConf);
        }
      }
    }
  }

  // Recuperación del TOTAL: si es claramente un ticket (hay negocio o folio)
  // pero ninguna pasada logró leer el total (foto marginal + no-determinismo
  // del modelo), una lectura extra enfocada evita que el formulario quede con
  // monto en 0. El total recuperado va con confianza ≤50 (revisión manual).
  // Primero se usan los respaldos que ya tenemos en mano, sin otra llamada:
  // la transcripción literal de la línea TOTAL y el importe en palabras de
  // ambas pasadas. (Si la pasada 2 falló, el resolver nunca corrió y estos
  // son el único camino para no dejar el monto en 0.)
  if (total <= 0 && (negocio || numeroTicket)) {
    const respaldoLocal =
      parseTotalLineaTexto(typeof p1.total_linea_texto === "string" ? p1.total_linea_texto : "") ??
      parseTotalEnLetra(typeof p1.total_en_letra === "string" ? p1.total_en_letra : undefined) ??
      parseTotalEnLetra(totalEnLetraPass2);
    if (respaldoLocal !== null && respaldoLocal > 0) {
      total = respaldoLocal;
      confianzaMonto = Math.min(50, confianzaMonto || 40);
      totalEnDisputa = true;
    } else {
      const passT = await callClaudeTool<Pass2ToolInput>({
        apiKey,
        model: modelUsed,
        mediaType,
        base64Data,
        prompt: buildPass2Prompt(),
        toolName: "verificar_total_y_folio",
        toolDescription: "Lectura enfocada SOLO en el TOTAL impreso del ticket.",
        inputSchema: PASS2_SCHEMA,
        maxTokens: 350,
      });
      if (passT.ok) {
        const tt =
          roundMoney(passT.input.total) ||
          (parseTotalLineaTexto(typeof passT.input.total_linea_texto === "string" ? passT.input.total_linea_texto : "") ??
            parseTotalEnLetra(typeof passT.input.total_en_letra === "string" ? passT.input.total_en_letra : undefined) ??
            0);
        if (tt > 0) {
          total = tt;
          confianzaMonto = Math.min(50, clampPct(passT.input.confianza_monto, 40));
          totalEnDisputa = true;
        }
      }
    }
  }

  // Segunda pasada con GEMINI (respaldo, no reemplazo de Claude):
  // solo cuando Claude dejó el total en 0 o con confianza de monto <50.
  // Gemini leyó bien el CLIKSTORE (total $4,398.65, fecha 2025-04-02) donde
  // Claude dejó total vacío y fecha invertida. Se adoptan SOLO total y fecha,
  // con confianza <=50 y en disputa para
  // revisión manual. El FOLIO de Gemini NUNCA se adopta: falla igual que
  // Claude en este ticket (004I01CA1872 vs 0041BC1A1872), así que cuando
  // Gemini corre, el folio queda SIEMPRE en revisión manual.
  // Sin GEMINI_API_KEY (ni GOOGLE_API_KEY) en Vercel, este bloque se salta
  // y el flujo sigue igual solo con Claude. El total nunca se recalcula
  // desde subtotal+IVA-descuento.
  let geminiRespaldo = false;
  // Umbral <=50 (no <50): en el CLIKSTORE la confianza del monto es
  // EXACTAMENTE 50 y Gemini nunca corría, así que la fecha invertida de
  // Claude (2025-02-04) quedaba sin corregir. Gemini leyó bien la fecha
  // (2025-04-02) en la prueba directa del 2026-12-09, así que es el
  // desempate para fechas ambiguas (04/02: día y mes <=12).
  if ((total <= 0 || confianzaMonto <= 50) && (negocio || numeroTicket)) {
    const geminiKey = serverEnv.geminiKey;
    if (geminiKey) {
      const g = await extractTicketFieldsWithGemini({ apiKey: geminiKey, mediaType, base64Data });
      if (g.ok) {
        const gi = g.input;
        let adoptado = false;
        if (gi.total > 0 && (total <= 0 || confianzaMonto <= 50)) {
          total = gi.total;
          confianzaMonto = Math.min(50, gi.confianzaMonto || 40);
          totalEnDisputa = true;
          adoptado = true;
        }
        if (gi.fecha && (fecha === "" || confianzaMonto <= 50)) {
          fecha = gi.fecha;
          totalEnDisputa = true;
          adoptado = true;
        }
        if (adoptado) {
          geminiRespaldo = true;
          // Folio siempre en revisión manual cuando Gemini intervino.
          referenciaEnDisputa = true;
          confianzaReferencia = Math.min(confianzaReferencia, 50);
        }
      } else {
        console.error("[ocr] Gemini no aportó:", JSON.stringify(g));
      }
    }
  }

  const calculado = Number((subtotal + iva - descuento).toFixed(2));
  const alertaMatematica = desglosaImpuestos ? Math.abs(calculado - total) > 0.01 : false;
  const alertaReferencia = confianzaReferencia < 95 || !numeroTicket || referenciaEnDisputa;
  // Si el desglose no cuadra con el TOTAL impreso, el monto no es fiable:
  // confianza del monto capada a ≤50 (el TOTAL impreso se conserva, nunca
  // se recalcula desde el desglose).
  if (alertaMatematica) confianzaMonto = Math.min(confianzaMonto, 50);
  if (totalEnDisputa) confianzaMonto = Math.min(confianzaMonto, 50);
  if (referenciaEnDisputa) confianzaReferencia = Math.min(confianzaReferencia, 50);
  // La confianza general refleja la legibilidad del ticket (negocio + monto).
  // Un folio dudoso YA se marca por su cuenta (`alerta_referencia` + su propia
  // confianza), así que NO debe hundir la confianza general a 0: se le pone un
  // piso de 60 a su aporte para no disparar "revisión manual" en todo el ticket
  // cuando negocio y total salieron bien y solo el folio quedó incierto.
  const confianzaGeneralFinal = Math.min(confianzaGeneral, confianzaMonto, Math.max(confianzaReferencia, 60));
  const conceptoFinal = conceptoRaw || (numeroTicket ? `Ticket ${numeroTicket}` : "");

  return {
    ok: true,
    modelo: modelUsed,
    datos: {
      negocio,
      rfc,
      fecha,
      numero_ticket: numeroTicket,
      concepto: conceptoFinal,
      subtotal,
      iva,
      descuento,
      total,
      celular,
      confianza_general: confianzaGeneralFinal,
      confianza_campos: { monto: confianzaMonto, referencia: confianzaReferencia },
      calculado,
      desglosa_impuestos: desglosaImpuestos,
      alerta_matematica: alertaMatematica,
      alerta_referencia: alertaReferencia,
      segunda_pasada: segundaPasada,
      gemini_respaldo: geminiRespaldo,
      total_en_disputa: totalEnDisputa,
      referencia_en_disputa: referenciaEnDisputa,
    },
    campos: {
      nombre: negocio || null,
      montoPesos: total >= 0.01 ? total : null,
      fecha: fecha || null,
      referencia: numeroTicket || null,
      concepto: conceptoFinal || null,
      celular,
      rfc,
      confianza: Math.round((confianzaGeneralFinal / 100) * 100) / 100,
    },
  };
}
