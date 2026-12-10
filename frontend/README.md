# Paydrop frontend

Next.js App Router + MeshJS React. Desde la raíz:

```sh
just frontend
```

Disponible en `http://localhost:3200`. No abre el navegador automáticamente.
Requiere Node 22+ y `just`. El comando construye el paquete público off-chain
antes de iniciar la app. No ejecuta tests.

## Recorrido disponible

- `/`: contratos, búsqueda, filtros y resumen por activo, sin sumar monedas diferentes.
- `/new`: propuesta con hitos, montos en unidades enteras, fechas y revisión.
- `/p#...`: propuesta codificada en el fragmento del link; revisión y depósito simulado.
- `/c/[token]`: hitos, evidencia, actividad y acciones según rol, estado y plazo.
- `/arbiter`: disputas, reparto con comisiones y resolución simulada.

La app inicia en **modo demo**, con tres acuerdos de ejemplo. El selector de rol
permite recorrer cliente, freelancer y árbitro; el estado persiste en localStorage.
«Restablecer datos de ejemplo» reinicia los acuerdos y sus plazos relativos.
Al conectar una wallet se cambia al modo real y se ocultan los contratos demo.
La demo no genera transacciones, firmas, hashes de transacción ni fondos reales.

## Estado de integración

La tarea 9 se desarrolló en paralelo con las tareas 1–8. Los builders
`PaydropContract` aparecieron durante esta implementación, pero no hay un
despliegue de escrow disponible y la interfaz todavía no está enlazada a esos
builders. Por eso las consultas y operaciones reales, el depósito y la
exportación/importación de transacciones de arbitraje están bloqueados.
Los botones de demo no acreditan ejecución on-chain.

`/api/config` comprueba la disponibilidad del SDK sin exponer secretos.
`lib/provider.ts` ofrece lecturas Mesh mediante el proxy, y bloquea envíos.
Para completar la integración: conectar las vistas a los tipos, codecs y métodos
de la tarea 6 por la raíz del paquete `paydrop-offchain`; cargar el despliegue de
la tarea 8; usar `find/listFor/history` y Settings para estado/roles; verificar los
términos y su hash con la propuesta original antes de `Accept`; construir una
sola resolución y usar `partialTx/addWitnesses` para las cofirmas del panel.
La comparación actual de `/p` se limita a depósitos locales de la demo.

Mesh React usa una dependencia transitiva `libsodium-wrappers-sumo` 0.7.x.
La publicación 0.7.16 importa un archivo ESM ausente; `overrides` fija sólo esa
rama en 0.7.15. Las dependencias 0.8.x de Mesh Core 2.0.1 no se modifican.

## Configuración

La app lee `CARDANO_NETWORK` e `INDEXER_URL` del `.env` raíz sin modificarlos.
La red por defecto si no hay valor es `preprod`. Si `INDEXER_URL` está vacío,
usa el proveedor público Demeter con `DEMETER_API_KEY`, guardada en
`frontend/.env.local`, `.env.local` raíz o en el entorno del servidor. Nunca usar
`NEXT_PUBLIC_` para claves. No se necesita mnemonic: las firmas pertenecen a la
wallet CIP-30 del usuario. Con un proveedor ausente la app sigue funcionando en
demo. `/api/chain/[...path]` admite sólo consultas de lectura conocidas y no
reenvía errores o cabeceras que puedan contener la URL secreta de Demeter.

Wallets: Lace y Eternl mediante CIP-30. `networkId=0` no distingue preview de
preprod; el usuario debe elegir la red correcta también en la extensión.
No se considera a un usuario árbitro real sin verificar Settings.

## Comandos del componente

```sh
just -f frontend/Justfile build
just -f frontend/Justfile dev
just -f frontend/Justfile test    # sólo ejecutar cuando se solicite
just -f frontend/Justfile clean
```

Los targets `build` y `dev` preparan la dependencia local off-chain antes de
compilar o iniciar la app. Los tests de propuesta y de acciones están escritos,
pero no se ejecutaron durante la implementación.

Dirección visual: grafito `#1b1d20`, superficies carbón `#24272b`, bordes
`#3a3e44`, texto claro `#f0f1f2` y acento azul grisáceo `#b4c0c8` usado con
moderación. Tipografía base de 16 px, textos secundarios de 13–15 px, controles
más amplios y tarjetas de esquinas redondeadas de 24 px. Manrope para títulos y
montos; DM Sans para lectura y controles. Sidebar persistente en desktop,
navegación compacta en móvil, foco visible, modales nativos y movimiento reducido.
