# Prueba con wallets reales en preprod — 11 de diciembre de 2026

Base: `main` (`93609d9`) más los arreglos de la rama `fix/lace-real-wallet-qa`.
Entorno: frontend local (`just frontend`, http://localhost:3200), preprod vía Demeter,
Brave con la extensión Lace (dos wallets: cliente y freelancer), árbitro 1 de 1 con la
clave del administrador.

## Recorrido ejecutado

Contrato `cc502f92…00e0`, 2 hitos de 100 tUSD, revisión de 1 día. Todas las firmas de
cliente y freelancer se hicieron en Lace; la resolución, por CLI (`just resolve`).

| Paso | Firma | Transacción | Resultado |
|---|---|---|---|
| Depósito 200 tUSD | Cliente | `674e8fce…` | ✅ al segundo intento |
| Aceptación | Freelancer | `4307b298…` | ✅ |
| Entrega hito 1 | Freelancer | `597c88cf…` | ✅ al segundo intento |
| Aprobación hito 1 | Cliente | `e9ebfb28…` | ✅ 99 al freelancer, 1 comisión |
| Entrega hito 2 | Freelancer | `e24c1759…` | ✅ |
| Disputa hito 2 | Cliente | `89a8a249…` | ✅ |
| Resolución (60 al freelancer) | Árbitro, CLI | `6c6ef916…` | ✅ 60 / 37 cliente / 3 comisión de disputa |
| Cierre | Cliente | `1f3dbbb8…` | ✅ al segundo intento; token quemado, 5 tADA devueltos |

Balance: 200 tUSD = 159 freelancer + 37 cliente + 4 comisiones. El reparto de la
resolución coincide con `spec/paydrop.md` (`Resolve`).

## Problemas encontrados y estado

1. **Lace: identidad incorrecta.** Mesh toma la primera dirección no usada y la sesión
   exigía la dirección de cambio; con Lace la app bloqueaba todo ("Cambió la cuenta de la
   wallet"). Arreglado: identidad = dirección de cambio, partes comparadas por key hash
   (`02d6ffb`, `7ba9144` para `disputeTimeout` y `listFor` off-chain).
2. **UTxOs ya gastados.** Lace siguió listando UTxOs gastados entre 1 y 7 minutos después
   de confirmada la transacción; el nodo rechazó con `BadInputsUTxO` 3 de 8 envíos.
   Arreglado: antes de pedir la firma se verifica `consumed_by_tx` de entradas y colateral;
   si hay datos viejos se espera y se reconstruye (hasta 90 s) (`450e2ab`). Pendiente de
   validar con Lace real.
3. **Errores de envío sin motivo.** El proxy ahora registra en el servidor el cuerpo del
   rechazo (no se reenvía al navegador) (`02d6ffb`).
4. **Se perdía la conexión al recargar.** Arreglado con persistencia de Mesh (`0850f38`).
5. **Aviso de error viejo en el diálogo** tras un reintento exitoso. Arreglado (`0850f38`).
6. **Cambiar de wallet en Lace** no cambia la cuenta que recibe el sitio: hay que quitar
   `localhost:3200` en Settings → Authorized DApps y volver a conectar. Es comportamiento
   de Lace; no se cambió la app.
7. **Redondeo de comisiones**: con un activo sin decimales, 1,5 % de 100 da 1 (redondeo
   hacia abajo). Comportamiento esperado, a tener en cuenta en montos chicos.

El primer rechazo del depósito ocurrió antes de registrar el motivo; no se repitió.

## Sigue pendiente

- Repetir un recorrido corto en Lace para confirmar los arreglos 2 y 4 con wallet real.
- Reclamo por plazo, reembolso y `DisputeTimeout` con firmas reales (necesitan plazos
  vencidos). Cubiertos en devnet por `contract.integration.test.ts`.
- Panel de árbitros 2 de 3 en preprod.
