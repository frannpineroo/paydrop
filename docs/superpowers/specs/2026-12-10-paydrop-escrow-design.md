# Paydrop: diseño del escrow por hitos

Fecha: 2026-12-10 · Autor: Francisco Piñero (solo) · Hackathon: Cardano DevX Hackathon 2026

## 1. Intención

Paydrop permite que un freelancer (en particular de LATAM) cobre de forma segura a un cliente del exterior sin intermediarios caros. El cliente deposita el pago del proyecto dividido en hitos en un contrato de Cardano. Cada hito se libera al freelancer cuando el cliente aprueba, o solo si el cliente no responde a tiempo. Si hay desacuerdo, un panel de árbitros de Paydrop decide el reparto.

Por qué: hoy las plataformas cobran 10–20% y retienen fondos días; sin plataforma, alguien tiene que confiar en el otro. Paydrop reemplaza esa confianza por reglas on-chain y cobra 1–2%.

Contexto de entrega: hackathon con cierre el **13 dic 18:00 UTC** (15:00 ART). Criterios: ejecución técnica, innovación, completitud, seguridad, uso de `cardano-init` + ContractsLibrary. Una persona.

## 2. Objetivos, no-objetivos, anti-objetivos

**Objetivos**
- Contrato on-chain de escrow por hitos con: depósito, entrega, aprobación, liberación por timeout, disputa, resolución por árbitros, reembolso por incumplimiento, cierre.
- Uso real de ContractsLibrary: Settings (configuración del protocolo) y `smart_wallet/checks.signed_m_of_n` (firmas de árbitros).
- Registro permanente de términos, pruebas de entrega y motivos de disputa vía metadata.
- Deploy en preprod, frontend que corre con un comando, `just build` y `just test` verdes con tests de devnet.

**No-objetivos (afuera)**
- Marketplace, perfiles, búsqueda, chat, reputación, notificaciones.
- Backend o base de datos propia.
- Vesting de los pagos liberados (queda como extra si sobra tiempo).
- Stablecoins reales (no están en preprod): se usa un token de prueba.

**Anti-objetivos (fracaso aunque funcione)**
- Que fondos puedan quedar atrapados: cada hito debe tener siempre una salida posible para alguien.
- Que Paydrop (admin) pueda tomar fondos de un contrato fuera del rol de árbitro.
- Que la pausa del protocolo bloquee salidas: la pausa solo frena la creación de contratos nuevos.

## 3. Restricciones

- Proyecto generado por `cardano-init` con `--contracts-library`: Aiken v1.1.24 (Plutus V3, stdlib v4), MeshJS 2.0.1, `@contracts-library/meshjs` 0.2.0, `contracts-library-aiken` v0.1.0 (pre-release, sin auditar). Versiones Aiken/npm de contracts-library se mueven juntas.
- Reglas de `AGENTS.md`: `blueprint/plutus.json` es el único contrato entre on-chain y off-chain; `.env` es la única conexión; cada componente tiene `build`/`test`/`clean`; reemplazar el ejemplo de gift card, no acumular; actualizar `spec/` junto con los validators.
- El validator de Settings no se compila en este proyecto: viene en el paquete MeshJS de contracts-library.
- Requisitos del repo para el hackathon: validators en preprod con direcciones y policy IDs en el README, `.env.example`, frontend con un comando, README con equipo y resumen, pitch PDF en el commit final si no se sigue a la fase 2.

## 4. Enfoques considerados

- **A. Una UTxO por contrato con todos los hitos (elegido).** Estado y fondos en un solo lugar, identificado por un token único (thread token). Cada acción consume la UTxO y la recrea con el estado actualizado. Simple de razonar y de auditar; las acciones simultáneas sobre el mismo contrato chocan, irrelevante con dos partes.
- **B. Una UTxO por hito.** Lógica por hito más simple, pero más min-ADA inmovilizado y hay que probar coherencia entre UTxOs del mismo acuerdo: más superficie de ataque.
- **C. Smart wallet de ContractsLibrary como contenedor.** Sumaría en el criterio de herramientas, pero está en progreso y diseñado para tesorerías; forzarlo agrega riesgo. Se usa solo su chequeo de firmas m-de-n.

Elegido por Francisco: **A**, más Settings y `signed_m_of_n` de ContractsLibrary.

## 5. Diseño decidido

### 5.1 Actores
- **Cliente**: deposita, aprueba, disputa, pide reembolso, cierra.
- **Freelancer**: crea la propuesta (off-chain, link), marca entregas, reclama por timeout.
- **Panel de árbitros de Paydrop**: m-de-n claves definidas en Settings; resuelve disputas.
- **Admin de Paydrop**: dueño de Settings (comisión, dirección de cobro, panel, pausa).

### 5.2 Flujo de producto
1. El freelancer arma la propuesta en la app (cliente, moneda, hitos con título, monto y fecha límite de entrega, y un período de revisión para todo el contrato) y genera un link. La propuesta viaja codificada en el link; no hay backend.
2. El cliente abre el link, conecta su wallet y firma la transacción de creación: deposita la suma de los hitos y se acuña el thread token.
2b. El freelancer revisa que lo depositado coincida con su propuesta y firma `Accept`. Hasta entonces no puede entregar, y el cliente puede retirar todo con `Withdraw`.
3. Por hito: el freelancer marca "entregado" (con prueba en metadata) antes de la fecha límite; el cliente aprueba o disputa dentro del período de revisión; si no hace nada, el freelancer reclama el pago al vencer el período.
4. Si el freelancer no entrega antes de la fecha límite, el cliente recupera ese hito.
5. En disputa, los árbitros firman un reparto del monto del hito entre freelancer y cliente. Si no resuelven dentro del plazo de disputa (14 días por defecto), cualquiera de las partes ejecuta la salida de emergencia: 50/50.
6. Con todos los hitos terminados, el cliente cierra el contrato: se quema el token y vuelve el min-ADA.

### 5.3 Settings de Paydrop (ContractsLibrary)
Se reemplaza `ProtocolSettings { pause_protocol }` por la configuración de Paydrop, leída como reference input con `protocol_settings.read`:
- `pause_protocol: Bool`: solo bloquea la creación.
- `fee_bps: Int`: comisión sobre cada pago al freelancer (ej. 150 = 1,5%).
- `dispute_fee_bps: Int`: comisión adicional sobre el monto de un hito en disputa.
- `fee_address: Address`: adonde va la comisión.
- `arbiters: List<VerificationKeyHash>` y `arbiter_threshold: Int`.
- `dispute_timeout: Int` (ms): plazo para que los árbitros resuelvan (14 días por defecto).

El Settings tipado que despliega el proyecto exige que `current` sea un registro de un solo campo (`Constr(0,[_])`). Por eso todo va envuelto: `ProtocolSettings { config: PaydropConfig }`, con los campos de arriba dentro de `PaydropConfig`. *(Decisión mía, tras revisar el código de la librería.)*

Firmas de árbitros: `signed_m_of_n` de la librería exige que el Settings contenga exactamente un `WalletConfig { members, threshold }`, incompatible con un solo Settings que además guarda la comisión. Se usa la función pura `members_signed(arbiters, arbiter_threshold, extra_signatories)` del mismo módulo `smart_wallet/checks` sobre los campos de Paydrop: un solo Settings, un solo deploy, misma lógica m-de-n auditada por la librería. *(Decisión mía.)*

### 5.4 Validator `escrow` (multi-propósito, un script hash)
Parámetros: `settings_policy`, `settings_token_name`. El propósito `mint` controla el thread token (policy = hash del script); el propósito `spend` controla las transiciones.

**Datum `EscrowDatum`**
- `client: Address`, `freelancer: Address` (credencial de pago por clave; la firma requerida es esa clave).
- `asset: (PolicyId, AssetName)`: moneda del contrato (vacío = ADA).
- `terms_hash: ByteArray`: blake2b-256 de los términos completos publicados en metadata.
- `fee_bps: Int`, `dispute_fee_bps: Int`, `fee_address: Address`, `dispute_timeout: Int`: copiados de Settings al crear; no cambian durante el contrato.
- `accepted: Bool`: `False` al crear; pasa a `True` con `Accept`.
- `review_period: Int` (ms), único para todo el contrato. *(Decisión mía: un solo plazo es más simple de entender para el cliente y de validar.)*
- `milestones: List<Milestone>` con `Milestone { amount: Int, deadline: Int, status: Status }`.
- `Status = Pending | Delivered { at: Int } | Disputed { at: Int } | Paid | Refunded | Resolved`.

**Creación (mint, redeemer `Create { seed: OutputReference }`)**
- La transacción gasta `seed`; nombre del token = hash de `seed`; se acuña exactamente 1.
- Exactamente una salida a la dirección del script con el token y un `EscrowDatum` válido: al menos un hito, todos `Pending`, montos > 0, deadlines posteriores al fin del rango de validez, `fee_bps`/`dispute_fee_bps`/`fee_address`/`dispute_timeout` iguales a Settings (con `fee_bps` y `dispute_fee_bps` en 0..10000 y `dispute_timeout > 0`), `accepted = False`, `client != freelancer`.
- La salida contiene la suma de los montos en `asset` (más min-ADA).
- Firma el cliente. Settings no está en pausa.

**Transiciones (spend, redeemer con índice de hito `i`)**

| Redeemer | Firma | Estado previo | Condición de tiempo | Efecto |
|---|---|---|---|---|
| `Accept` | freelancer | contrato con `accepted = False` | — | `accepted = True` |
| `Withdraw` | cliente | contrato con `accepted = False` | — | devuelve todo al cliente y quema el token; sin salida continua |
| `Deliver(i)` | freelancer | `Pending` y `accepted = True` | fin del rango ≤ `deadline` | `Delivered { at = fin del rango }` |
| `Approve(i)` | cliente | `Delivered` | — | paga al freelancer `amount − fee`, comisión a `fee_address`; `Paid` |
| `ClaimTimeout(i)` | freelancer | `Delivered { at }` | inicio del rango > `at + review_period` | igual que `Approve` |
| `Dispute(i)` | cliente | `Delivered { at }` | fin del rango ≤ `at + review_period` | `Disputed { at = fin del rango }` |
| `Resolve(i, to_freelancer)` | m-de-n árbitros (Settings) | `Disputed` | — | se descuenta `dispute_fee`; del resto, `to_freelancer` (menos `fee`) al freelancer y lo demás al cliente; `Resolved` |
| `DisputeTimeout(i)` | cliente o freelancer | `Disputed { at }` | inicio del rango > `at + dispute_timeout` | sin comisión de arbitraje: `floor(amount/2)` (menos `fee`) al freelancer, el resto al cliente; `Resolved` |
| `Refund(i)` | cliente | `Pending` | inicio del rango > `deadline` | `amount` al cliente; `Refunded` |
| `Close` | cliente | todos en `Paid`/`Refunded`/`Resolved` | — | quema el token; sin salida continua |

Reglas comunes a toda transición que no sea `Close` ni `Withdraw`:
- Exactamente una entrada del script en la transacción (evita doble satisfacción entre contratos).
- Exactamente una salida continua a la misma dirección, con el thread token, datum idéntico salvo el `status` del hito `i`, y valor = entrada − lo pagado en esa transición.
- Los pagos se verifican por salidas a la dirección exacta del destinatario con al menos el monto esperado.
- `0 ≤ to_freelancer ≤ amount − dispute_fee`.

### 5.5 Metadata (registro, no validado por el contrato)
Una etiqueta propia de Paydrop:
- Creación: términos completos (títulos y descripciones de hitos); el contrato guarda su hash.
- `Deliver`: link o descripción de la prueba de entrega.
- `Dispute`: motivo del cliente.
- `Resolve`: justificación breve de los árbitros.

### 5.6 Off-chain (MeshJS, `off-chain/`)
- Se reemplaza `GiftCardContract` por `PaydropContract` con una función por transición, y consultas: contratos por dirección de cliente/freelancer, estado decodificado, historial con metadata.
- Settings: `launchSettings` y propuesta/aplicación con la configuración de Paydrop.
- Token de prueba "tUSD" acuñado con un native script del admin para demos en preprod y devnet.
- CLI ampliada con los comandos del flujo y un comando de deploy a preprod que deja `settings.preprod.json` y las direcciones para el README.
- Red por defecto `preprod`; clave de Demeter en `.env.local` (ignorado por git); `.env.example` documentado.

### 5.7 Frontend (`frontend/`, Next.js + MeshJS React)
- Importa la raíz del paquete off-chain (la vía prevista por el scaffold para frontends) y usa wallets CIP-30.
- Vistas: nueva propuesta → link; aceptar y depositar; panel del contrato (estado por hito y acciones según tu rol); mis contratos; vista de árbitros con disputas abiertas.
- Rol según la wallet conectada; sin login.
- Un comando: `just frontend`.

### 5.8 Tests
- Aiken: tests unitarios por redeemer, casos positivos y negativos (firma faltante, tiempo fuera de rango, estado incorrecto, valor robado en la salida continua, dos entradas del script, pausa en creación, reparto inválido).
- Off-chain: unitarios de construcción y decodificación de datum.
- Integración en devnet: flujo completo de 3 hitos cubriendo aprobación, timeout, disputa+resolución y reembolso.

## 6. Decisiones mías (corregibles)
- Comisión descontada de cada pago al freelancer; los reembolsos al cliente no pagan comisión.
- Comisiones copiadas al datum al crear: Paydrop no puede subirlas en contratos ya creados.
- El panel de árbitros sí se lee de Settings en el momento de resolver: un cambio de panel aplica a disputas abiertas.
- Solo el cliente puede disputar; el freelancer se protege con el timeout.
- En la salida de emergencia de una disputa, la mitad del freelancer paga la comisión normal; no se cobra comisión de arbitraje.
- Antes de `Accept`, el cliente puede hacer `Withdraw` en cualquier momento.

## 6b. Decisiones de Francisco
- Panel de árbitros de Paydrop (no árbitro elegido por las partes).
- Sin marketplace: Paydrop es la capa de pago y confianza.
- Disputa sin resolver: salida de emergencia 50/50 tras el plazo de disputa.
- Aceptación on-chain del freelancer (`Accept`) antes de poder entregar.
- `Delivered.at` usa el fin del rango de validez: puede darle unos minutos extra al cliente, nunca menos.
- Sin cancelación mutua anticipada en la primera versión.

## 7. Queda para quien construye
- Nombres exactos de tipos y módulos Aiken, organización de archivos y helpers de test.
- Codificación de la propuesta en el link y forma exacta de la metadata.
- Estilos y diseño visual del frontend.
- Orden de trabajo, siempre que haya algo entregable y verde antes del cierre.
