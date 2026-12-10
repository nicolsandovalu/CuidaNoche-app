# Guion de demo de CuidaNoche (5 minutos)

**Duración total: 5:00.** Se recomienda ensayar al menos dos veces con cronómetro.

| # | Bloque | Tiempo | Acumulado |
|---|---|---|---|
| 1 | Presentación | 0:30 | 0:30 |
| 2 | Hardware | 1:00 | 1:30 |
| 3 | App y conexión | 1:00 | 2:30 |
| 4 | Control manual | 1:00 | 3:30 |
| 5 | Horario | 1:00 | 4:30 |
| 6 | Voz | 0:45 | 5:15 |
| 7 | Cierre | 0:45 | 6:00 |

> ⚠️ La suma de los bloques pedidos (30 + 60 + 60 + 60 + 60 + 45 + 45 s) es **6:00**, no 5:00. Para llegar a 5:00 hay que recortar 1 minuto: ver «Cómo ajustar a 5:00» al final. Si el tiempo de la demo es flexible, se puede presentar completo en 6 minutos.

## Antes de empezar (checklist, 5 min antes)

- [ ] ESP32 armado, alimentado por USB y con el firmware cargado.
- [ ] Lámpara USB conectada al relé.
- [ ] Celular con Chrome, Bluetooth y datos/Wi-Fi activos, volumen subido, micrófono permitido.
- [ ] App abierta (o instalada) y probada una vez; versión visible en el pie de página.
- [ ] Sala con luz normal (para que el sensor «vea» luz al inicio).
- [ ] Horario de la app **desactivado** y modo en **AUTO** al empezar.
- [ ] Cinta opaca o la mano a mano para tapar el sensor.
- [ ] Modo demo ya probado como plan B.

---

## 1. Presentación (0:00 – 0:30)

**Mostrar:** la lámpara apagada junto al dispositivo, sin cables extra visibles.

**Decir:**
> «Esto es CuidaNoche: una luz de apoyo nocturno. Cuando oscurece, se enciende sola; cuando vuelve la luz, se apaga. Sirve para no tener que buscar el interruptor en la oscuridad. Además se controla desde el celular por Bluetooth. Lo importante: **funciona sola, sin la app**; la app es un extra.»

## 2. Hardware (0:30 – 1:30)

**Mostrar:** la placa señalando cada componente.

1. ESP32 DevKit V1: «el cerebro, con Bluetooth BLE».
2. Sensor de luz LM393: «entrega 1 si está oscuro, 0 si hay luz» (salida DO → D33).
3. Módulo relé de 2 canales: «un interruptor eléctrico que el ESP32 comanda» (IN2 → D18). Aclarar que **es activo en LOW**.
4. Lámpara USB conectada al relé.

**Demostración sin app (clave):** tapar el sensor con la mano → esperar ~2 s → la lámpara se enciende y el relé hace *clic*. Destapar → se apaga.

**Decir:**
> «Tarda 2 segundos en reaccionar a propósito: así una sombra pasajera no hace parpadear la luz. Y todo esto sin celular.»

## 3. App y conexión (1:30 – 2:30)

**Mostrar:** la app abierta en el celular (URL publicada o PWA instalada).

1. Mencionar que es una **PWA**: se abre desde el navegador y se instala como app; requiere Chrome en Android.
2. Pulsar **Conectar** → elegir **CuidaNoche** en la ventana de Bluetooth.
3. Señalar: indicador 🟢 Conectado, tarjeta de estado (Luz, Ambiente, Sensor, Modo, Hora del dispositivo, Franja, Espera).

**Decir:**
> «La app se conecta por Bluetooth de bajo consumo con tres canales: uno donde el dispositivo publica su estado, otro donde la app manda órdenes y otro para eventos. Al conectar, la app le envía la hora del celular, porque el ESP32 no tiene reloj propio.»

**Mostrar:** tapar el sensor otra vez y ver cómo la tarjeta cambia (Ambiente oscuro, Luz encendida) y aparece la entrada en el **Historial**.

## 4. Control manual (2:30 – 3:30)

**Mostrar:** los tres botones de modo.

1. Con el sensor destapado, pulsar **ON** → la lámpara se enciende aunque haya luz. «Manual manda sobre el sensor.»
2. Pulsar **OFF** → se apaga. Tapar el sensor: sigue apagada.
3. Pulsar **AUTO** → vuelve a decidir el sensor.
4. (Opcional, si sobra tiempo) mostrar la **Espera**: cambiarla a 5 s, guardar y tapar el sensor para ver la diferencia.

**Decir:**
> «ON y OFF fuerzan la luz; AUTO la deja en manos del sensor. Cada orden queda registrada en "Últimas órdenes" y el dispositivo confirma con un OK.»

## 5. Horario (3:30 – 4:30)

**Mostrar:** el panel *Apagado programado*.

**Qué hacer (la forma más fiable es el modo demo con hora simulada):**

1. Activar el interruptor, inicio **23:00**, fin **06:00**, **Guardar horario**.
2. Explicar: «Es una franja en que la luz queda apagada aunque esté oscuro, por ejemplo para no molestar durante el sueño. Puede cruzar la medianoche.»
3. En **modo demo**: sensor tapado, fijar hora simulada **22:59:50** y mirar cómo **a las 23:00 la luz se apaga**.
   - Con el dispositivo real solo se puede mostrar si la hora del celular está cerca de las 23:00; si no, usar el demo para este bloque y decirlo con claridad.

**Decir:**
> «El horario se guarda en el dispositivo. Solo funciona si la hora está sincronizada; si el ESP32 se reinicia, pierde la hora hasta que la app se reconecta.»

## 6. Voz (4:30 – 5:15)

**Mostrar:** el botón del micrófono 🎤.

1. Pulsar y decir **«prende la luz»** → la lámpara se enciende y la app responde hablando «Listo, luz encendida.»
2. Pulsar y decir **«no apagues la luz»** → **no ejecuta nada** y explica por qué.
3. Pulsar y decir **«modo automático»** → vuelve a AUTO.

**Decir:**
> «La voz usa el reconocimiento de Chrome, por eso necesita internet. Luego un intérprete con reglas busca palabras en una lista cerrada de órdenes. No es inteligencia artificial, y por eso es predecible: ante una negación o una orden confusa, prefiere no hacer nada antes que equivocarse.»

## 7. Cierre (5:15 – 6:00)

**Mostrar:** la pantalla principal con el historial.

**Decir (resumen):**
> «CuidaNoche resuelve la luz nocturna automática con hardware simple y barato, y suma control por celular. Limitaciones honestas: no tiene reloj propio, acepta una sola conexión Bluetooth, la voz requiere internet y no funciona en iPhone. Como trabajo futuro, queremos agregar pantalla, parlante y micrófono en el propio dispositivo. ¿Preguntas?»

---

## Plan B: falla el Bluetooth

**Síntomas:** la ventana de Bluetooth no lista «CuidaNoche», la conexión falla o se corta, o el celular no es compatible.

1. **Intento rápido (máx. 15 s):** apagar y encender el Bluetooth del celular, pulsar **Reconectar**; si sigue sin aparecer, reiniciar el ESP32 (botón EN).
2. Si no resulta, **no insistir frente al público**: activar el interruptor **Modo demo (sin dispositivo)**. Aparece la franja «🧪 MODO DEMO · dispositivo simulado» y el panel de demo.
3. Continuar el guion con el simulador, que usa las mismas reglas que el firmware:
   - Hardware (bloque 2): mantener la demostración física del sensor y la lámpara, que **no necesita app**.
   - Conexión (bloque 3): decir «esta es una simulación del dispositivo».
   - Control manual (bloque 4): igual que en el real.
   - Horario (bloque 5): usar *Simular sensor tapado* y fijar la hora **22:59:50**.
   - Voz (bloque 6): funciona igual (necesita internet).
4. Decirlo con transparencia: «El Bluetooth falló, así que muestro el modo demo, que simula el dispositivo con las mismas reglas.»

**Si además falla internet:** omitir la voz y mostrarla solo como captura o explicarla.

## Cómo ajustar a 5:00

Para cumplir 5:00 exactos, recortar 60 s de forma proporcional. Propuesta (a validar con el equipo):

| Bloque | Pedido | Ajustado |
|---|---|---|
| Presentación | 0:30 | 0:20 |
| Hardware | 1:00 | 0:50 |
| App y conexión | 1:00 | 0:45 |
| Control manual | 1:00 | 0:45 |
| Horario | 1:00 | 0:50 |
| Voz | 0:45 | 0:40 |
| Cierre | 0:45 | 0:30 |
| **Total** | **6:00** | **5:00** |
