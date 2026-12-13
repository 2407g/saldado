/**
 * /ai — Saldado AI: un chat donde escribes lo que quieras y la IA consulta la
 * cartera, negocia planes de pago y genera cobros CoDi en vivo usando las
 * mismas herramientas del servidor MCP de Saldado.
 */
import SaldadoAiChat from "./_components/SaldadoAiChat";

export const metadata = {
  title: "Saldado AI — la IA que cobra y negocia por ti",
  description:
    "Escríbele a Saldado AI: consulta quién te debe, arma planes de pago dentro de tu política y genera cobros CoDi en vivo.",
};

export default function SaldadoAiPage() {
  return <SaldadoAiChat />;
}
