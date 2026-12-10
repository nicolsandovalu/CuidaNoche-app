# CuidaNoche (EVA3)

Proyecto universitario (INACAP, *Aplicaciones Móviles para IoT*).

## Qué es y qué problema resuelve

CuidaNoche es una **luz de apoyo nocturno inteligente**: una lámpara USB que se **enciende sola cuando oscurece** y se apaga cuando vuelve la luz, sin tocar nada. Resuelve el problema de tener que buscar el interruptor en la oscuridad (por ejemplo, de noche en un dormitorio o pasillo).

Además se puede **controlar desde el celular** por Bluetooth (BLE): forzar encendido o apagado, programar una franja horaria en que la luz queda apagada y dar órdenes por voz.

**Regla principal:** el dispositivo funciona **solo, sin app**. La app es opcional: observa y controla, pero si no está conectada la luz sigue operando con la última configuración.

## Componentes

| Componente | Detalle |
|---|---|
| Microcontrolador | ESP32 DevKit V1 (30 pines) |
| Sensor de luz | Módulo LM393 con salida digital (DO) |
| Relé | Módulo de 2 canales (se usa un canal) |
| Carga | Lámpara USB |
| Indicador (opcional) | LED rojo con resistencia de 220 Ω en D19, refleja el estado de la lámpara |

### Conexiones

| Origen | Destino ESP32 |
|---|---|
| Sensor LM393 · DO | D33 |
| Sensor LM393 · VCC | VIN |
| Sensor LM393 · GND | GND |
| Relé · IN2 | D18 |
| Relé · VCC | VIN |
| Relé · GND | GND |
| LED rojo (con resistencia 220 Ω) | D19 (opcional) |

La lámpara USB se conecta a los contactos del canal del relé (COM / NO) que corresponda a IN2.

> ⚠️ **El relé es activo en LOW**: con el pin en nivel bajo el relé se activa (lámpara encendida). El firmware ya lo contempla (`RELE_ACTIVO = LOW`); si se usa otro módulo, hay que cambiar esa constante.

> ⚠️ El sensor entrega `1` cuando está **oscuro** (probado: sensor tapado = 1). Si el módulo se comporta al revés, hay que ajustar `VALOR_OSCURO` en el firmware.

> ℹ️ Los documentos anteriores del repositorio hablaban del "canal 1" del relé. Este README refleja el cableado indicado para el prototipo (IN2 → D18); el pin D18 es el que usa el firmware.

## Estructura del repositorio

```
firmware/CuidaNoche/CuidaNoche.ino   Firmware del ESP32
app/                                 PWA con Web Bluetooth (Chrome en Android)
docs/PROTOCOLO.md                    Protocolo BLE (contrato firmware <-> app)
docs/PRUEBAS.md                      Casos de prueba
docs/DEMO.md                         Guion de demo de 5 minutos
```

## Cómo cargar el firmware

Requisitos: [arduino-cli](https://arduino.github.io/arduino-cli/) y el core `esp32:esp32` versión **3.3.12**.

```bash
# 1. Instalar el core (una sola vez)
arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core install esp32:esp32@3.3.12 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json

# 2. Compilar (FQBN de la placa DOIT ESP32 DEVKIT V1)
arduino-cli compile --fqbn esp32:esp32:esp32doit-devkit-v1 firmware/CuidaNoche

# 3. Cargar (reemplaza COM3 por tu puerto; en Linux/macOS algo como /dev/ttyUSB0)
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32doit-devkit-v1 firmware/CuidaNoche

# 4. (Opcional) ver el monitor serie a 115200 baudios
arduino-cli monitor -p COM3 -c baudrate=115200
```

Para saber qué puerto usar: `arduino-cli board list`. El monitor serie imprime cada 0,5 s el sensor, el ambiente y el estado de la luz.

## Cómo usar la app

**Requiere Chrome en Android** (usa Web Bluetooth y reconocimiento de voz del navegador).

- **URL publicada:** <https://nicolsandovalu.github.io/CuidaNoche-app/> (GitHub Pages, se publica automáticamente desde la rama `main` si las pruebas pasan).
- **Instalar como app:** en Chrome, menú ⋮ → *Instalar aplicación* / *Agregar a la pantalla principal*.

### Conectar por Bluetooth

1. Enciende el dispositivo (alimentación USB del ESP32).
2. Abre la app y pulsa **Conectar**.
3. En la ventana de Chrome elige el dispositivo **CuidaNoche**.
4. Al conectar, la app sincroniza la hora del celular con el dispositivo. Si se desconecta, usa **Reconectar**.

### Modos

| Modo | Comportamiento |
|---|---|
| **AUTO** | Decide el sensor: oscuro → luz encendida; con luz → apagada (respetando el horario). |
| **ON** | Lámpara siempre encendida, sin importar sensor ni horario. |
| **OFF** | Lámpara siempre apagada, sin importar sensor ni horario. |

La **espera** (1 a 30 s, por defecto 2 s) es el tiempo que un cambio de luz debe mantenerse antes de que el dispositivo actúe; evita parpadeos por sombras pasajeras.

### Horario (apagado programado)

Define una franja en la que la luz queda **apagada aunque esté oscuro** (por ejemplo 23:00 a 06:00). La franja puede cruzar la medianoche. Solo aplica en modo AUTO y requiere que la hora esté sincronizada (la app la envía al conectar; también está el botón *Sincronizar hora*). El horario se guarda en el dispositivo.

### Voz

Pulsa el micrófono 🎤 y di **una sola orden**, por ejemplo: «prende la luz», «apaga la luz», «modo automático», «¿está prendida la luz?». La app responde por voz y deja el texto en pantalla. Los botones siguen funcionando siempre.

### Modo demo

El interruptor **Modo demo** simula un dispositivo dentro de la app (con sensor tapado/destapado y hora simulada). Sirve para probar y presentar sin hardware o si falla el Bluetooth.

## Protocolo BLE (resumen)

Detalle completo en [docs/PROTOCOLO.md](docs/PROTOCOLO.md).

- Nombre: `CuidaNoche`. Servicio: `7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21`.
- **ESTADO** (`…0002…`, READ + NOTIFY): texto como `S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=ON,23:00,06:00;E=2`.
- **ORDEN** (`…0003…`, WRITE): `MODO=AUTO|ON|OFF`, `HORA=HH:MM:SS`, `HORARIO=OFF` o `HORARIO=ON;HH:MM;HH:MM`, `ESPERA=1..30`.
- **EVENTO** (`…0004…`, NOTIFY): `CAMBIO:OSCURO`, `CAMBIO:LUZ`, `OK:<orden>`, `ERR:<motivo>`.

## Pruebas

- **App (automáticas):** `cd app && npm test` (usa el test runner de Node, sin dependencias).
- **Sistema completo (manuales):** ver [docs/PRUEBAS.md](docs/PRUEBAS.md).
- **Demo:** ver [docs/DEMO.md](docs/DEMO.md).

Para probar la app en local: `cd app && npm run serve`.

## Limitaciones

- **Sin reloj propio:** el ESP32 no tiene reloj de tiempo real. La hora la envía el celular y **se pierde al reiniciar**; hasta que se vuelva a sincronizar, el horario se ignora.
- **Una sola conexión BLE a la vez:** si un celular está conectado, otro no puede conectarse hasta que el primero se desconecte.
- **La voz necesita internet** (el reconocimiento de voz de Chrome usa un servicio en línea) y **usa reglas de interpretación** (coincidencia de palabras en una lista cerrada de órdenes). **No es inteligencia artificial**: ante una frase con negación («no apagues») o con órdenes contradictorias, no ejecuta nada.
- **No funciona en iPhone:** Safari en iOS no soporta Web Bluetooth.
- Solo se controla una lámpara; no hay varios dispositivos ni cuentas de usuario.

## Trabajo futuro

- Pantalla en el dispositivo para ver hora y estado.
- Parlante en el dispositivo para respuestas habladas.
- Micrófono en el dispositivo para voz sin depender del celular.
- Reloj de tiempo real (RTC) para no depender de la sincronización.
