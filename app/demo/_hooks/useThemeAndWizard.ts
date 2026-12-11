"use client";

/**
 * Tema claro/oscuro persistido + estado del wizard de bienvenida/ayuda de
 * `/demo`. Extraído de useDemoState.ts para mantenerlo bajo el límite de 400
 * líneas del gate de salud de código: es un bloque sin acoplamiento al resto
 * del estado (cuentas, detalle, chat, etc.), así que vive bien aparte.
 */
import { useCallback, useEffect, useState } from "react";

const THEME_STORAGE_KEY = "saldado_theme";
const WIZARD_SEEN_KEY = "saldado_wizard_seen_v1";

export function useThemeAndWizard() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<"welcome" | "step" | "menu">("welcome");
  const [wizardStep, setWizardStep] = useState(0);

  const cerrarWizard = useCallback(() => {
    setWizardOpen(false);
    try {
      window.localStorage.setItem(WIZARD_SEEN_KEY, "1");
    } catch (err) {
      console.warn("[demo] error guardando wizard visto:", err instanceof Error ? err.message : "error");
    }
  }, []);

  const abrirMenuAyuda = useCallback(() => {
    setWizardMode("menu");
    setWizardOpen(true);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
      const wizardSeen = window.localStorage.getItem(WIZARD_SEEN_KEY);
      if (!wizardSeen) {
        setWizardMode("welcome");
        setWizardOpen(true);
      }
    } catch (err) {
      console.warn("[demo] localStorage no disponible:", err instanceof Error ? err.message : "error");
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch (err) {
        console.warn("[demo] error guardando tema:", err instanceof Error ? err.message : "error");
      }
      return next;
    });
  }, []);

  return {
    theme,
    toggleTheme,
    wizardOpen,
    setWizardOpen,
    wizardMode,
    setWizardMode,
    wizardStep,
    setWizardStep,
    cerrarWizard,
    abrirMenuAyuda,
  };
}
