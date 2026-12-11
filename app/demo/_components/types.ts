/**
 * Tipos, constantes y helpers compartidos del tablero /demo.
 * Extraídos de DemoClient.tsx para modularizar la UI sin cambiar comportamiento.
 */

export type {
  AuditLogItem,
  CobroVistaItem,
  DemoVistasSnapshot,
  FacturaVistaItem,
} from "@/lib/demo-vistas";

export interface Cuenta {
  id: string;
  cliente_nombre: string;
  cliente_tel?: string | null;
  has_phone?: boolean;
  concepto: string;
  monto_centavos: number;
  pagado_centavos?: number | null;
  estatus: "vigente" | "vencida" | "en_cobro" | "pagada" | "cancelada";
  origen?: string | null;
  vence_el?: string | null;
  /** Timestamp real de alta en la BD; usado para el stepper de Flujo de cobro
   * (nunca una fecha fija de relleno). */
  creado_el?: string | null;
  /** true = creada por un visitante sin admin (alta manual o CRM/ERP efímero);
   * vive solo en esta sesión del navegador, nunca existió en la BD compartida. */
  sessionOnly?: boolean;
}

export interface PlanResumen {
  parcialidades: number;
  montoParcialCentavos: number;
}

export interface ChannelStatus {
  codiLive: boolean;
  cfdiFacturapi: boolean;
  claudeIa: boolean;
  vozVapi: boolean;
  mensajeriaTwilio: boolean;
}

export interface CuotaDetalle {
  numero: number;
  montoCentavos: number;
  venceEl: string;
  esHoy: boolean;
  fechaTexto: string;
  abonadoCentavos: number;
  pendienteCentavos: number;
  pagada: boolean;
}

export interface AbonoDetalle {
  cobroId: string;
  metodo: string;
  numRef: string;
  montoCentavos: number;
  codiQrId: string | null;
  peyTransactionId: string | null;
  pagadoEl: string | null;
  factura: {
    uuidCfdi: string | null;
    receptorRfc: string | null;
    timbradoEl: string | null;
    pdfUrl: string;
    xmlUrl: string;
  } | null;
  merkle: {
    root: string;
    algorithm: string;
  };
}

export interface SeguimientoItem {
  id: string;
  tipo: "callback" | "cuota";
  canal: "voz" | "whatsapp";
  fechaIso: string;
  fechaTexto: string;
  motivo: string | null;
  estatus: "pendiente" | "ejecutado" | "cancelado" | "error";
  resultado: string | null;
}

export interface DetalleResponse {
  ok: boolean;
  saldoCentavos: number;
  plan: {
    id: string;
    parcialidades: number;
    montoParcialCentavos: number;
    acordadoEl: string;
  } | null;
  calendario: CuotaDetalle[];
  siguienteCuota: CuotaDetalle | null;
  abonos: AbonoDetalle[];
  frecuenciaTexto?: string;
  seguimientos?: SeguimientoItem[];
}

export interface CronReport {
  ok: boolean;
  dryRun: boolean;
  fechaHoy: string;
  resumen: {
    callbacksVencidos: number;
    callbacksProximos: number;
    cuotasVencidasHoy: number;
    cuotasFuturas: number;
    estatusEmpujadosOrigen?: number;
    accionesEjecutadas: number;
  };
  acciones: Array<{
    tipo: string;
    clienteNombre: string;
    canal: string;
    detalle: string;
    estatus: string;
  }>;
  proximosCallbacks: Array<{
    id: string;
    clienteNombre: string;
    canal: string;
    fechaIso: string;
    fechaTexto: string;
    motivo: string | null;
    vencido: boolean;
  }>;
  proximasCuotas: Array<{
    cuentaId: string;
    clienteNombre: string;
    cuotaNumero: number;
    totalCuotas: number;
    montoCentavos: number;
    venceEl: string;
    fechaTexto: string;
    vencida: boolean;
  }>;
}

export interface ChatItem {
  role: "user" | "bot";
  text: string;
  badge?: string;
}

export interface CobroActivo {
  cobroId: string;
  chargeId: string;
  metodo: "qr" | "pn" | "enlace";
  numRef: string;
  montoCentavos: number;
  qrDataUrl: string | null;
  codiId: string | null;
  paymentUrl: string | null;
  smsEnviado?: boolean;
  /** Cuenta a la que pertenece: permite reutilizar el QR activo en cliente
   * sin volver a llamar a /api/cobros al pulsar "QR CoDi" otra vez. */
  cuentaId?: string;
  /** Solo presente cuando el cobro se abrió desde una vista (CoDi/Pipeline)
   * sin una cuenta viva en cartera: evita mostrar "Cliente" genérico. */
  clienteNombre?: string;
}

export const mxn = (centavos: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(centavos / 100);

// Comisión típica agregador tarjeta México: 3.6% + IVA (16%) = 4.176% vs CoDi 0%.
export const TARJETA_FEE_RATE = 0.04176;

export const REGIMENES_SAT = [
  { code: "601", label: "601 — General de Ley Personas Morales" },
  { code: "612", label: "612 — Personas Físicas con Actividades Empresariales" },
  { code: "626", label: "626 — Régimen Simplificado de Confianza (RESICO)" },
  { code: "616", label: "616 — Sin obligaciones fiscales" },
];
