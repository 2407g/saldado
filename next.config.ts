import type { NextConfig } from "next";

/**
 * Headers de seguridad — misma postura que aurbit-ads.
 * connect-src incluye api.pey.mx (cobros) y Supabase (Realtime vía wss).
 * El webhook de pey NO necesita CSP (es server-to-server), pero el tablero
 * del juez sí carga Realtime por WebSocket.
 */
const SCRIPT_SRC =
  process.env.NODE_ENV === "production"
    ? "script-src 'self' 'unsafe-inline' https://vercel.live"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://vercel.live";

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "microphone=(self), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      SCRIPT_SRC,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://api.pey.mx https://*.supabase.co wss://*.supabase.co https://www.facturapi.io",
      "object-src 'none'",
      "base-uri 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
