# Guía de inicio de Mi Energía App v1.0

Esta guía está pensada para personas que no saben programar. No necesitas instalar una aplicación desde una tienda, ni contratar ChatGPT, ni tener una clave de inteligencia artificial para probar Mi Energía.

## 1. Antes de empezar: ¿qué versión necesito?

| Quiero… | ¿Qué debo hacer? | ¿Necesito Gmail? |
|---|---|---|
| Ver cómo funciona la aplicación | Abrir la demostración web cuando esté publicada, o ejecutarla en mi PC (apartado 2). | No |
| Introducir facturas PDF manualmente | Usar la demostración en mi propio navegador (apartado 3). | No |
| Tener un icono en el móvil | Abrir una dirección web HTTPS de la demo publicada o de una instancia privada (apartado 4). | No |
| Que se descarguen mis facturas de Gmail automáticamente | Montar una instancia privada propia con ayuda técnica (apartado 6). | Sí |

**El repositorio de GitHub no es la aplicación abierta en el navegador.** Es donde se encuentra el código. La web de demostración necesita que el propietario habilite GitHub Pages; si todavía no lo ha hecho, utiliza la opción local para ordenador. No descargues ningún APK ni busques Mi Energía en la App Store.

**La demo y la versión privada son diferentes.** La demo no puede acceder a tu correo, no pide contraseña y su historial no está cifrado. En ella puedes probar los PDF ficticios sin utilizar datos personales. La conexión automática con Gmail, el autenticador y el cifrado exigen la infraestructura privada descrita en la [guía avanzada](backend/README.md).

## 2. Ejecutar la demo en tu ordenador (Windows, macOS o Linux)

### Paso 1. Descargar Node.js

Node.js es el programa que permite iniciar la web desde tu ordenador.

1. Abre [la web oficial de Node.js](https://nodejs.org/en/download/).
2. Selecciona la versión **24 LTS**, recomendada para este proyecto, y el instalador adecuado a tu sistema (por ejemplo, MSI en Windows o PKG en macOS). Normalmente se incluye npm, el gestor de dependencias.
3. Ejecuta el instalador y conserva las opciones por defecto. Si una ventana de terminal estaba abierta, ciérrala y vuelve a abrirla.

### Paso 2. Descargar Mi Energía

1. Entra en [el repositorio del proyecto](https://github.com/PDengra/Mi-Energia-App).
2. Pulsa **Code** (botón verde) → **Download ZIP**.
3. Abre tu carpeta Descargas, localiza el ZIP y extrae todos los archivos. No ejecutes la aplicación desde dentro del ZIP.
4. Abre la carpeta extraída que contiene los archivos `package.json`, `README.md` y la carpeta `docs`. Este es el directorio principal del proyecto; no debes entrar en `docs` para ejecutar los comandos.

### Paso 3. Abrir la consola en la carpeta correcta

**Windows:** abre la carpeta principal con el Explorador de archivos. Pulsa en su barra de direcciones, escribe `cmd` y pulsa Intro. Aparecerá la consola (Símbolo del sistema) situada en esa carpeta. No hace falta abrirla como administrador.

**macOS:** abre Terminal, escribe `cd ` (con un espacio al final), arrastra la carpeta principal del proyecto sobre la ventana de Terminal y pulsa Intro.

**Linux:** abre la carpeta en tu gestor de archivos y elige «Abrir en terminal» si está disponible.

En la consola, ejecuta las siguientes órdenes, una de cada vez, pulsando Intro después de cada una:

```bash
node -v
npm -v
```

Deben aparecer dos números de versión. Si Node.js no se reconoce, revisa el paso 1 antes de continuar.

### Paso 4. Instalar las dependencias e iniciar la aplicación

En la misma consola, escribe:

```bash
npm ci
```

La primera instalación descarga los componentes necesarios (incluido PDF.js). Espera a que termine. Después escribe:

```bash
npm run dev
```

Cuando aparezca `Demo: http://127.0.0.1:8080`, abre [http://127.0.0.1:8080](http://127.0.0.1:8080) en Chrome, Edge, Firefox o Safari.

**Importante:** mantén abierta la consola mientras uses la aplicación. Esta dirección solo es accesible desde ese ordenador; no sirve para abrirla en tu móvil. No abras directamente el archivo `index.html`, porque no cargaría todos sus componentes de forma fiable.

### Paso 5. Cerrar y volver a abrir otro día

Para cerrar la demo, pulsa Ctrl+C en la consola. Para volver a abrirla, repite el paso 3 y ejecuta `npm run dev`. No necesitas instalar las dependencias cada vez. Si actualizas los archivos del proyecto, vuelve a ejecutar `npm ci`.

## 3. Usar la demo: tu primera factura

1. Al abrir la app por primera vez, aparece un ejemplo con datos inventados. Puedes alternar entre **€** (importe de la factura) y **kWh** (consumo eléctrico), y elegir el año.
2. Pulsa **Probar PDF** o entra en **Facturas**. Así sales de los datos de ejemplo y pasas a tu historial de importaciones.
3. Opcionalmente, escribe el nombre de la compañía en «Compañía de estos PDF».
4. Pulsa **Importar PDF** y elige uno de estos documentos incluidos en el proyecto, dentro de `docs/examples/`:

| Documento ficticio | Resultado esperado |
|---|---|
| `factura-demo.pdf` | 66,31 € y 240,50 kWh |
| `factura-demo-resumen.pdf` | 57,36 € y 178,25 kWh; 14 feb–15 mar de 2026 |
| `factura-demo-tabla.pdf` | 73,49 € y 246,80 kWh; 1–31 may de 2026 |
| `factura-demo-revision.pdf` | 44,00 €; consumo pendiente de revisar |

5. Comprueba los campos que aparecen en la lista de facturas. Si algo no coincide con el documento, pulsa **Revisar / editar**; introduce los datos correctos y guarda.
6. Vuelve a **Resumen**. Los importes y consumos que se han podido leer se incorporan a las gráficas.
7. Si importas exactamente el mismo fichero otra vez, se detectará como duplicado.

Puedes importar tus propios PDF de texto, pero no todos los proveedores usan las mismas etiquetas o diseños. Las facturas escaneadas como fotografías pueden necesitar introducir los datos manualmente. El límite de lectura es de 20 MB y 60 páginas por PDF. Si una factura queda pendiente, comprueba los datos contra el original. No hace falta contratar una API de IA para leer estos PDF.

### Guardar tus datos y cambiarlos de dispositivo

- **Facturas → Exportar CSV** genera una tabla que puedes abrir en Excel u otras hojas de cálculo.
- **Ajustes → Exportar copia** genera un archivo JSON, que sirve para recuperar el historial. En otro navegador utiliza **Ajustes → Importar copia**.
- La demo guarda únicamente los campos extraídos y no conserva el PDF original. El historial y los archivos exportados **no están cifrados**. No uses datos sensibles en un dispositivo compartido.
- Los datos no se sincronizan entre móviles y ordenadores, ni necesariamente entre Safari y una web app instalada. Al borrar los datos del navegador o eliminar una web app podrías perder el historial. Guarda una copia antes. Cambiar de proveedor u origen web no traslada las facturas automáticamente.

## 4. Instalar el icono en el móvil

Necesitas una **dirección web HTTPS accesible desde el móvil** (una demo publicada o tu instancia privada). El enlace al repositorio de GitHub y `http://127.0.0.1:8080` no son esa dirección.

**iPhone (Safari)**

1. Abre la dirección de la app en Safari.
2. Pulsa Compartir (puede estar dentro del menú de página).
3. Elige **Añadir a pantalla de inicio**. Activa «Abrir como app web» si aparece, y pulsa Añadir.
4. En Inicio encontrarás su icono. [Guía oficial de Apple](https://support.apple.com/es-es/guide/iphone/iphea86e5236/ios).

**Android (Chrome)**

1. Abre la dirección de la app en Chrome.
2. Pulsa el menú de tres puntos.
3. Elige «Instalar aplicación» o «Añadir a pantalla de inicio» (el nombre varía según el navegador) y confirma.
4. [Guía oficial de Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=es).

En PC también puedes usar la web en el navegador. Si tu navegador ofrece un botón para instalar la app, puedes usarlo. La instalación como icono no añade por sí sola la sincronización de Gmail.

## 5. Publicar una copia de la demo en GitHub Pages (opcional)

Este paso es para el propietario del repositorio o para quien haya creado una copia propia (fork). Si solo quieres probarla, no lo necesitas.

1. Inicia sesión en GitHub y abre tu repositorio de Mi Energía. Si no eres propietario, crea un **Fork** y sigue los pasos en tu copia.
2. Abre **Settings** → **Pages**. En **Build and deployment**, elige **GitHub Actions** como origen.
3. Ve a **Actions**, activa los workflows si GitHub lo solicita y selecciona **Demo Mi Energía**.
4. Pulsa **Run workflow**, selecciona la rama `main` y confirma.
5. Espera al resultado correcto (marca verde). En Settings → Pages encontrarás la dirección web publicada.
6. Abre esa dirección para verificar que se muestra «Demo de portfolio · v1.0» y «Demo pública». Ábrela también desde un teléfono y prueba un PDF ficticio.

Este proceso publica únicamente la demo de la carpeta `docs/`. No subas facturas o credenciales reales, no pongas `dist-private/` en GitHub Pages y nunca publiques el servidor privado allí.

Documentación oficial: [configurar GitHub Pages](https://docs.github.com/es/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) y [ejecutar workflows](https://docs.github.com/es/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).

## 6. ¿Quiero que la app entre en mi Gmail?

La **demo no tiene esa función**. La versión privada disponible como plantilla en el repositorio requiere una instalación avanzada, individual y con acceso protegido. No basta con copiar un Client ID ni pulsar un botón.

Necesitas un alojamiento HTTPS privado, una base de datos D1/SQLite, un sistema de autenticación de servidor, un cliente OAuth de Google de tu propiedad y una clave de cifrado de servidor. Si no estás familiarizado con estos conceptos, solicita ayuda a alguien cualificado. No uses la cuenta de Gmail del autor de este proyecto ni compartas ninguna credencial.

La [guía avanzada de configuración privada](backend/README.md) explica los requisitos y la conexión paso a paso. La app solo busca facturas cuando se abre y está desbloqueada, si sigue autorizada. No revisa el correo con la app cerrada. Aunque la aplicación filtra remitente, asunto y PDF, el alcance `gmail.readonly` de Google permite técnicamente leer el buzón; concede el permiso solo a tu propia instancia de confianza. Puedes revocar el permiso en [Conexiones de tu cuenta de Google](https://myaccount.google.com/connections).

## 7. Problemas frecuentes

| Problema | Qué hacer |
|---|---|
| «node» o «npm» no se reconoce | Instala Node.js 24 LTS y vuelve a abrir la consola. |
| Error `ENOENT` / no se encuentra package.json | Abre la consola en la carpeta donde está ese archivo, no en la carpeta Descargas ni en `docs`. |
| Windows indica que npm.ps1 está bloqueado | Usa el Símbolo del sistema (cmd) descrito en el paso 3. No cambies las políticas de seguridad. |
| No aparece la web | Comprueba que `npm run dev` sigue ejecutándose y abre la dirección exacta en el navegador. |
| Puerto 8080 ocupado (`EADDRINUSE`) | Cierra otra ejecución de Mi Energía si la tienes abierta y vuelve a iniciar. No cierres servicios desconocidos. |
| No se puede descargar una dependencia | Comprueba tu conexión a Internet y vuelve a ejecutar `npm ci`. |
| Las cifras no aparecen | Sal del ejemplo y revisa la factura importada; comprueba que tiene texto seleccionable. |
| No aparece el botón Gmail | Estás en la demo. La integración de Gmail requiere una instancia privada. |
| GitHub Pages muestra 404 | Comprueba si el propietario ha publicado la demo y si el workflow terminó correctamente. |
| No aparece el icono de instalación | Usa Safari en iOS o Chrome en Android y verifica que estás en la dirección HTTPS de la web. |

Si necesitas informar de un error, indica sistema operativo, navegador, versión de la app, pasos y mensaje observado. Usa un PDF ficticio o anonimizado. Nunca adjuntes credenciales, correos, direcciones, CUPS, NIF ni facturas reales en una incidencia pública.
