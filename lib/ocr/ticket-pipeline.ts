/**
 * Etapas intermedias del pipeline forense de OCR, extraídas verbatim de
 * `ticket.ts` para mantenerlo bajo el límite de 400 líneas del gate de salud
 * de código. Cada función preserva EXACTAMENTE la misma lógica/umbrales que
 * tenía inline (son correcciones muy afinadas, documentadas en sus propios
 * comentarios) — solo se parametrizaron las variables que antes se leían del
 * closure. El orden de llamada en `ticket.ts` es el mismo que el orden
 * original: pase2Y3 → folio ampliado → recuperación de total → Gemini.
 */
import { serverEnv } from "@/lib/env";
import { extractTicketFieldsWithGemini } from "./gemini";
import { FOLIO_PROMPT, FOLIO_SCHEMA, PASS2_SCHEMA, buildPass2Prompt } from "./ticket-prompts";
import { normalizarFolio, parseFolioLineaTexto, parseTotalEnLetra, parseTotalLineaTexto, resolverDisputaOcr, votarFolio, votarTotal } from "./disputa";
import { callClaudeTool, clampPct, roundMoney, sanitizeAlphanumericRef } from "./ticket-helpers";
import type { Pass1ToolInput, Pass2ToolInput, FolioToolInput } from "./ticket";

export async function ejecutarPase2Y3(input: {
  apiKey: string;
  modelUsed: string;
  mediaType: string;
  base64Data: string;
  p1: Pass1ToolInput;
  total: number;
  numeroTicket: string;
  confianzaMonto: number;
  confianzaReferencia: number;
  subtotal: number;
  iva: number;
  descuento: number;
  desglosaImpuestos: boolean;
}): Promise<{
  segundaPasada: boolean;
  total: number;
  numeroTicket: string;
  confianzaMonto: number;
  confianzaReferencia: number;
  totalEnDisputa: boolean;
  referenciaEnDisputa: boolean;
  totalEnLetraPass2: string | undefined;
  subtotal: number;
  iva: number;
  descuento: number;
  desglosaImpuestos: boolean;
}> {
  const { apiKey, modelUsed, mediaType, base64Data, p1 } = input;
  let { total, numeroTicket, confianzaMonto, confianzaReferencia, subtotal, iva, descuento, desglosaImpuestos } = input;
  let segundaPasada = false;
  let totalEnDisputa = false;
  let referenciaEnDisputa = false;
  let totalEnLetraPass2: string | undefined;

  // Segunda pasada SIEMPRE (antes solo corría si el desglose no cuadraba o
  // la confianza era baja — y en el caso CLIKSTORE no corría con fuerza:
  // el desglose mal leído sumaba exactamente el total malo). La pasada 2 es
  // CIEGA (no recibe los valores de la 1) y la comparación la hace el
  // código en `resolverDisputaOcr`, nunca el modelo confirmándose a sí mismo.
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

  return { segundaPasada, total, numeroTicket, confianzaMonto, confianzaReferencia, totalEnDisputa, referenciaEnDisputa, totalEnLetraPass2, subtotal, iva, descuento, desglosaImpuestos };
}

export async function aplicarFolioAmpliado(input: {
  folioParsed: { mediaType: string; base64Data: string } | null;
  apiKey: string;
  modelUsed: string;
  numeroTicket: string;
  confianzaReferencia: number;
  referenciaEnDisputa: boolean;
}): Promise<{ numeroTicket: string; confianzaReferencia: number; referenciaEnDisputa: boolean }> {
  const { folioParsed, apiKey, modelUsed } = input;
  let { numeroTicket, confianzaReferencia, referenciaEnDisputa } = input;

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

  return { numeroTicket, confianzaReferencia, referenciaEnDisputa };
}

export async function recuperarTotalSiFalta(input: {
  total: number;
  negocio: string;
  numeroTicket: string;
  p1: Pass1ToolInput;
  totalEnLetraPass2: string | undefined;
  confianzaMonto: number;
  totalEnDisputa: boolean;
  apiKey: string;
  modelUsed: string;
  mediaType: string;
  base64Data: string;
}): Promise<{ total: number; confianzaMonto: number; totalEnDisputa: boolean }> {
  const { negocio, numeroTicket, p1, totalEnLetraPass2, apiKey, modelUsed, mediaType, base64Data } = input;
  let { total, confianzaMonto, totalEnDisputa } = input;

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

  return { total, confianzaMonto, totalEnDisputa };
}

export async function aplicarRespaldoGemini(input: {
  total: number;
  confianzaMonto: number;
  fecha: string;
  negocio: string;
  numeroTicket: string;
  totalEnDisputa: boolean;
  referenciaEnDisputa: boolean;
  confianzaReferencia: number;
  mediaType: string;
  base64Data: string;
}): Promise<{
  total: number;
  confianzaMonto: number;
  fecha: string;
  totalEnDisputa: boolean;
  referenciaEnDisputa: boolean;
  confianzaReferencia: number;
  geminiRespaldo: boolean;
}> {
  const { negocio, numeroTicket, mediaType, base64Data } = input;
  let { total, confianzaMonto, fecha, totalEnDisputa, referenciaEnDisputa, confianzaReferencia } = input;
  let geminiRespaldo = false;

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

  return { total, confianzaMonto, fecha, totalEnDisputa, referenciaEnDisputa, confianzaReferencia, geminiRespaldo };
}
