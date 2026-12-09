# Prompt para Claude — Arreglar OCR con el ticket CLIKSTORE como referencia
## Trabaja con esta referencia hasta que sea válido y exitoso

Ticket de referencia: ticket-prueba-clikstore.png (CLIKSTORE, adjunto en este proyecto)
Valores CORRECTOS, verificados a mano contra el ticket impreso:
- Negocio: CLIKSTORE S.A DE C.V.
- RFC: CLI210217KV1
- Fecha: 2025-04-02
- Total impreso: $4,398.65
- Folio / ticket: 0041BC1A1872

## Lo que está mal hoy (verificado en vivo 2026-12-09, commit 14fbb06)
- El OCR no lee nada: 2 de 2 intentos dicen "No detectamos datos legibles", no prellena ningún campo, no muestra confianza.
- Antes leía mal: total $4,398.69 o $4,418.05, folio 0040CA1872 / 0040CCA1872.
- El contador OCR es inconsistente (20 vs 5).

## Tu trabajo
1. Usa el ticket CLIKSTORE adjunto como fixture de prueba. No uses otro ticket para validar.
2. Arregla el OCR de 'Crear deuda desde ticket' en Saldado, con Claude Vision y la clave de Claude que ya tiene German con saldo. NO cambies a Tesseract, NO cambies el flujo.
3. El OCR debe leer SOLO la línea TOTAL impresa, con una segunda pasada ciega para confirmar total y folio. No calcules subtotal + IVA.
4. Extracción estructurada en JSON, con confianza por campo. Si total o folio difieren entre pasadas, o la confianza es ≤50%, marca "Revisión manual requerida" y NO inventes el valor.
5. Prefill sin insertar: prellena el formulario para confirmación manual, NO crees la deuda.
6. Itera tú mismo con este ticket hasta que sea exitoso: sube el ticket, verifica total $4,398.65 y folio 0041BC1A1872 exactos, con nombre, fecha y RFC correctos. Repite hasta que pase 2 veces seguidas.
7. No toques el core de Pey / webhook / CFDI. No rotes secretos. No hagas cobros reales ni llamadas reales.
8. Arregla también el contador OCR para que sea un solo número consistente en toda la sesión.
9. Cuando esté listo, despliega en Vercel y dime el commit exacto para que Arturo lo verifique en vivo.

## Criterio de éxito (para que Arturo lo reconfirme)
- Subir ticket-prueba-clikstore.png en /demo > Cobranza > 'Crear deuda desde ticket'
- Lee total $4,398.65 exacto y folio 0041BC1A1872 exacto
- Muestra confianza por campo
- Prellena sin crear la deuda
- 2 de 2 intentos exitosos
