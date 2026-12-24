# ⚡ Mi Energía App · v1.0

**Facturas de electricidad, consumo y evolución mensual en una PWA multiplataforma para móviles (iOS y Android) y escritorio.**

Proyecto de automatización que transforma facturas eléctricas en un panel visual de gasto (€) y consumo (kWh). La edición pública incluye datos inventados; no está conectada a ninguna cuenta de Gmail ni contiene facturas, credenciales o datos privados del autor.

## Empieza aquí (sin conocimientos de programación)

**[Guía de instalación y uso paso a paso →](GUIA-INSTALACION.md)**

| Modalidad | ¿Para quién? | ¿Qué necesito? |
|---|---|---|
| Demo web | Cualquier usuario | Navegador; GitHub Pages debe estar publicado |
| Demo en tu ordenador | Principiantes | Descargar Node.js y el ZIP, ejecutar dos comandos |
| Instancia propia con Gmail y seguridad | Usuarios avanzados | Servidor HTTPS privado, identidad validada, base de datos y cliente OAuth propio |

**No es una app de App Store o Google Play.** Es una web instalable (PWA). No necesitas Gmail ni una API de IA para probar los PDF. La demo pública no conecta al correo y no incluye la seguridad de la instancia privada. Si GitHub Pages aún no está activo, puedes usarla en local siguiendo la guía. No compartas ni subas datos privados al repositorio.

## Demostración

![Panel de gasto con datos ficticios](media/captura-gasto.jpg)

- Gasto acumulado, consumo facturado (kWh), media y última factura.
- Evolución mensual con filtro anual, barras de igual grosor en ambas métricas y periodo real de facturación debajo: días arriba, meses debajo.
- Comparativas mensuales e interanuales, desglose de energía, potencia, impuestos, alquiler y otros conceptos, y coste efectivo por kWh.
- Previsión a partir de tres meses consecutivos disponibles; no es una predicción de la tarifa futura.
- Lectura local de PDF de texto, reconstrucción de tablas por coordenadas, revisión de datos ambiguos, deduplicación y exportación CSV/JSON.
- PWA adaptable a móviles y ordenadores; instalable en navegadores compatibles de iOS y Android.

En la demo, entra en **Probar PDF** o **Importar mis PDF**. Los documentos se procesan íntegramente en el navegador; utiliza ejemplos ficticios o anonimizados si estás en un dispositivo compartido. El historial de la demo es local y no está cifrado. No se conecta a Gmail ni solicita autorización.

## Facturas de distintas comercializadoras

**Las facturas PDF no tienen un formato universal.** Un proveedor puede colocar el consumo en una tabla, otro en una frase y otro en un resumen con etiquetas diferentes. La aplicación no depende de una única plantilla: primero busca campos expresamente etiquetados (importe, kWh y fechas), después reconstruye filas por coordenadas y aplica reglas específicas de tablas cuando procede. El nombre de la compañía puede indicarse al importar y corregirse después.

| PDF ficticio de prueba | Diseño | Importe esperado | Consumo esperado | Periodo |
|---|---|---:|---:|---|
| [Factura demo](docs/examples/factura-demo.pdf) | Resumen convencional | 66,31 € | 240,50 kWh | 01–30 nov 2026 |
| [Formato resumen](docs/examples/factura-demo-resumen.pdf) | Etiquetas alternativas | 57,36 € | 178,25 kWh | 14 feb–15 mar 2026 |
| [Formato tabla](docs/examples/factura-demo-tabla.pdf) | Columnas y fechas separadas | 73,49 € | 246,80 kWh | 01–31 may 2026 |
| [Ejemplo ambiguo](docs/examples/factura-demo-revision.pdf) | Dos consumos incompatibles | 44,00 € | Sin confirmar | Sin confirmar |

No se garantiza una lectura correcta de cualquier factura. Los PDF escaneados sin capa de texto, los diseños no contemplados, campos ausentes o discrepancias se marcan para revisión. No se asignan 0 kWh cuando falta información ni se infieren consumos a partir de potencia o medias históricas. Para incorporar un formato nuevo, añade un ejemplo sintético o anonimizado, una regla en `docs/parser-v5.js` y una prueba en `tests/multi-format.test.mjs`: evita publicar PDFs de clientes, direcciones, CUPS, NIF o valores de facturas personales.

## Ejecutar en local

Si es tu primera vez, sigue la [guía paso a paso con instrucciones para Windows, macOS y Linux](GUIA-INSTALACION.md#2-ejecutar-la-demo-en-tu-ordenador-windows-macos-o-linux).

Requisitos: Node.js 24 LTS (o una versión compatible con `node:sqlite`). No necesita API de IA ni cuenta de Google. PDF.js está fijado a una versión concreta en el lockfile y se copia a `docs/vendor/` al preparar la app.

```bash
npm ci
npm run dev
# Abrir http://127.0.0.1:8080
npm test
```

Para publicar la demo con GitHub Pages: Settings → Pages → Source → GitHub Actions. Después: Actions → Demo Mi Energía → Run workflow. El workflow instala dependencias, ejecuta las pruebas y publica solo `docs/`. No selecciones «Deploy from a branch»: los archivos de PDF.js se preparan durante la compilación. El código privado y sus credenciales **no** se incluyen en el sitio público.

## Arquitectura

```mermaid
flowchart LR
    A[PDF de factura] --> B[PDF.js: texto y coordenadas]
    B --> C[Extractor multiformato: importe, kWh y fechas]
    C --> D{¿Datos consistentes?}
    D -->|Sí| E[Historial y deduplicación]
    D -->|No| F[Revisión manual]
    F --> E
    E --> G[Panel € y kWh]
    H[Gmail API solo lectura] -. despliegue privado .-> A
    I[OAuth 2.0 y renovación] -. despliegue privado .-> H
    J[Autenticador TOTP y cifrado] -. despliegue privado .-> E
```

| Capa | Tecnología |
|---|---|
| Interfaz | HTML, CSS, JavaScript ES modules, PWA |
| Extracción | PDF.js 4.10.38, heurísticas de etiquetas, reconstrucción espacial |
| Demo pública | LocalStorage, JSON y CSV sin cifrar |
| Integración privada | Gmail REST API, OAuth 2.0 Authorization Code + PKCE, refresh tokens exclusivamente en servidor |
| Servidor privado | Worker JavaScript, SQLite/D1, Web Crypto AES-GCM, TOTP, sesiones HttpOnly |
| Calidad | Node.js test runner, simulaciones OAuth, pruebas de seguridad y PDFs ficticios |

## Plantilla de despliegue privado (no habilitada en GitHub Pages)

La versión pública v1.0 incluye módulos de referencia de Gmail y seguridad en `backend/` y una interfaz para uso privado en `private-client/`. La integración privada añade:

- OAuth de Gmail de solo lectura y renovación automática con sesión activa; los tokens se mantienen en el servidor.
- Filtro por remitente exacto y asunto, verificado de nuevo antes de devolver cada PDF.
- Segundo factor TOTP, código de recuperación, limitación de intentos, bloqueo automático y revocación de sesiones.
- Cifrado AES-GCM del historial en el navegador y de las credenciales en la base de datos.

Cada persona debe desplegar su **propia instancia privada**, con su proveedor eléctrico, cliente OAuth, clave de cifrado y una capa de autenticación de servidor fiable. No es un servicio multiusuario ni una API pública lista para producción. La autorización de Google permite lectura del buzón: el filtro de la aplicación no reduce el alcance OAuth. Lee [la guía de integración privada](backend/README.md) antes de usar datos reales.

## Límites

- La extracción requiere PDF con texto; OCR de imágenes es una ampliación pendiente.
- Las gráficas agrupan por fecha de fin del periodo facturado o fecha de factura, no por el consumo horario real.
- No se realizan consultas con la aplicación cerrada. La renovación automática depende de que Google no revoque el permiso.
- Las exportaciones CSV/JSON no están cifradas y deben guardarse de forma segura.

## Créditos

PDF.js de Mozilla se incluye con su licencia Apache 2.0 en `docs/vendor/pdfjs/LICENSE`. Todos los PDF y datos de la demostración son sintéticos.
