# CuidaNoche

Proyecto universitario (INACAP, *Aplicaciones Móviles para IoT*): luz nocturna inteligente que se enciende sola cuando oscurece.

**Regla principal:** el prototipo funciona **solo, sin app**. La app es opcional y solo observa y controla por BLE.

## Hardware

- ESP32 DevKit V1 de 30 pines (placa Arduino: "DOIT ESP32 DEVKIT V1")
- Sensor de luz digital (DO) → D33 (`1` = oscuro)
- LED rojo con resistencia → D19
- Módulo relé 5 V, canal 1 → D18 (activo en LOW, configurable) → lámpara USB

## Estructura

```
firmware/CuidaNoche/CuidaNoche.ino   Firmware del ESP32
app/                                 PWA con Web Bluetooth (Chrome Android)
docs/PROTOCOLO.md                    Protocolo BLE (contrato firmware <-> app)
```

## Protocolo BLE

Resumen (detalle completo en [docs/PROTOCOLO.md](docs/PROTOCOLO.md)):

- Nombre: `CuidaNoche`, servicio `7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21`
- ESTADO `…0002…` (READ + NOTIFY), ORDEN `…0003…` (WRITE), EVENTO `…0004…` (NOTIFY)

## Estado

- [x] Protocolo definido
- [ ] Firmware
- [ ] App PWA
