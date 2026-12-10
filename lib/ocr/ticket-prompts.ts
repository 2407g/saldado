/**
 * Prompts forenses y esquemas JSON de tool_use para extracción OCR de 2 pasadas.
 */

export const PASS1_PROMPT = `Eres un auditor OCR forense de tickets, notas de remisión, comandas y facturas (CFDI / IVA).
Extrae los datos visibles llamando OBLIGATORIAMENTE a \`extraer_ticket_estructurado\`.

REGLAS ESTRICTAS DE TRANSCRIPCIÓN (0 ALUCINACIONES):
1. \`negocio\`: Razón social o nombre comercial EXACTO carácter por carácter como aparece impreso en el encabezado (respeta exactamente abreviaturas y puntuación impresa, p. ej. si dice "S.A DE C.V." sin punto tras "S.A", NO le agregues punto ni cambies letras). Si la imagen muestra claramente un receptor/cliente distinto en nota de crédito y no hay emisor, usa el nombre principal visible. Si no es legible, pon "".
2. \`rfc\`: RFC o NIF/CIF del emisor impreso exactamente en mayúsculas, o "" si no aparece.
3. \`fecha\`: Fecha normalizada estrictamente a "YYYY-MM-DD".
   ¡ATENCIÓN CRÍTICA!: En tickets y facturas en español (México/España/Latam) las fechas numéricas vienen en formato DÍA/MES/AÑO (\`DD/MM/YYYY\` o \`DD-MM-YY\`). Por ejemplo, "02/04/2025" significa 2 de abril de 2025 -> "2025-04-02" (NUNCA "2025-02-04"). Si no hay fecha legible, pon "".
4. \`numero_ticket\`: El código que identifica el ticket/transacción. Cómo encontrarlo (en este orden):
   a) SI hay una etiqueta como "Folio", "Ticket", "No. de ticket", "Orden", "Transacción", "Nota", "Venta", "No.", "Núm.", "#", "Serie", "Operación", "Op.", "Referencia", "Ref.", "Factura", "Comprobante", "Autorización": toma el número/código que está JUSTO AL LADO de esa etiqueta.
   b) SI NO dice nada: toma el código alfanumérico que esté ARRIBA del ticket, en el PRIMER TERCIO, cerca del CÓDIGO DE BARRAS o debajo de él. (Si no hay arriba, revisa también abajo/pie.)
   c) NUNCA tomes como folio: el RFC, el teléfono, la fecha, el monto/importe, ni el NÚMERO DE CAJERO (el cajero es una persona, NO es folio).
   d) Si hay DOS números arriba, toma el MÁS LARGO, y prefiere el que MEZCLA letras y números (p. ej. "0041BC1A1872") sobre uno de solo dígitos cortos.
   e) Si de plano NO hay ningún código arriba ni abajo, deja \`numero_ticket\` vacío y NO inventes.
   Léelo CARÁCTER POR CARÁCTER sin inventar ni confundir \`0\` (cero) con \`O\`, \`1\` con \`I\`/\`l\`, \`8\` con \`B\`, \`8\` con \`E\`, \`5\` con \`S\`, \`2\` con \`Z\`, \`4\` con \`A\`, \`6\` con \`G\`. Una \`E\` NUNCA es un \`8\`. NO OMITAS NINGÚN carácter: las letras intercaladas entre dígitos se pierden con facilidad — p. ej. en "0041BC1A1872" NO te saltes la "B" ni la "C" (son 12 caracteres: 0-0-4-1-B-C-1-A-1-8-7-2). Cuenta mentalmente los caracteres y transcríbelos todos en orden. Incluye solo el código del folio (p. ej. "0041BC1A1872", "4031BEDE", "0001000012"). Si no aparece, pon "".
   - \`folio_linea_texto\`: ANTES de poner \`numero_ticket\`, transcribe literalmente la línea completa donde aparece el folio, tal como está impresa (p. ej. "Ticket: 0041BC1A1872"). Es la segunda evidencia del folio: si tu \`numero_ticket\` y esta línea no cuadran, el folio queda en disputa.
5. \`concepto\`: Descripción resumida breve en español de los artículos o servicios principales del documento (máx. 95 caracteres).
6. Importes numéricos EXACTOS al centavo (SIN redondear ni inventar decimales):
   - \`desglosa_impuestos\`: \`true\` si el documento imprime explícitamente líneas de Subtotal/Base e IVA/Impuestos o Descuento; \`false\` si solo lista importes sin subtotal/IVA separado.
   - \`subtotal\`: Base imponible o subtotal exacto antes de IVA (si \`desglosa_impuestos\` es \`false\`, usa el mismo valor de \`total\`).
   - \`iva\`: Monto numérico exacto de IVA/impuesto (0 si no desglosa IVA).
   - \`descuento\`: Monto positivo de descuento total (0 si no hay descuento).
   - \`total\`: El \`TOTAL\` FINAL a pagar impreso en el ticket/factura. NO uses "EFECTIVO", "RECIBIDO", "CAMBIO", "PROPINA", "SUBTOTAL" ni puntos de lealtad.
   - \`total_linea_texto\`: ANTES de poner \`total\`, transcribe literalmente, dígito por dígito, el texto de la línea del TOTAL tal como está impreso (p. ej. "$4,398.65"). El campo \`total\` debe ser IDÉNTICO a esa transcripción: nunca lo calcules como subtotal + IVA, nunca lo "corrijas" para que cuadre con el desglose.
   - \`total_en_letra\`: Muchos tickets imprimen el importe EN PALABRAS (línea "Letra:", "Son:", "Importe con letra" o similar), con texto grande y legible, p. ej. "Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100 M.N". Transcríbela aquí tal cual. Es tu RED DE SEGURIDAD para el monto: si los dígitos del TOTAL están borrosos pero esta línea en palabras SÍ se lee, CONVIERTE las palabras a número y pon ese valor en \`total\` (ej. "Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100" → 4398.65). NUNCA dejes \`total\` en 0 si puedes leer el importe en dígitos O en palabras. Si de plano ni dígitos ni palabras son legibles, pon \`total: 0\` y \`confianza_monto\` ≤ 30.
7. \`celular\`: Devuelve "" vacío salvo que aparezca explícitamente un número **celular** (etiquetado como \`Cel\`, \`Celular\`, \`Móvil\`, \`WhatsApp\`) completo de 10 dígitos sin enmascarar. Si solo aparece un \`Tel:\` / \`Ph:\` comercial de sucursal o viene enmascarado (\`****\`), pon "".
8. \`confianza_general\`, \`confianza_monto\`, \`confianza_referencia\`: Enteros de 0 a 100 según nitidez real. SÉ ESTRICTO: si un logotipo, marca de agua, doblez, sombra o desenfoque toca o cruza algún dígito/letra de \`numero_ticket\`, pon \`confianza_referencia\` ESTRICTAMENTE MENOR A 95 (ej. 70-89).
9. Pon \`es_ticket_valido: false\` ÚNICAMENTE si la imagen está completamente en blanco/negra o claramente NO es un recibo (p. ej. una selfie, un paisaje o un documento ajeno). Si SÍ es un ticket/factura/recibo aunque sea de BAJA calidad —borroso, térmico tenue, con reflejos, comprimido o fotografiado en ángulo— márcalo \`es_ticket_valido: true\`, EXTRAE todo lo que alcances a leer (sobre todo negocio y la línea TOTAL) y refleja la incertidumbre BAJANDO las confianzas; NO lo rechaces por baja calidad.`;

/**
 * Segunda lectura CIEGA de verificación: NO recibe los valores de la primera
 * pasada. La versión anterior le pasaba subtotal/IVA/total/folio y el modelo
 * simplemente los confirmaba (anclaje): en el ticket CLIKSTORE ambas pasadas
 * leyeron $4,418.05 y 0040CCA1872 y se "verificaron" entre sí. Una segunda
 * pasada solo sirve si es independiente; la comparación la hace el código
 * (`lib/ocr/disputa.ts`), no el modelo.
 */
export function buildPass2Prompt(): string {
  return `SEGUNDA LECTURA INDEPENDIENTE DE VERIFICACIÓN (no sabes qué leyó la primera pasada).
Tu ÚNICA misión es verificar la imagen con lupa y llamar a \`verificar_total_y_folio\`:
1. Transcribe PRIMERO, dígito por dígito, la línea del **TOTAL FINAL A PAGAR** en \`total_linea_texto\` (diferenciándolo de EFECTIVO, TARJETA, CAMBIO o PUNTOS) y pon en \`total\` exactamente ese mismo número. El TOTAL impreso manda: NUNCA calcules total = subtotal + IVA; si la suma del desglose no cuadra con el TOTAL impreso, reporta el TOTAL impreso tal cual y baja tu confianza. Re-lee también la línea de \`SUBTOTAL\` / \`BASE\`, la línea de \`IVA\` / \`IMPUESTO\` (sumando si hay más de un impuesto explícito) y la línea de \`DESCUENTO\` (si existe), solo como desglose informativo. NO promedies ni ajustes dígitos para que "cuadre": reporta exactamente lo que está impreso.
2. Re-lee carácter por carácter el **NÚMERO DE TICKET / FOLIO / ORDEN**, prestando atención extrema a caracteres semi-tapados por logos/marcas de agua y a \`0\` vs \`O\`, \`1\` vs \`I\`, \`8\` vs \`B\`, \`8\` vs \`E\`, \`6\` vs \`G\`, \`2\` vs \`Z\`, \`4\` vs \`A\` (una \`E\` nunca es \`8\`). NO OMITAS letras intercaladas entre dígitos (es el error más común: p. ej. en "0041BC1A1872" no te saltes la "B" ni la "C"). Cuenta los caracteres y transcríbelos TODOS. Ignora prefijos de etiqueta como "Ticket:", "Folio:", "Orden #", "No." para \`numero_ticket\`, pero transcribe la línea COMPLETA tal cual en \`folio_linea_texto\` (p. ej. "Ticket: 0041BC1A1872").
3. Asigna \`confianza_monto\` (0-100) y \`confianza_referencia\` (0-100) según tu certeza visual real carácter por carácter (si algún carácter está tocado por un logo o doblez, baja \`confianza_referencia\` por debajo de 95). Si no estás seguro del TOTAL o del folio, pon la confianza en 50 o menos: es mejor pedir revisión manual que inventar un dato.
4. Transcribe también el importe en palabras en \`total_en_letra\` si el ticket lo imprime (línea "Son:", "Letra:" o similar), tal cual: es la red de seguridad del monto si los dígitos del TOTAL están borrosos.`;
}

/**
 * Lectura SOLO del folio sobre un acercamiento del top del ticket. La
 * imagen que recibe NO es el ticket completo: es el 32% superior ampliado,
 * así que la línea del folio se ve a ~3x de resolución efectiva. Su única
 * misión es el folio, deletreado carácter por carácter con su posición.
 * Si un carácter no se distingue, pone "?" en esa posición y baja la
 * confianza: NUNCA inventa un carácter.
 */
export const FOLIO_PROMPT = `Esta imagen es un ACERCAMIENTO de la parte superior de un ticket (la zona del encabezado y la línea del folio/ticket, ampliada). Tu ÚNICA misión es leer el folio y llamar a \`verificar_folio_ampliado\`:
1. Transcribe literalmente en \`folio_linea_texto\` la línea completa donde aparece el código del ticket, tal como está impresa (p. ej. "Ticket: 0041BC1A1872"). El código rara vez se llama "Folio": puede venir como "Ticket", "Nota", "Venta", "No.", "Serie", "Orden", "Operación", "Transacción", "Ref.", "Factura" o incluso SIN etiqueta (un código alfanumérico destacado). Captúralo venga como venga. Si de verdad no hay ningún código visible, pon "".
2. En \`numero_ticket\` pon SOLO el código del folio, sin la etiqueta. NUNCA tomes el RFC, el teléfono, la fecha, el monto ni el número de cajero. Si hay dos códigos, toma el MÁS LARGO y el que mezcla letras y números (p. ej. "0041BC1A1872").
3. En \`caracteres\` deletrea el folio carácter por carácter, en orden, UN elemento por carácter (p. ej. ["0","0","4","1","B","C","1","A","1","8","7","2"]). La lista debe tener EXACTAMENTE la misma longitud que \`numero_ticket\` y coincidir con él posición por posición. Presta atención extrema a: \`0\` vs \`O\`, \`1\` vs \`I\`/\`l\`, \`8\` vs \`B\`, \`8\` vs \`E\`, \`2\` vs \`Z\`, \`4\` vs \`A\`, \`6\` vs \`G\`. NO te saltes letras intercaladas entre dígitos: la "B" y la "C" de "0041BC1A1872" son caracteres reales del folio.
4. Si algún carácter NO se distingue con certeza (borroso, tapado, cortado), pon "?" en esa posición de \`caracteres\` y baja \`confianza_referencia\` a 50 o menos. Es mejor pedir revisión manual que inventar un carácter: un folio inventado es peor que un folio en disputa.
5. \`confianza_referencia\` (0-100) según tu certeza visual real carácter por carácter.`;

export const FOLIO_SCHEMA = {
  type: "object",
  properties: {
    numero_ticket: { type: "string" },
    folio_linea_texto: { type: "string" },
    caracteres: { type: "array", items: { type: "string" } },
    confianza_referencia: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: ["numero_ticket", "folio_linea_texto", "caracteres", "confianza_referencia"],
};

export const PASS1_SCHEMA = {
  type: "object",
  properties: {
    es_ticket_valido: { type: "boolean" },
    negocio: { type: "string" },
    rfc: { type: "string" },
    fecha: { type: "string" },
    numero_ticket: { type: "string" },
    folio_linea_texto: { type: "string" },
    concepto: { type: "string" },
    desglosa_impuestos: { type: "boolean" },
    subtotal: { type: "number" },
    iva: { type: "number" },
    descuento: { type: "number" },
    total: { type: "number" },
    total_linea_texto: { type: "string" },
    total_en_letra: { type: "string" },
    celular: { type: "string" },
    confianza_general: { type: "integer", minimum: 0, maximum: 100 },
    confianza_monto: { type: "integer", minimum: 0, maximum: 100 },
    confianza_referencia: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: [
    "es_ticket_valido",
    "negocio",
    "rfc",
    "fecha",
    "numero_ticket",
    "concepto",
    "desglosa_impuestos",
    "subtotal",
    "iva",
    "descuento",
    "total",
    "celular",
    "confianza_general",
    "confianza_monto",
    "confianza_referencia",
  ],
};

export const PASS2_SCHEMA = {
  type: "object",
  properties: {
    desglosa_impuestos: { type: "boolean" },
    subtotal: { type: "number" },
    iva: { type: "number" },
    descuento: { type: "number" },
    total: { type: "number" },
    total_linea_texto: { type: "string" },
    total_en_letra: { type: "string" },
    numero_ticket: { type: "string" },
    folio_linea_texto: { type: "string" },
    confianza_monto: { type: "integer", minimum: 0, maximum: 100 },
    confianza_referencia: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: [
    "desglosa_impuestos",
    "subtotal",
    "iva",
    "descuento",
    "total",
    "numero_ticket",
    "confianza_monto",
    "confianza_referencia",
  ],
};
