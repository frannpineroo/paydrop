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

La app inicia en **modo real**, con una bienvenida para conectar wallet, crear
una propuesta o abrir un link recibido. La demo se abre sólo al elegir
«Explorar demo» y ofrece tres acuerdos de ejemplo. Su selector de rol permite
recorrer cliente, freelancer y árbitro; sólo sus datos persisten en localStorage.
«Restablecer datos de ejemplo» reinicia los acuerdos y sus plazos relativos.
Al conectar una wallet se cambia al modo real y se ocultan los contratos demo.
La demo no genera transacciones, firmas, hashes de transacción ni fondos reales.

## Integración con Paydrop

La interfaz consume exclusivamente la raíz de `paydrop-offchain`. El servidor
lee `deployments/<red>.json`, comprueba la red y deriva los scripts desde el
blueprint del paquete: si faltan o no coinciden, las operaciones quedan
inhabilitadas y la demo continúa disponible.

Al conectar una wallet se consultan los contratos y el Settings actual. El rol
se obtiene de la credencial de pago de la wallet y, para arbitraje, del panel de
Settings. Los títulos, pruebas y motivos se recuperan de la metadata 8463;
antes de aceptar se comprueba el hash de los términos. El link compartido del
contrato conserva la propuesta original en el fragmento para compararla con
las partes, montos, fechas y términos depositados.

Depósito, aceptación, retiro, entrega, aprobación, reclamo por plazo, disputa,
reparto por timeout, reembolso y cierre usan los builders del SDK. Se solicita
la firma CIP-30 y se envía el CBOR firmado mediante el proxy. La app no firma
por el usuario. Un envío no se presenta como confirmado: se vuelve a consultar
la cadena y se bloquean acciones repetidas mientras su UTxO no cambia.

Los contratos activos se consultan en cadena; los identificadores visitados se
recuerdan localmente por wallet y policy para volver a consultar contratos
cerrados. No hay backend, base de datos ni un índice global de acuerdos cerrados.
Los pagos de disputas no se deducen del estado `Resolved`; cuando su importe no
está disponible, el resumen de pagos remite a la actividad en vez de inventarlo.
ADA se muestra con seis decimales. El tUSD desplegado no tiene metadata de
decimales: se muestran unidades enteras y el formulario usa su policy real.

### Firmas de arbitraje

1. El árbitro financiador elige un quórum del panel actual y construye una
   resolución mediante `resolveUnsigned`, sin firmar automáticamente.
2. Revisa destinos, reparto y costo de red, agrega su firma y copia el paquete.
3. El siguiente árbitro importa el paquete en su navegador/wallet, lo revisa,
   agrega su firma y devuelve el paquete actualizado.
4. El financiador importa el paquete devuelto y envía cuando no falten firmas.

La importación conserva el mismo hash del cuerpo; comprueba UTxO, Settings,
redeemer, metadata, datum continuo, fondos restantes y pagos. Rechaza acciones
adicionales y paquetes externos que gasten UTxOs de la wallet que los recibe.
El financiador debe conservar su sesión de construcción mientras se recogen
las firmas. Si vence el rango de validez o cambia Settings/el UTxO, se debe
construir una nueva resolución. La demo no produce CBOR ni firmas.

Mesh React usa una dependencia transitiva `libsodium-wrappers-sumo` 0.7.x.
La publicación 0.7.16 importa un archivo ESM ausente; `overrides` fija sólo esa
rama en 0.7.15. Las dependencias 0.8.x de Mesh Core 2.0.1 no se modifican.

## Configuración

La app lee `CARDANO_NETWORK` e `INDEXER_URL` del `.env` raíz sin modificarlos.
La red por defecto si no hay valor es `preprod`. Si `INDEXER_URL` está vacío,
usa el proveedor público Demeter con `DEMETER_API_KEY`, guardada en
`frontend/.env.local`, `.env.local` raíz, `off-chain/.env.local` o en el entorno del servidor. Nunca usar
`NEXT_PUBLIC_` para claves. No se necesita mnemonic: las firmas pertenecen a la
wallet CIP-30 del usuario. Con un proveedor ausente la app sigue funcionando en
demo. `/api/chain/[...path]` admite consultas conocidas y operaciones de evaluación/envío
desde el mismo origen. No reenvía errores o cabeceras con la URL secreta de Demeter.

Wallets: Lace y Eternl mediante CIP-30. `networkId=0` no distingue preview de
preprod; el usuario debe elegir la red correcta también en la extensión. Con Lace,
cambiar la wallet activa no cambia la cuenta autorizada para el sitio: quitar el sitio
en Settings → Authorized DApps y volver a conectar.
La pausa sólo bloquea la creación. Las salidas existentes siguen disponibles.
La dirección de comisiones se copia al datum y no cambia en contratos existentes.
Con INDEXER_URL activo se requiere un despliegue devnet propio; nunca se reutiliza el de preprod.

## Comandos del componente

```sh
just -f frontend/Justfile build
just -f frontend/Justfile dev
just -f frontend/Justfile test    # sólo ejecutar cuando se solicite
just -f frontend/Justfile clean
```

Los targets `build` y `dev` preparan la dependencia local off-chain antes de
compilar o iniciar la app. La revisión del 10 de diciembre aprobó los 18 tests
del frontend y el build de producción. Incluyen propuesta, acciones,
metadata/hash, activo, quórum y entrada/salida de demo. El recorrido real en preprod
con Lace se validó el 11 de diciembre: ver la
[prueba con wallets reales](../docs/qa/2026-12-11-wallets-reales.md) y el
[registro de QA y pendientes](../docs/qa/2026-12-10-frontend.md).

Dirección visual: grafito `#1b1d20`, superficies carbón `#24272b`, bordes
`#3a3e44`, texto claro `#f0f1f2` y acento azul grisáceo `#b4c0c8` usado con
moderación. Tipografía base de 16 px, textos secundarios de 13–15 px, controles
más amplios y tarjetas de esquinas redondeadas de 24 px. Manrope para títulos y
montos; DM Sans para lectura y controles. Sidebar persistente en desktop,
navegación compacta en móvil, foco visible, modales nativos y movimiento reducido.
