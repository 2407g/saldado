/**
 * Bloque comparativo de la portada (Tanda 4, E1): en 10 segundos, por qué
 * Saldado no es "otro link de cobro por WhatsApp". Compara contra la categoría,
 * nunca contra una marca.
 */
const FILAS: ReadonlyArray<{ k: string; link: string; saldado: string }> = [
  { k: "Negocia parcialidades y fechas", link: "No", saldado: "Sí, por voz y chat, dentro de tu política" },
  { k: "Cobra durante la conversación", link: "No", saldado: "Push CoDi en la llamada" },
  { k: "Factura cada abono", link: "No", saldado: "CFDI 4.0 automático por abono" },
  { k: "Comprobante verificable", link: "No", saldado: "Recibo Merkle SHA-256 + CEP Banxico" },
  { k: "Lo maneja otro agente de IA", link: "No", saldado: "Servidor MCP abierto" },
];

export default function Comparativa() {
  return (
    <section id="diferencia" className="lv-wrap lv-pad" aria-labelledby="diferencia-t">
      <div className="lv-head">
        <p className="lv-eyebrow">La diferencia</p>
        <h2 id="diferencia-t" className="lv-h2">
          No es un recordatorio de pago. Es un cobrador completo.
        </h2>
      </div>
      <div className="lv-table-wrap lv-compare" data-reveal>
        <table className="lv-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Capacidad</span>
              </th>
              <th scope="col">Link de cobro por WhatsApp</th>
              <th scope="col">Saldado</th>
            </tr>
          </thead>
          <tbody>
            {FILAS.map((f) => (
              <tr key={f.k}>
                <th scope="row">{f.k}</th>
                <td className="is-muted">{f.link}</td>
                <td className="is-gold">{f.saldado}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
