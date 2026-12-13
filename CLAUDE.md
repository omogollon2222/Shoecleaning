# CLAUDE.md — Shoe Cleaning

Contexto para Claude Code. Colocar este archivo en la raíz del repo `omogollon2222/Shoecleaning` (rama `seguro`).

## Qué es
App web (PWA, HTML + JS puro, sin framework ni build) para **Shoe Cleaning**, lavandería de zapatos y accesorios en Ecuador. Registra pedidos y cobros, clientes, tarjeta de fidelidad, análisis de ventas y trabajo en equipo entre recepción y operaciones.

Principio de diseño: **muy sencilla e intuitiva**, pensada para tablet/celular (Safari y Chrome), con todas las funciones necesarias para mejorar las ventas. Interfaz en español.

## Dónde vive
| Qué | Dónde |
|---|---|
| Código | GitHub `omogollon2222/Shoecleaning` |
| Rama de producción | **`seguro`** → Hostinger (Avanzado → GIT → volver a implementar) |
| Producción | https://shoecleaning.consultecapps.com (`public_html/shoecleaning`) |
| Rama antigua | GitHub Pages: https://omogollon2222.github.io/Shoecleaning/ |
| Backend | Firebase proyecto **`shoe-cleaning-2ed47`** (plan Spark): Auth correo/contraseña + Firestore |

Flujo de despliegue: commit/push a `seguro` → en Hostinger, GIT → *Implementar*. No hay paso de build.

## Archivos
| Archivo | Función |
|---|---|
| `index.html` | Estructura de la app (sin scripts en línea, por la CSP) |
| `app.js` | Toda la lógica |
| `firebase-config.js` | `window.FIREBASE_CONFIG` (no es secreto; la seguridad está en las reglas) |
| `firestore.rules` | Reglas de seguridad — publicar a mano en la consola de Firebase tras cambiarlas |
| `.htaccess` | CSP, HTTPS forzado, HSTS, X-Frame-Options DENY, nosniff; bloquea descarga de `.htaccess` y `firestore.rules` |
| `manifest.json`, `sw.js`, `icon.svg` | Instalación como app y funcionamiento sin internet |

Si se agrega un script o dominio externo, actualizar la CSP de `.htaccess` o el navegador lo bloqueará. Al cambiar archivos cacheados, subir la versión de caché en `sw.js`.

## Cuentas
- **Administradores:** entran con su **correo real**. El primer administrador se registra con correo y crea su contraseña. Los siguientes se invitan en Ajustes → Agregar usuario → Administrador: se crea la cuenta con una clave al azar y Firebase envía el enlace para que creen la suya (`cloudInviteAdmin`). «¿Olvidaste tu contraseña?» en el inicio de sesión envía el enlace de recuperación (mismo mensaje exista o no el correo).
- **Recepción:** usuario + contraseña (correo interno `usuario@shoecleaning.app`, sin recuperación por correo).
- El perfil (`users/{uid}`) guarda `username` (para firmar pedidos; en administradores con correo es la parte antes de la @) y `email` opcional, validado en las reglas.

## Roles
- **Administrador:** Tablero en vivo (caja, por cobrar, etapas, cuello de botella, personal en línea, tiempos por etapa), pedidos, clientes, análisis (incl. asistencia y productividad), precios, usuarios (máx. 5 operadores), respaldo/restauración.
- **Recepción:** registrar pedidos y cobrar, fotos de recepción y entrega, entregas, buscar por N°, celular o nombre.
- **Operaciones: RETIRADO el 22-nov-2026.** Recepción y administración reciben, pasan a producción y marcan listo (pestaña **Taller**). Un perfil con rol `operaciones` no tiene acceso (reglas: `active()` exige rol admin o recepcion; la app lo saca con un aviso).

## v25 (13-dic-2026) — fotos en tablets Android de poca RAM
- **Cámara dentro de la app:** `openLiveCam()` (getUserMedia, hasta 1920x1080) con un `click` delegado en `document` que intercepta las `label` con `input[capture]`, entrega el `File` al input (`DataTransfer` + evento `change`) y así reutiliza todos los controladores existentes. Si falla (`liveCamBad`) o no hay soporte, se usa la cámara del sistema. Motivo: en la Redmi Pad 2 (4 GB) Android cerraba la app al abrir la cámara del sistema y la foto se perdía.
- **Borrador:** `keepDraft`/`restoreDraft` ahora en **localStorage** (`LS`, clave `sc_draft`, caduca a 60 min, solo del mismo usuario) y se guarda también en `visibilitychange`/`pagehide` de la vista Nuevo pedido.
- **Compresión:** `decodeFile` (createImageBitmap con `imageOrientation:"from-image"`; respaldo con `<img>`), `freeImg`, `tick()` entre codificaciones; `drawScaled` acepta ImageBitmap.
- Sin cambios en `firestore.rules`.

## v24 (3-dic-2026)
- **Editar pedido:** botón `data-edit` en la tarjeta (`ticketHTML`) y `#editOrd` en la ficha; `editSheet(id)` edita `name`, `phone` (+`phoneKey`) y `notes` y reutiliza `renderPhotoPanel` para agregar fotos que falten. `canEditOrder(o)`: administrador siempre; recepción solo si no está entregado. Reglas: rama nueva de recepción con `hasOnly(['name','phone','phoneKey','notes'])` (hay que publicarlas). Prueba en modo Tester: `pruebas/e2e` paso 5c4.
- Reglas v23: `expressFee < 100000`.

## v20 (29-nov-2026)
- **Express por producto:** casilla `data-exp="<key>"` al final de cada fila (Artículo, Cantidad, Precio, Express) en «Nuevo pedido»; marcada = todos los pares de ese producto (`draft.expressBy = {key:true}`; `calc()` deriva `expressBy` en conteos y `expressN`). Se guarda `items[].exp`, `expressFee`, `expressPairs`. Resumen en `#expsum`. La primera casilla pasa la entrega a hoy.
- **Costo en Ajustes:** `settings.expressFee` (por par, 0.01–100, por defecto 1), `expFee()`; campo `#s_ex`. Sin cambios en `firestore.rules` (el administrador ya escribe `config/settings`).
- e2e: 66 pasos (Chrome/Edge), 58 (Firefox).

## v17 (28-nov-2026)
- **Express por pares:** `draft.express` + `draft.expressN` (por defecto todos); `EXPRESS_FEE = 1` por par; campos `expressFee`, `expressPairs`. Express = entrega el mismo día (`expressLine`; al activarlo `draft.due = hoy`).
- **Comprobantes de transferencia:** colección `receipts` {id, ref (pedido o gasto), kind abono|saldo|gasto, num, data, at, by}; copia local en IndexedDB `sc_receipts` (sandbox: `sbx_sc_receipts`); `RECEIPT_DAYS = 90`; `purgeOldReceipts()` (admin, diario, nube) y `rPurgeLocal()` (cada equipo, al abrir). Orden: campo `proofs` (contador); gasto: campo `proof` (id). `compressReceipt` (1000 px, ≤70 KB).
- **Rol Tester:** clave `pruebas`, etiqueta "Tester"; oculto en "Personal hoy".
- **Recibo PDF:** `reciboPDF(o)` (MiniPDF con imágenes JPEG/DCT) + `shareRecibo`; fotos con `loadPhotosFull`.
- **Fidelidad por pares:** `settings.loyaltyPairs` (6); `loyalty()` suma pares; la lavada gratis descuenta el par más barato (`freeVal`). `loyaltyVisits`/`loyaltyPct` ya no se usan.
- **Consecutivos:** `numReport()` / `numPanelHTML()` (Ajustes), reintento en `takeNumber`, `assignPending(force)` avisa errores. Prueba de dos tablets: `pruebas/e2e/consec.mjs`.
- e2e: 60 pasos (`pruebas/e2e/e2e.mjs`), reglas 115.

## v16 (24-nov-2026)
- **Número de recibo:** consecutivo de uno en uno desde `config/settings.nextNumber` por transacción (`nextNumberTx`); NO hay bloques de 20 (eran la causa de los saltos y de los "CP…"). Sin internet el pedido se guarda con `num = <prefijo>PEND-XXXX` (`isPend`, se muestra "por asignar") y `assignPending()` le pone el consecutivo en orden al volver la conexión (regla: recepción puede cambiar solo `num` si el contador de settings avanza en la misma operación). `saveSettings()` ya no escribe `nextNumber` salvo que el admin lo cambie (`saveSettings(true)`). Admin: botón "Corregir N°" (`fixNumber`).
- **Cámara/galería:** dos inputs por par; el de cámara lleva `capture="environment"`. Borrador del pedido en `sessionStorage` (`keepDraft`/`restoreDraft`) por si la tablet mata la pestaña al abrir la cámara.
- **Express:** `EXPRESS_FEE = 1` por pedido, campo `expressFee` (se suma tras los descuentos). **Hora:** campo `dueTime` (HH:MM), obligatoria; `dueKey` ordena por fecha, express y hora.
- **Rol Pruebas** (`pruebas`): `SANDBOX` (sessionStorage `sc_sandbox`) usa claves `sbx_*` y `sbx_sc_photos`, `cloud=false`, datos de ejemplo (`enterSandbox`), WhatsApp `[PRUEBA]` sin número. Las reglas no lo incluyen en `active()`. Todo localStorage pasa por `LS` (prefija `sbx_` en pruebas).
- Pruebas e2e: `pruebas/e2e/e2e.mjs` (42 pasos), reglas 105.

## Cambios del 22 nov 2026 (v14)
- **Etapas:** `recibido → produccion → listo → entregado` (`FLOW`). Estados antiguos lavado/secado/esterilizacion se leen como `produccion` (`OLD_PROC` en `norm`); las reglas ya no dejan escribir campos de etapas antiguas.
- **Descuentos:** promoción del día (`settings.promos`, editables en Ajustes → Promociones; tipos `pct` y `nxm`, días, artículos, requisito) + descuento manual ≤ 15 % (`MANUAL_MAX`) sobre lo que queda tras la promoción. La fidelidad no se combina. Campos del pedido: `promoName`, `promoDisc`, `manualPct`, `manualDisc` (y `discount` = suma). Promociones de ejemplo en `DEFAULT_PROMOS`.
- **Sin internet:** `cloudWrite()` no espera al servidor (la escritura queda en la caché de Firestore, `CACHE_SIZE_UNLIMITED`, y se sube sola); numeración por bloques de 20 por equipo (`takeNumber`/`topUpBlock`, regla de settings permite +1..+20; `numEpoch` invalida bloques si el admin cambia el próximo N°); perfil guardado (`sc_me_<uid>`) para iniciar sin red; el service worker guarda la app y Firebase (cache-first para gstatic); `logout` no deja salir con escrituras pendientes.
- **Respaldo de fotos:** ZIP propio (`zipFiles`, sin compresión) con nombres `<N° ticket>_<etapa>_<n>_<artículo>.<ext>`; por pedido (ficha) y por fechas (Ajustes).
- **Registro de cambios:** `CAMBIOS.txt` (bloc de notas, bloqueado en el servidor). Agregar arriba cada cambio con su fecha.

## Fotos, gastos e inventario (revisión final 21 nov 2026)
- **Fotos:** una por cada par o artículo (unidades = cantidad de cada servicio, máx. 30 por etapa), en recepción y en entrega. Se pide cada foto y se avisa si falta, pero se puede seguir. Se guardan en dos tamaños: `photos/{id}` (máx. 720 px, ~30-70 KB) y `thumbs/{id}` (160 px, ~5 KB), en **WebP** (JPEG si el navegador no lo permite, p. ej. Safari). Las listas cargan solo miniaturas; la foto grande se baja al tocarla y se libera al cerrar. Campos `slot` ("clasicos:1") y `label` ("Zapatos clásicos 1"). Operaciones ve las miniaturas de recepción en la ficha del pedido.
- **Gastos** (`expenses`): tipos insumos, obligaciones, almuerzos, transporte, mantenimiento y otros. Admin y recepción registran; recepción solo del momento y ve las últimas 48 h; solo admin corrige/borra y ve el mes (gráfico por tipo, resultado = ventas − gastos, CSV). Operaciones no ve gastos.
- **Inventario** (`supplies` + `supplyMoves`): compra (suma, ligada a un gasto de insumos), uso (operaciones/recepción) y conteo (admin). El stock solo cambia junto con su movimiento (las reglas lo exigen) y nunca queda negativo. Aviso de insumos por acabarse en Gastos y en el Tablero.
- **Cierre de caja:** efectivo que debe haber = cobros en efectivo − gastos en efectivo; tabla de gastos en el PDF.
- **Resumen ejecutivo:** también en Entregas (recepción) sin datos del personal ni gastos; el del admin incluye gastos y resultado.
- **Seguridad añadida:** SRI en los scripts de Firebase (`FB_SRI`; si se cambia `FB_V` hay que recalcular los hashes), CSV sin fórmulas (inyección en Excel), `/docs` bloqueado en `.htaccess`.
- Firma en pantalla: "Engineered with pride by Consultecapps" (letra Great Vibes).

## Firestore
Colecciones: `users`, `config`, `orders`, `photos`, `presence`, `logins`.
- Fotos comprimidas en el cliente (~60 KB, ≤200 KB por regla, máx. 3 por etapa), guardadas en Firestore.
- N° de recibo asignado de forma atómica en la nube (dos estaciones nunca repiten).
- Ingresos (`logins`) visibles solo para el admin; presencia: cada uno escribe la suya.
- Funciona sin conexión y sincroniza al volver.

### Reglas (revisión 8 nov 2026, rama `revision-seguridad`) — no debilitar
- Cierran por defecto; regla final niega cualquier colección no prevista.
- `orders`: `id` del campo == id del documento; tipos validados con `orderTypesOk` (liviana: límite de 1000 operaciones por escritura; el admin al crear no la repite); solo admin cambia fecha y autor de creación; descuento manual ≤ 15 % del subtotal y descuento total ≤ subtotal.
- `photos`: se validan `id`, `orderId` y etapa.
- `users`: rol ∈ {admin, recepcion}; solo admin gestiona usuarios.
- `logins`: el rol no se puede falsificar.
- Revisión 8 nov: cada campo se valida por tipo (`orderTypesOk`); Operaciones solo toca etapas (no entrega ni cobra); Recepción no cambia montos ni deshace entregas; fotos solo `data:image`, <160 KB, sin campos extra, de un pedido existente.
- Pruebas en `pruebas/` (emulador, requiere Java). Correrlas antes de publicar reglas.

## Seguridad (auditoría 5 nov 2026)
- Todo lo que se pinta en HTML se escapa (nombres, notas, `id`). Mantener esa regla en cualquier código nuevo: nunca `innerHTML` con datos sin escapar.
- Fotos se validan antes de mostrarse.
- `norm()` y `normSettings()` en app.js limpian todo dato que llega (nube, respaldo, local): defensa aunque las reglas fallen.

## Datos personales (LOPDP)
- Al registrar: casilla obligatoria "Informé al cliente" (`avisoOk`) y opcional de promociones (`promoOk`). Solo se escribe "Te extrañamos" a quien aceptó.
- `privacidad.html` + `privacidad.js`: aviso de privacidad. Los datos del titular (razón social, RUC, dirección, correo, WhatsApp, vigencia, años de conservación) se editan en **Ajustes → Aviso de privacidad** y se guardan en `config/privacy` (lectura pública, escritura solo admin, campos validados). La página los lee por la API REST de Firestore y los pinta con `textContent`. Conservación recomendada: 2 años desde la última visita.
- Admin → Cliente → "Borrar datos personales": quita nombre, celular, notas y fotos; deja montos.
- Fotos: máx. 3 por etapa, se borran solas a los 60 días de entregado (`photoDays`), y al eliminar el pedido.
- Al cerrar sesión se borra la copia local (tablets compartidas).

## Pendientes
1. Probar con cada rol: crear pedido, avanzar etapa, entregar, subir foto.
2. Google Cloud → Credenciales → restringir la API key a `shoecleaning.consultecapps.com` (y `github.io` mientras se use).
3. Firebase Auth → política de contraseñas mínimo 8.
4. App Check cuando haya varios clientes; alerta de presupuesto si se pasa a Blaze.
5. La versión antigua (artefacto en Claude) no tiene las funciones nuevas; la oficial es este repo.
6. ~~Variante sin contraseñas~~ (reemplazada el 22-nov-2026 por el flujo de 3 etapas sin Operaciones).

## Hacia multi-cliente (SaaS con pago mensual)
Decisiones (8 nov 2026): una sola página y cada negocio entra con su **código de negocio** (no subdominios); **seguir en Spark** (fotos en Firestore, sin Storage); por ahora **2 clientes**.

Hoy la app es de **un solo negocio**: un segundo cliente en el mismo Firebase vería los datos del primero.

Arquitectura objetivo:
- Un solo código en Hostinger y un solo proyecto Firebase.
- Datos por negocio: `tenants/{negocio}/orders`, `/photos`, `/settings`…; `users/{uid}` con `tenantId` y `role`.
- `tenants/{negocio}`: nombre, plan, `paidUntil`, máx. usuarios, estado.
- Reglas: cada usuario solo lee/escribe su tenant; si `paidUntil` venció → solo lectura.
- Rol **dueño de la plataforma** con panel: crear negocio, ver vencimientos, "+1 mes", suspender.
- Registro: página de venta → "Prueba 14 días" → crea negocio + administrador.
- Migración: script que mueva los datos actuales a `tenants/shoecleaning/...`.

Cobro (Ecuador): Fase 1 link PayPhone o transferencia + botón "+1 mes" manual. Fase 2 Kushki (suscripciones + webhook a PHP en Hostinger o Cloud Functions que actualiza `paidUntil`). Stripe no acepta directamente empresas ecuatorianas.

Costos: Spark es compartido (50 000 lecturas / 20 000 escrituras al día, 1 GB). Para multi-cliente: cargar solo pedidos activos, mover fotos a Storage, pasar a Blaze con alerta.

Legal: factura electrónica SRI, términos y condiciones, política de privacidad (LOPDP).

El modo local (sin Firebase) no se vende.

## Cómo trabajar aquí
- Mantener HTML/JS sin dependencias ni build salvo que se pida.
- Textos de la interfaz en español, botones grandes, pocos pasos.
- Cambios en `firestore.rules` → avisar que hay que publicarlas en la consola de Firebase.
- Antes de dar algo por terminado, probar el flujo con los tres roles.
