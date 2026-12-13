# Servidor MCP de Saldado (HTTP Remoto + Stdio Local)

Saldado expone su motor de cobranza CoDi, Voz IA, cartera y CFDI 4.0 como **Model Context Protocol (MCP)** para que cualquier agente externo (Claude Desktop, Cursor, Antigravity, LangChain, CrewAI) cobre por CoDi de forma segura y auditada. La misma herramienta y los mismos parámetros sirven para todos los clientes MCP; no hay lógica específica de ningún cliente.

---

## 1. Generar tu API Key MCP

1. Entra a https://saldado-zeta.vercel.app/demo → **"Conectar CRM / ERP / MCP"**.
2. En la tarjeta **Servidor MCP (IA)** pulsa **"Generar API key MCP"**.
3. Copia tu llave (`sld_mcp_...`). *(Se almacena cifrada con AES-256-GCM en servidor.)*

---

## 2. Opción A — MCP HTTP Remoto (sin instalar nada)

- **Endpoint JSON-RPC 2.0:** `POST https://saldado-zeta.vercel.app/api/mcp`
- **Discovery metadata:** `GET https://saldado-zeta.vercel.app/api/mcp`
- **Cabeceras:** `Authorization: Bearer <TU_API_KEY_MCP>` y `Content-Type: application/json`

Ejemplo de llamada:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "saldado_listar_cartera",
    "arguments": { "estatus": "vencida" }
  }
}
```

---

## 3. Opción B — Stdio Local para Claude Desktop (`packages/saldado-mcp`)

Compila el paquete una vez:

```bash
cd packages/saldado-mcp
npm install
npm run build
```

Y pega esto en tu `claude_desktop_config.json` (ejemplo incluido en [`examples/claude_desktop_config.json`](../packages/saldado-mcp/examples/claude_desktop_config.json)):

```json
{
  "mcpServers": {
    "saldado": {
      "command": "node",
      "args": ["C:/Users/pc/Desktop/hacketon/saldado/packages/saldado-mcp/dist/index.js"],
      "env": {
        "SALDADO_API_URL": "https://saldado-zeta.vercel.app",
        "SALDADO_MCP_API_KEY": "sld_mcp_TU_LLAVE"
      }
    }
  }
}
```

---

## 4. Herramientas disponibles (6 tools)

| Tool | Función |
|---|---|
| `saldado_listar_cartera` | Lista cuentas vencidas/en cobro con saldo pendiente en pesos MXN y origen. |
| `saldado_generar_cobro_codi` | Emite un cobro CoDi real en producción (`qr`, `pn` Push o `enlace`). |
| `saldado_estatus_pago` | Verifica el estado del pago, saldo restante, UUID CFDI 4.0 y Merkle Root. |
| `saldado_agendar_llamada_voz` | Inicia llamada Vapi en vivo o agenda callback automático en `N` días. |
| `saldado_timbrar_recibo` | Devuelve UUID CFDI 4.0, links PDF/XML autenticados y Merkle SHA-256. |
| `saldado_conectar_crm` | Devuelve enlace OAuth 1-clic o guía de configuración para HubSpot/Salesforce/Alegra/Bind/Webhook. |

## 5. Push CoDi desde cualquier cliente MCP (demo pública, sin API key)

Conecta el enlace `https://saldado-zeta.vercel.app/api/mcp` en tu cliente MCP
(Claude, Cursor, ChatGPT, Gemini, Grok, terminal o agente propio) y pide el
cobro en lenguaje normal, por ejemplo: «Con Saldado, manda un Push CoDi de $1
a Juan al número 55XXXXXXXX usando el código de jurado del Portal».

La IA llama `saldado_generar_cobro_codi` con `metodo: "pn"` (alias `"push"`),
`telefono` destino de 10 dígitos y el código de jurado **solo** en el
parámetro dedicado `codigoJurado` — nunca en texto libre ni en otros campos.
Límites de la demo: tope $100 por cobro, 3 avisos al día por número y 20 al
día en total, con anti-adivinación del código por IP. Sin código válido la
herramienta devuelve un error claro y **no** genera QR/enlace en su lugar;
QR y enlace siguen disponibles pidiéndolos explícitos (`metodo: "qr"` o
`"enlace"`, sin teléfono ni código).
