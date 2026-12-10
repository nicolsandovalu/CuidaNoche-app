# Protocolo BLE de CuidaNoche

> **Este protocolo es un contrato entre firmware y app. No se modifica sin aviso explícito del responsable del proyecto.**

## 1. Hardware de referencia

| Elemento | Pin (ESP32 DevKit V1, 30 pines) | Notas |
|---|---|---|
| Sensor de luz digital (DO) | D33 | `1` = oscuro, `0` = hay luz |
| LED rojo (con resistencia) | D19 | Indicador de estado |
| Módulo relé 5 V, canal 1 | D18 | Activo en LOW (configurable); enciende la lámpara USB |

## 2. Principio de diseño

**El prototipo funciona SOLO, sin app.** El firmware decide por sí mismo (sensor, modo, horario). La app (PWA con Web Bluetooth, Chrome Android) solo **observa y controla** por BLE; si no está conectada, el dispositivo sigue operando con su última configuración.

## 3. Generalidades

- Nombre BLE (advertising): `CuidaNoche`
- Todos los valores son texto ASCII (UTF-8), sin terminador obligatorio.
- Separador de campos: `;`. Separador clave/valor: `=`.

## 4. Servicio y características

**Servicio:** `7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21`

| Característica | UUID | Propiedades | Dirección |
|---|---|---|---|
| ESTADO | `7d1c0002-5a3b-4e8f-9c2d-1b6f0a4c8e21` | READ + NOTIFY | Dispositivo → app |
| ORDEN | `7d1c0003-5a3b-4e8f-9c2d-1b6f0a4c8e21` | WRITE | App → dispositivo |
| EVENTO | `7d1c0004-5a3b-4e8f-9c2d-1b6f0a4c8e21` | NOTIFY | Dispositivo → app |

### 4.1 ESTADO (`7d1c0002-…`)

Texto corto, **máximo 100 bytes**. Ejemplo:

```
S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=ON,23:00,06:00;E=2
```

| Campo | Significado | Valores |
|---|---|---|
| `S` | Lectura cruda del sensor | `1` = oscuro, `0` = luz |
| `A` | Ambiente (confirmado, tras la espera `E`) | `O` = oscuro, `C` = claro |
| `L` | LED rojo | `1` encendido, `0` apagado |
| `P` | Lámpara (relé) | `1` encendida, `0` apagada |
| `M` | Modo | `AUTO`, `ON`, `OFF` |
| `H` | Hora actual del dispositivo | `HH:MM`, o `--:--` si no fue sincronizada |
| `F` | Horario | `OFF`, o `ON,HH:MM,HH:MM` (inicio, fin de la franja de apagado) |
| `E` | Segundos de confirmación | `1`..`30` |

Se emite NOTIFY cuando cambia cualquier campo (la hora `H` solo notifica al cambiar el minuto). READ devuelve siempre el último estado.

### 4.2 ORDEN (`7d1c0003-…`)

Una orden por escritura. Mayúsculas obligatorias en la clave.

| Orden | Formato | Efecto |
|---|---|---|
| Modo | `MODO=AUTO` \| `MODO=ON` \| `MODO=OFF` | AUTO: decide el sensor. ON/OFF: manual, lámpara fija. |
| Hora | `HORA=HH:MM:SS` | Sincroniza el reloj del dispositivo (24 h). |
| Horario | `HORARIO=OFF` o `HORARIO=ON;HH:MM;HH:MM` | Franja en que la luz queda **APAGADA** aunque esté oscuro. Puede cruzar medianoche (ej. `23:00;06:00`). |
| Espera | `ESPERA=1..30` | Segundos que el cambio de ambiente debe mantenerse antes de confirmarse. |

Ejemplos: `MODO=AUTO`, `HORA=20:31:05`, `HORARIO=ON;23:00;06:00`, `HORARIO=OFF`, `ESPERA=2`.

**Detalle de `HORA` y `HORARIO`:**

- `HORA=HH:MM:SS`: formato estricto de 2 dígitos por campo. Formato distinto → `ERR:FORMATO`; HH fuera de 0–23, MM o SS fuera de 0–59 → `ERR:RANGO`. Éxito → `OK:HORA=HH:MM:SS`. La hora **no se guarda**: se pierde al reiniciar.
- `HORARIO=OFF` desactiva la franja. `HORARIO=ON;HH:MM;HH:MM` la define. Formato incorrecto (incluye `HORARIO=ON` sin horas) → `ERR:FORMATO`; hora o minuto fuera de rango, o inicio igual a fin → `ERR:RANGO`. Éxito → `OK:HORARIO=<valor recibido>`. La franja **sí se guarda** (Preferences) y se carga al arrancar.
- Franja: inicio **inclusivo**, fin **exclusivo** (con `23:00;06:00`, las 23:00:00 están dentro y las 06:00:00 ya están fuera). Solo aplica en `MODO=AUTO` y con la hora sincronizada.

### 4.3 EVENTO (`7d1c0004-…`)

NOTIFY de texto corto, sin estado persistente (para avisos puntuales):

| Mensaje | Cuándo |
|---|---|
| `CAMBIO:OSCURO` | El ambiente pasó a oscuro (ya confirmado tras `E` segundos). |
| `CAMBIO:LUZ` | El ambiente pasó a claro (ya confirmado). |
| `OK:<orden>` | Orden aceptada; `<orden>` es la orden recibida (ej. `OK:MODO=ON`). |
| `ERR:<motivo>` | Orden rechazada. Motivos sugeridos: `FORMATO`, `CLAVE`, `RANGO`. |

## 5. Reglas de comportamiento y prioridades

Orden de decisión de la lámpara (de mayor a menor prioridad):

1. **Modo manual manda sobre el sensor.** `MODO=ON` → lámpara encendida; `MODO=OFF` → apagada, sin importar sensor ni horario.
2. **Horario** (solo en `AUTO`): si el horario está activo, **la hora fue sincronizada** y la hora actual cae dentro de la franja, la lámpara queda **apagada** aunque esté oscuro.
   - **El horario solo aplica si la hora fue sincronizada** (`HORA=` recibida desde el último arranque). Sin sincronización, el horario se ignora y `H=--:--`.
   - La franja puede cruzar medianoche: si inicio > fin, está dentro cuando `hora >= inicio` o `hora < fin`.
3. **Sensor** (en `AUTO`, fuera de franja): oscuro confirmado → lámpara encendida; claro confirmado → apagada.

### Confirmación (anti-rebote)

Un cambio del sensor solo se considera real si se mantiene `E` segundos seguidos (`ESPERA`, por defecto `2`). Hasta entonces `A` no cambia y no se emite `CAMBIO:*`.

### Otros

- La lámpara se maneja por el relé (D18, activo en LOW, configurable en firmware).
- El LED rojo (D19) refleja el estado de la lámpara (`L` = `P`) salvo que el firmware defina otro uso; en ese caso se documenta aquí.
- Tras reiniciar, el dispositivo arranca en `AUTO`, horario `OFF`, `E=2` (valores por defecto) y reloj sin sincronizar.
- Al conectarse, la app debe leer ESTADO y suscribirse a ESTADO y EVENTO; luego enviar `HORA=` para sincronizar.

## 6. Control de cambios

| Versión | Fecha | Cambio |
|---|---|---|
| 1.0 | 2026-12-10 | Definición inicial. |
