/**
 * Timbrado CFDI 4.0 vía Facturapi (https://docs.facturapi.io).
 *
 * Default: Público en General (sin pedir RFC al pagador) — el juez prueba sin
 * datos fiscales. Switch opcional para receptor con RFC.
 *
 * Público en General (CFDI 4.0): tax_id XAXX010101000, legal_name
 * "PUBLICO EN GENERAL", tax_system "616", use "S01", payment_form "03"
 * (transferencia; CoDi liquida sobre SPEI).
 *
 * Nota de ambiente: el cobro CoDi va en producción real; Facturapi puede
 * correr con llave de prueba para la demo (se declara en la entrega).
 */

const FACTURAPI_BASE = "https://www.facturapi.io/v2";

export interface ReceptorRFC {
  tax_id: string;
  legal_name: string;
  tax_system: string; // régimen fiscal SAT
  zip: string;        // CP del domicilio fiscal
  email?: string;
}

export interface TimbrarInput {
  facturapiKey: string;
  /** Concepto de la factura. */
  concepto: string;
  /** Monto total en MXN (pesos). */
  montoMxn: number;
  /** Si se omite → Público en General (XAXX010101000). */
  receptor?: ReceptorRFC;
  /** Clave producto/servicio SAT. Default: servicios de cobranza/facturación. */
  productKey?: string;
}

export interface TimbrarResult {
  uuid: string;
  pdfUrl: string;
  xmlUrl: string;
  receptorRfc: string;
}

export class CfdiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "CfdiError";
  }
}

export async function timbrarCfdi(input: TimbrarInput): Promise<TimbrarResult> {
  const esPublicoGeneral = !input.receptor;
  // Facturapi v2 espera address.zip para receptores con RFC específico;
  // para XAXX010101000 conservamos el payload probado en vivo.
  const customer = input.receptor
    ? {
        legal_name: input.receptor.legal_name.trim(),
        tax_id: input.receptor.tax_id.trim().toUpperCase(),
        tax_system: input.receptor.tax_system.trim(),
        address: { zip: input.receptor.zip.trim() },
        ...(input.receptor.email ? { email: input.receptor.email.trim() } : {}),
      }
    : {
        legal_name: "PUBLICO EN GENERAL",
        tax_id: "XAXX010101000",
        tax_system: "616",
      };

  const body = {
    customer,
    use: esPublicoGeneral ? "S01" : "G03",
    payment_form: "03", // transferencia electrónica (SPEI/CoDi)
    items: [
      {
        quantity: 1,
        product: {
          description: input.concepto.slice(0, 1000),
          product_key: input.productKey ?? "84111506", // servicios de facturación
          price: input.montoMxn,
          tax_included: true,
        },
      },
    ],
  };

  const res = await fetch(`${FACTURAPI_BASE}/invoices`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.facturapiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) {
    // No exponer el cuerpo crudo de Facturapi hacia afuera; log interno + error acotado.
    console.error("[facturapi] timbrado falló:", res.status, text);
    throw new CfdiError("No se pudo timbrar el CFDI", res.status);
  }

  const inv = JSON.parse(text) as { id: string; uuid: string };
  return {
    uuid: inv.uuid,
    pdfUrl: `${FACTURAPI_BASE}/invoices/${inv.id}/pdf`,
    xmlUrl: `${FACTURAPI_BASE}/invoices/${inv.id}/xml`,
    receptorRfc: customer.tax_id,
  };
}
