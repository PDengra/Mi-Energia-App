# Integración privada de Mi Energía v1.14

Esta carpeta contiene módulos de referencia para una instancia individual. En GitHub Pages se publica **solo** `docs/`, una demo local sin Gmail, autenticador ni credenciales. Para montar tu propia instancia privada tienes que proporcionar un servidor, un gateway de identidad verificable y una base de datos. El código no incluye esos servicios ni credenciales del autor.

> Si no tienes conocimientos de despliegue web y seguridad, comienza con la [guía para principiantes](../GUIA-INSTALACION.md). La plantilla privada es código de referencia: no existe un instalador que configure automáticamente el hosting, el gateway o Google Cloud. Contratar un alojamiento, por sí solo, no habilita Gmail.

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

### Google Cloud (solo cuando el servidor privado esté funcionando)

1. Abre [Google Cloud Console](https://console.cloud.google.com/) con tu cuenta. Crea un proyecto propio llamado Mi Energía.
2. Ve a «APIs y servicios → Biblioteca», busca Gmail API y selecciona Habilitar.
3. Abre «Google Auth Platform». Configura Branding (nombre y contacto de la aplicación), Audience (tipo apropiado de usuario) y Data Access. Si utilizas un proyecto externo en pruebas, añade solo tu propia cuenta a la lista de usuarios de prueba. Configura únicamente el alcance `https://www.googleapis.com/auth/gmail.readonly` para Gmail.
4. En [Clients](https://console.cloud.google.com/auth/clients), crea un cliente OAuth de tipo Aplicación web. Especifica el origen de tu propia app privada y la URI de redirección exacta `${APP_ORIGIN}/oauth/gmail/callback` (sustituye `APP_ORIGIN` por la dirección HTTPS real, sin barra final). No incluyas una URL del repositorio o de Pages.
5. Copia el Client ID público en la variable de servidor `GOOGLE_CLIENT_ID` y en `private-client/private-config.js`, configura tu proveedor y vuelve a compilar. El secreto de cliente se configura únicamente por el formulario protegido del paso siguiente. No lo guardes en ese archivo ni en GitHub.

Consulta las guías oficiales de [configuración de credenciales OAuth](https://developers.google.com/workspace/guides/create-credentials) y [OAuth de aplicaciones web de servidor](https://developers.google.com/identity/protocols/oauth2/web-server).

### Dentro de tu instancia privada

1. Abre tu dirección HTTPS e inicia sesión a través del gateway privado que has configurado. No debe permitir entrar a otros usuarios.
2. Pulsa «Configurar autenticador». Añade la clave al autenticador TOTP de tu elección, guarda la clave de recuperación fuera de la app, confirma que la has guardado e introduce el código generado. Si no puedes guardar la clave de recuperación, no completes la configuración.
3. En «Ajustes → Gmail sin autorizar cada vez», carga el JSON de credenciales de tu cliente web o introduce el Client Secret en el campo previsto dentro de la app privada y pulsa Guardar secreto de forma segura.
4. Pulsa «Conectar Gmail automáticamente», elige tu propia cuenta de Google (la misma que el servidor reconoce como propietaria), revisa y autoriza el permiso de lectura.
5. Confirma que aparece «Conexión automática activa». Prueba a sincronizar y revisa los resultados contra un PDF original. Cierra y vuelve a abrir, desbloquea con el autenticador y comprueba la última sincronización.
6. Si necesitas desconectar, usa «Eliminar conexión permanente» en Ajustes o revoca el permiso en [tu cuenta de Google](https://myaccount.google.com/connections).

Los secretos se cifran en la base de datos. No publiques los JSON de credenciales. Si Google muestra `redirect_uri_mismatch`, comprueba que la dirección autorizada coincide exactamente con la del servidor y no con el repositorio. Un proyecto externo en estado de pruebas puede emitir permisos de renovación que [caducan tras siete días](https://developers.google.com/identity/protocols/oauth2); sigue las reglas de Google para tu caso de uso y no desactives protecciones para evitarlo.


Gmail utiliza Authorization Code + PKCE S256, estado aleatorio de un solo uso, renovación en servidor y filtro de remitente/asunto/PDF. El permiso concedido por Google abarca lectura del buzón; la restricción de remitente se aplica en el servidor, no en Google. El servidor no persiste mensajes ni PDFs. Un token puede caducar o ser revocado. La interfaz intenta sincronizar tras desbloquear al abrir o volver a la app, no en segundo plano.

El historial cifrado es local al dispositivo. Las exportaciones CSV/JSON no están cifradas. Conserva el secreto de cifrado y la clave de recuperación de TOTP de forma segura. No esperes recuperar el historial o la cuenta si pierdes las claves. Verifica tu gateway, permisos del proveedor, límites del servicio y requisitos de Google antes de procesar datos reales.

## 4. Otros proveedores

Ajusta `INVOICE_SENDER` e `INVOICE_SUBJECT` en la instancia privada y los valores equivalentes de la interfaz. Cada PDF puede tener un diseño diferente: el extractor compartido reconoce etiquetas y tablas explícitas. Si no reconoce datos, revisa manualmente o añade una regla y un PDF de prueba ficticio. No hace falta una API de IA de pago.
