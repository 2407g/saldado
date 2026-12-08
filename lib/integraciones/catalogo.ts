/**
 * Catálogo declarativo de integraciones CRM, ERP MX, Webhook y MCP de Saldado.
 * Adaptado del patrón de `aurbit-ads/lib/integrations-catalog.ts` sin secretos.
 */

export type ProviderId = "hubspot" | "salesforce" | "alegra" | "bind" | "webhook" | "mcp";

export interface IntegracionSpec {
  id: ProviderId;
  nombre: string;
  categoria: "crm" | "erp_mx" | "webhook" | "mcp";
  tipo: "oauth" | "apikey";
  descripcion: string;
  camposManuales: Array<{
    key: string;
    label: string;
    placeholder: string;
    secret?: boolean;
  }>;
  docsUrl: string;
}

export const INTEGRACIONES_CATALOGO: IntegracionSpec[] = [
  {
    id: "hubspot",
    nombre: "HubSpot CRM",
    categoria: "crm",
    tipo: "oauth",
    descripcion: "Importa negocios abiertos (Deals) y contactos asociados; marca 'closedwon' al pagar CoDi.",
    camposManuales: [
      {
        key: "accessToken",
        label: "Token de Private App (opcional si usas OAuth)",
        placeholder: "pat-na1-...",
        secret: true,
      },
    ],
    docsUrl: "https://developers.hubspot.com/docs/api/crm/deals",
  },
  {
    id: "salesforce",
    nombre: "Salesforce CRM",
    categoria: "crm",
    tipo: "oauth",
    descripcion: "Importa Opportunities abiertas vía SOQL y cierra la oportunidad con UUID CFDI al liquidar.",
    camposManuales: [
      {
        key: "instanceUrl",
        label: "Instance URL (My Domain)",
        placeholder: "https://mi-empresa.my.salesforce.com",
      },
      {
        key: "accessToken",
        label: "Access Token (opcional si usas OAuth)",
        placeholder: "00D...",
        secret: true,
      },
    ],
    docsUrl: "https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/",
  },
  {
    id: "alegra",
    nombre: "Alegra (ERP México)",
    categoria: "erp_mx",
    tipo: "apikey",
    descripcion: "Importa facturas abiertas (balance > 0) con RFC del cliente y registra el pago al liquidar CoDi.",
    camposManuales: [
      { key: "email", label: "Correo de Alegra", placeholder: "admin@empresa.mx" },
      { key: "token", label: "API Token (Basic Auth)", placeholder: "Token de Alegra", secret: true },
    ],
    docsUrl: "https://developer.alegra.com/reference",
  },
  {
    id: "bind",
    nombre: "Bind ERP (México)",
    categoria: "erp_mx",
    tipo: "apikey",
    descripcion: "Importa facturas y cuentas por cobrar pendientes desde api.bind.com.mx y registra pagos.",
    camposManuales: [
      { key: "apiKey", label: "API Key Bearer de Bind ERP", placeholder: "Token Bearer de Bind", secret: true },
    ],
    docsUrl: "https://developers.bind.com.mx/",
  },
  {
    id: "webhook",
    nombre: "Webhook Zapier / Make",
    categoria: "webhook",
    tipo: "apikey",
    descripcion: "Recibe cuentas vencidas desde cualquier ERP, n8n, Zapier o Make firmadas con HMAC-SHA256.",
    camposManuales: [],
    docsUrl: "/api/cartera/webhook",
  },
  {
    id: "mcp",
    nombre: "Servidor MCP (IA)",
    categoria: "mcp",
    tipo: "apikey",
    descripcion: "Conecta Claude Desktop o agentes externos por HTTP remoto (/api/mcp) o stdio para cobrar CoDi.",
    camposManuales: [],
    docsUrl: "/api/mcp",
  },
];
