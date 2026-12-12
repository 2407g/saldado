/**
 * `analysisPlan` compartido para las llamadas de Voz IA (Vapi): fuerza el
 * resumen post-llamada (`call.analysis.summary`) a español. El prompt por
 * default de Vapi es en inglés — sin esto, "Voz IA Logs" mostraba el resumen
 * en inglés aunque toda la llamada fuera en español, confundiendo al jurado.
 */
export const VAPI_ANALYSIS_PLAN_ES = {
  summaryPlan: {
    messages: [
      {
        role: "system" as const,
        content:
          "Eres un asistente que redacta resúmenes breves en español mexicano. Resume la llamada en 1-2 oraciones, SIEMPRE en español, sin usar inglés. Responde únicamente con el resumen, nada más.",
      },
      {
        role: "user" as const,
        content: "Aquí está la transcripción:\n\n{{transcript}}\n\nMotivo de fin de la llamada:\n\n{{endedReason}}\n\n",
      },
    ],
  },
};
