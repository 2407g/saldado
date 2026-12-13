/**
 * Contenido de los 8 puntos del wizard de bienvenida: cada uno mapea a una
 * vista y botón real de /demo (nada decorativo). Reutilizado por el modo
 * "tour" (paso a paso) y por el menú de ayuda ("?"), que salta directo a
 * cualquier punto sin repetir el tour completo.
 */
import type { NavId } from "./CommandSidebar";

export type EstadoUso = "vivo" | "proximamente";

export interface UsoSaldadoAi {
  texto: string;
  estado: EstadoUso;
  nota?: string;
}

/** Contenido extra del punto 8 (Saldado AI): la orden de ejemplo y sus usos. */
export interface ExtraSaldadoAi {
  ejemplo: string;
  explicacion: string;
  usosTitulo: string;
  usos: UsoSaldadoAi[];
  diferenciador: string;
  cierre: string;
}

export interface OnboardingStep {
  id: string;
  numero: number;
  badge: string;
  title: string;
  body: string[];
  navTarget: NavId;
  ctaLabel: string;
  extra?: ExtraSaldadoAi;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "voz",
    numero: 1,
    badge: "Voz IA",
    title: "Llamada real que negocia en español mexicano",
    body: [
      "Vapi llama por teléfono y negocia el pago en español mexicano natural.",
      "El deudor contesta y puede acordar un plan ahí mismo, en la llamada.",
    ],
    navTarget: "voz",
    ctaLabel: "Ver Voz IA",
  },
  {
    id: "whatsapp",
    numero: 2,
    badge: "WhatsApp + IA",
    title: "WhatsApp con negociación autónoma",
    body: [
      "Envía recordatorios y plantillas de WhatsApp vía Twilio.",
      "El chat de negociación propone descuentos y parcialidades, siempre acotado por tu política.",
    ],
    navTarget: "cobranza",
    ctaLabel: "Ver Cobranza",
  },
  {
    id: "codi",
    numero: 3,
    badge: "CoDi real",
    title: "Cobro CoDi en vivo, sin intermediarios",
    body: [
      "Genera QR, Push al celular o enlace de pago: cobro CoDi real, no una simulación.",
      "El dinero se liquida directo a tu cuenta de pey, negocio a cliente.",
    ],
    navTarget: "codi",
    ctaLabel: "Ver CoDi",
  },
  {
    id: "cfdi",
    numero: 4,
    badge: "CFDI 4.0",
    title: "Factura CFDI 4.0 automática al confirmarse el pago",
    body: [
      "En cuanto se confirma el pago, se timbra la factura CFDI 4.0 sin que nadie la pida.",
      "Queda enlazada al cobro con un recibo Merkle SHA-256 que cualquiera puede verificar.",
    ],
    navTarget: "cfdi",
    ctaLabel: "Ver CFDI 4.0",
  },
  {
    id: "recurrente",
    numero: 5,
    badge: "Cobro recurrente",
    title: "Autoriza una vez, cobra solo las siguientes veces",
    body: [
      "El cliente autoriza un mandato una sola vez y Saldado cobra las cuotas siguientes sin pedir permiso cada vez.",
      "La activación exige un código OTP enviado al cliente, nunca queda abierta por default.",
    ],
    navTarget: "recurrentes",
    ctaLabel: "Ver Recurrente",
  },
  {
    id: "seguridad",
    numero: 6,
    badge: "Seguridad",
    title: "Freno de emergencia y límites que la IA no puede saltarse",
    body: [
      "Kill switch para pausar todos los cobros al instante, desde Política.",
      "Límites de monto por cobro y de cobros por día, aplicados en el servidor antes de emitir cualquier CoDi.",
    ],
    navTarget: "politica",
    ctaLabel: "Ver Política",
  },
  {
    id: "cuadre",
    numero: 7,
    badge: "Cuadre diario",
    title: "Cuadre automático todos los días, sin que nadie le dé clic",
    body: [
      "Cada día Saldado revisa solo los cobros pendientes contra pey.",
      "Si un pago se confirmó pero el aviso (webhook) se perdió, lo detecta y lo liquida solo.",
    ],
    navTarget: "politica",
    ctaLabel: "Ver Política",
  },
  {
    id: "mcp",
    numero: 8,
    badge: "Saldado AI",
    title: "Saldado AI: opera tu negocio hablando",
    extra: {
      ejemplo: "Saldado, cóbrale a María lo que debe; si no puede todo, acuerda parcialidades y mándale el CoDi.",
      explicacion:
        "Con una nota de voz o un mensaje, Saldado AI busca a la deudora y su saldo, arma el plan dentro de tu política y genera el CoDi. Cuando paga, se actualizan solos el saldo, el CFDI de prueba y el registro de auditoría.",
      usosTitulo: "No es solo cobrar una venta",
      usos: [
        { texto: "Cobranza de deudas y fiados, con promesas y parcialidades", estado: "vivo" },
        { texto: "Ventas con cobro CoDi inmediato", estado: "vivo", nota: "En la demo, hasta $100 por cobro; con el código de jurado también le llega al cliente como aviso Push al celular." },
        {
          texto: "Pagos recurrentes y mensualidades con seguimiento a fallos",
          estado: "vivo",
          nota: "Revisa activas y atrasadas; darlas de alta pide el consentimiento del cliente en el tablero.",
        },
        { texto: "Conciliación: quién pagó y quién sigue debiendo", estado: "vivo" },
        { texto: "Facturación CFDI de lo cobrado", estado: "vivo", nota: "Modo prueba; se timbra solo al confirmarse el pago." },
        {
          texto: "Recordatorios, renegociación y reportes de riesgo",
          estado: "vivo",
          nota: "Los recordatorios se mandan por WhatsApp o Voz IA desde el tablero.",
        },
        { texto: "Compras y pago a proveedores con comprobante", estado: "proximamente" },
        { texto: "Nómina y pago de servicios (renta, luz, agua)", estado: "proximamente" },
      ],
      diferenciador:
        "En otros proyectos la voz es del comerciante dictando o del cliente pidiendo una venta. En Saldado la IA habla con el deudor, negocia el plan y persigue la deuda hasta que queda saldada.",
      cierre: "Los demás generan un cobro. Saldado persigue la deuda hasta que queda saldada.",
    },
    body: [
      "El conector es para IA de escritorio y terminal (Claude Desktop, Claude Code, Cursor, Antigravity): pegas el enlace una vez y la IA consulta saldos y genera cobros CoDi desde el primer mensaje.",
      "En el chat web de esas IA no se conecta igual. Si estás en el navegador, usa Saldado AI: nuestra propia IA que cobra y negocia por ti aquí mismo.",
    ],
    navTarget: "integraciones",
    ctaLabel: "Ver Integraciones",
  },
];
