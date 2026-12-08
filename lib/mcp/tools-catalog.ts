/**
 * Catálogo de herramientas MCP de Saldado (esquemas JSON-RPC para asistentes de IA).
 */

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "saldado_listar_cartera",
    description: "Lista cuentas por cobrar del negocio con su saldo pendiente real, abonos y origen.",
    inputSchema: {
      type: "object",
      properties: {
        negocioId: { type: "string", description: "UUID del negocio (opcional; usa demo por defecto)." },
        estatus: {
          type: "string",
          enum: ["vigente", "vencida", "en_cobro", "pagada", "cancelada"],
          description: "Filtro opcional por estatus.",
        },
      },
    },
  },
  {
    name: "saldado_generar_cobro_codi",
    description:
      "Genera un cobro CoDi real vía pey (QR, Push a 10 dígitos o enlace) sobre una cuenta existente o creando una nueva.",
    inputSchema: {
      type: "object",
      properties: {
        cuentaId: { type: "string", description: "UUID de cuenta existente." },
        clienteNombre: { type: "string", description: "Nombre del deudor si se crea cuenta nueva." },
        telefono: { type: "string", description: "Teléfono mexicano (10 dígitos) para Push CoDi / SMS." },
        concepto: { type: "string", description: "Concepto del cobro si se crea cuenta nueva." },
        montoPesos: { type: "number", description: "Monto en pesos MXN (opcional si usa saldo de cuenta)." },
        metodo: { type: "string", enum: ["qr", "pn", "enlace"], default: "qr" },
      },
    },
  },
  {
    name: "saldado_estatus_pago",
    description: "Consulta el estado real de pago de un cobro o cuenta, saldo pendiente, CFDI 4.0 y Merkle Root.",
    inputSchema: {
      type: "object",
      properties: {
        cobroId: { type: "string", description: "UUID del cobro CoDi." },
        cuentaId: { type: "string", description: "UUID de la cuenta por cobrar." },
      },
    },
  },
  {
    name: "saldado_agendar_llamada_voz",
    description:
      "Lanza una llamada de Voz IA (Vapi) en este instante o agenda una llamada automática para dentro de N días.",
    inputSchema: {
      type: "object",
      properties: {
        cuentaId: { type: "string", description: "UUID de la cuenta por cobrar." },
        telefono: { type: "string", description: "Celular mexicano 10 dígitos (opcional si la cuenta ya tiene)." },
        dias: { type: "integer", description: "Si se indica (>= 1), agenda llamada automática futura." },
        motivo: { type: "string", description: "Motivo del seguimiento o llamada." },
      },
      required: ["cuentaId"],
    },
  },
  {
    name: "saldado_timbrar_recibo",
    description: "Obtiene el recibo fiscal CFDI 4.0 (UUID + links PDF/XML) y prueba criptográfica Merkle SHA-256.",
    inputSchema: {
      type: "object",
      properties: {
        cobroId: { type: "string", description: "UUID del cobro pagado." },
        cuentaId: { type: "string", description: "UUID de la cuenta." },
      },
    },
  },
  {
    name: "saldado_conectar_crm",
    description:
      "Devuelve el enlace OAuth 1-clic o instrucciones de conexión API para HubSpot, Salesforce, Alegra, Bind o Webhook.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["hubspot", "salesforce", "alegra", "bind", "webhook"],
        },
      },
      required: ["provider"],
    },
  },
];
