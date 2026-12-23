# ⚡ Mi Energía App

**Facturas de electricidad, consumo y evolución mensual en una PWA multiplataforma para móviles (iOS y Android) y escritorio.**

Un proyecto personal de automatización que transforma facturas en un panel visual de gasto (€) y consumo (kWh). Esta edición de portfolio contiene datos inventados; no está conectada a ninguna cuenta de Gmail ni incluye facturas o credenciales privadas.

## Demostración

![Panel de gasto con datos ficticios](media/captura-gasto.jpg)


- Panel con gasto acumulado, consumo, media y última factura.
- Evolución mensual con selector de año y vista en euros o kWh.
- Importación y lectura de PDF de texto, reconstruyendo tablas por coordenadas.
- Identificación de duplicados, revisión manual y exportación CSV/JSON.
- Diseño adaptable a móviles y PC, instalable como aplicación web en navegadores compatibles de iOS y Android.

Prueba la interfaz en `docs/` con seis facturas ficticias. En **Probar PDF**, importa el documento sintético `docs/examples/factura-demo.pdf` (esperado: **66,31 €**, **240,50 kWh**). Los datos importados permanecen en el almacenamiento local del navegador. La demo pública no realiza peticiones a Gmail ni solicita autorización.

## Ejecutar en local

Requisitos: Node.js 24 LTS (o una versión compatible con `node:sqlite`). No requiere API de IA ni cuenta de Google. PDF.js está fijado a una versión concreta en `package.json`; se copia a `docs/vendor/` durante la preparación, sin almacenar sus binarios en Git.

```bash
npm ci
npm run dev
# Abrir http://127.0.0.1:8080
npm test
```

Para publicar la demo con GitHub Pages: Settings → Pages → Source → GitHub Actions. Después: Actions → Demo Mi Energía → Run workflow. El workflow incluido instala las dependencias, ejecuta las pruebas y publica solo `docs/`, sin conectar Gmail ni exponer el backend privado.

## Arquitectura

```mermaid
flowchart LR
    A[PDF de factura] --> B[PDF.js: texto y coordenadas]
    B --> C[Extractor de importe, kWh y fechas]
    C --> D{¿Datos consistentes?}
    D -->|Sí| E[Historial / deduplicación]
    D -->|No| F[Revisión manual]
    F --> E
    E --> G[Panel € y kWh]
    H[Gmail API solo lectura] -. despliegue privado .-> A
    I[OAuth 2.0 y renovación] -. despliegue privado .-> H
```

### Tecnologías

| Capa | Tecnología |
|---|---|
| Interfaz | HTML, CSS, JavaScript ES modules, PWA |
| Extracción | PDF.js 4.10.38, heurísticas de etiquetas, reconstrucción espacial |
| Datos | LocalStorage, JSON y CSV |
| Integración privada | Gmail REST API, OAuth 2.0 Authorization Code + PKCE, refresh tokens |
| Servidor privado | Worker JavaScript, SQLite/D1, Web Crypto AES-GCM |
| Calidad | Node.js test runner, simulaciones OAuth, PDFs de prueba ficticios |

## Código de la integración privada

`backend/gmail.mjs` incluye la lógica del servidor para configurar un cliente OAuth, generar una autorización de un solo uso, renovar la credencial y revocar la conexión. El servidor no procesa correos ni almacena PDFs. El token de acceso de corta duración se entrega únicamente al navegador autenticado; el token de renovación se cifra en base de datos. El permiso de Gmail es de **solo lectura del buzón** (`gmail.readonly`); el filtro por remitente exacto se aplica en la app, no modifica el alcance concedido por Google.

La aplicación pública no activa esa integración. Lee [`backend/README.md`](backend/README.md) antes de utilizarla: exige infraestructura HTTPS privada, autenticación confiable del propietario, un cliente OAuth propio y una clave de cifrado. No es un servicio público de Gmail listo para exponer en Internet.

## Límites

- Los PDF escaneados sin texto necesitan revisión o una futura extensión OCR.
- Las facturas pueden requerir reglas adicionales según proveedores. No se asignan 0 kWh cuando falta información.
- Las gráficas agrupan por fecha de fin de periodo o fecha de factura, no por el consumo horario real.
- No se realizan consultas con la app cerrada. La renovación automática del despliegue privado depende de que Google no revoque el permiso.

## Créditos

PDF.js de Mozilla se incluye con su licencia Apache 2.0 en `docs/vendor/pdfjs/LICENSE`. Las facturas y datos de esta demostración son sintéticos.
