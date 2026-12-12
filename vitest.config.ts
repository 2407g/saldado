/**
 * Configuración de Vitest para pruebas unitarias y de seguridad en Saldado.
 */
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      "server-only": path.resolve(__dirname, "tests/__mocks__/server-only.ts"),
    },
  },
  // tsconfig usa jsx: "preserve" (lo pide Next); para las pruebas que pintan
  // componentes con react-dom/server el JSX se transforma aquí.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
