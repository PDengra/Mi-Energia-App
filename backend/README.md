# Integración Gmail para despliegue privado

El módulo `gmail.mjs` es una adaptación de la implementación de renovación usada en el proyecto personal. Está desactivado en la edición de portfolio. No subas a Internet un servidor que confíe en cabeceras enviadas por el cliente.

## Requisitos para integrar el módulo

1. Un servicio **HTTPS privado** con un gateway de identidad de servidor que valide al propietario y no acepte una identidad aportada por el navegador. Llama a `gmailHandler(request, env, { id, email })` únicamente después de verificar criptográficamente la sesión de usuario. Sin identidad validada, pasar `null` devuelve 401. El módulo restringe además el correo a `OWNER_EMAIL`.
2. Una base D1/SQLite accesible mediante un adaptador compatible con `prepare`, `bind`, `first`, `run` y `batch`. Aplica `schema.sql` como migración, separada de las solicitudes. El acceso a base de datos no debe ser público.
3. Configura estas variables en el servidor (no en el repositorio):

| Variable | Descripción |
|---|---|
| `APP_ORIGIN` | Origen HTTPS exacto, por ejemplo `https://energia.example.test` |
| `OWNER_EMAIL` | Cuenta del propietario autorizada |
| `GOOGLE_CLIENT_ID` | ID público OAuth propio de aplicación web |
| `GMAIL_VAULT_KEY` | Secreto de servidor: 32 bytes aleatorios codificados en base64url |
| `DB` | Binding privado de la base de datos |

4. En Google Cloud habilita Gmail API, crea un cliente web (modo personal si solo lo usarás tú), autoriza el origen y la redirección exacta `${APP_ORIGIN}/oauth/gmail/callback`. Mantén en secreto el client secret. No se configura en GitHub ni en JavaScript; el formulario privado lo envía por HTTPS y el servidor lo cifra.
5. Sirve los archivos de `docs/` en el mismo origen, cambia `docs/config.js` para tu despliegue privado (`demoOnly:false`, `useBackend:true`, `googleClientId` propio), y enruta `/api/gmail/*` y `/oauth/gmail/callback` al módulo autenticado. La autenticación y el adaptador de hosting son responsabilidad del despliegue privado; no se incluyen en el demo estático.

## Controles

- OAuth Authorization Code con PKCE S256, estado aleatorio de un solo uso y caducidad.
- Las solicitudes POST requieren origen autorizado y JSON; no se habilita CORS.
- Cifrado AES-GCM con nonce aleatorio y contexto de usuario/tipo de dato.
- No se almacenan tokens de acceso, mensajes ni PDF en el servidor. La respuesta del token de acceso no se cachea.
- Usa la opción de revocación para eliminar el secreto y el permiso cifrado. No hagas logs de cuerpos de solicitud, códigos de autorización ni tokens.

No se garantiza que un token dure para siempre; Google puede revocarlo. Para un entorno real, verifica los requisitos de Google, realiza análisis de seguridad del adaptador de identidad y pruebas end-to-end con tu propia cuenta antes de usarlo con datos reales.
