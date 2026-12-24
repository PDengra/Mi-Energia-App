# Integración privada de Mi Energía v1.14

Esta carpeta contiene módulos de referencia para una instancia individual. En GitHub Pages se publica **solo** `docs/`, una demo local sin Gmail, autenticador ni credenciales. Para montar tu propia instancia privada tienes que proporcionar un servidor, un gateway de identidad verificable y una base de datos. El código no incluye esos servicios ni credenciales del autor.

## 1. Preparar la interfaz

```bash
npm ci
npm run build:private
```

Esto combina los componentes comunes de `docs/` y la interfaz privada de `private-client/` en `dist-private/` (ignorado por Git). Sirve ese directorio en tu origen HTTPS **privado**, nunca mediante el workflow de Pages. Edita `private-client/private-config.js` antes de construir con tu Client ID OAuth público, el nombre de la comercializadora y los mismos remitente y asunto que configures en el servidor. No introduzcas secretos en ese archivo.

## 2. Configurar el servidor

Usa un binding D1 o adaptador SQLite compatible con `prepare`, `bind`, `first`, `all`, `run` y `batch`; ejecuta `schema.sql` como migración inicial. El gateway de identidad debe verificar criptográficamente la sesión de propietario antes de llamar a `securedApi(request, env, { id, email })` de `security.mjs`. Nunca obtengas esa identidad de cabeceras enviadas por el navegador. Si no está verificada, pasa `null`. No expongas `gmailHandler` directamente: saltaría la comprobación de la sesión TOTP.

| Variable del servidor | Uso |
|---|---|
| `APP_ORIGIN` | Origen HTTPS exacto, p. ej. `https://energia.example.test` |
| `OWNER_EMAIL` | Correo del único propietario autorizado |
| `GOOGLE_CLIENT_ID` | ID público OAuth propio de aplicación web |
| `INVOICE_SENDER` | Remitente exacto de las facturas de tu comercializadora |
| `INVOICE_SUBJECT` | Texto del asunto (p. ej. Factura) |
| `GMAIL_VAULT_KEY` | Secreto de servidor: 32 bytes aleatorios codificados en base64url |
| `DB` | Binding privado de D1/SQLite |

Implementa un adaptador de servidor que enrute `/api/security/*`, `/api/gmail/*` y `/oauth/gmail/callback` exclusivamente a `securedApi` con identidad verificada. La autenticación del gateway y el hosting no están incluidos. Protege también las rutas de archivos estáticos y no permitas el acceso directo al Worker saltándose tu gateway. Usa encabezados HTTPS de seguridad y política CSP de recursos del mismo origen; el formulario OAuth y los endpoints sensibles deben ser no-store. No registres cuerpos, códigos, claves, PDFs ni tokens.

## 3. Autorizar

En Google Cloud habilita Gmail API y crea el cliente OAuth Web de tu propia cuenta. Registra la redirección exacta `${APP_ORIGIN}/oauth/gmail/callback`; el origen configurado debe coincidir. En la app privada, tras iniciar sesión, configura el autenticador (TOTP) y guarda la clave de recuperación fuera de la aplicación. En Ajustes introduce tu secreto de cliente únicamente en el formulario privado protegido por HTTPS y autoriza el permiso de Gmail de solo lectura. Los secretos se cifran en la base de datos. No publiques los JSON de credenciales.

Gmail utiliza Authorization Code + PKCE S256, estado aleatorio de un solo uso, renovación en servidor y filtro de remitente/asunto/PDF. El permiso concedido por Google abarca lectura del buzón; la restricción de remitente se aplica en el servidor, no en Google. El servidor no persiste mensajes ni PDFs. Un token puede caducar o ser revocado. La interfaz intenta sincronizar tras desbloquear al abrir o volver a la app, no en segundo plano.

El historial cifrado es local al dispositivo. Las exportaciones CSV/JSON no están cifradas. Conserva el secreto de cifrado y la clave de recuperación de TOTP de forma segura. No esperes recuperar el historial o la cuenta si pierdes las claves. Verifica tu gateway, permisos del proveedor, límites del servicio y requisitos de Google antes de procesar datos reales.

## 4. Otros proveedores

Ajusta `INVOICE_SENDER` e `INVOICE_SUBJECT` en la instancia privada y los valores equivalentes de la interfaz. Cada PDF puede tener un diseño diferente: el extractor compartido reconoce etiquetas y tablas explícitas. Si no reconoce datos, revisa manualmente o añade una regla y un PDF de prueba ficticio. No hace falta una API de IA de pago.
