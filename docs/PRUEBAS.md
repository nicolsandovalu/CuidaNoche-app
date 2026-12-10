# Pruebas de CuidaNoche

Casos de prueba para ejecutar en el equipo real (ESP32 + app en Chrome Android) y en modo demo. La columna **Resultado** está vacía a propósito: se completa al probar (✅ / ❌ + observaciones).

**Preparación general:** firmware cargado, dispositivo alimentado, app abierta en Chrome Android y conectada (salvo que el caso indique otra cosa). Espera por defecto: 2 s. Para tapar el sensor se usa la mano o cinta opaca.

**Pruebas automáticas (app):** `cd app && npm test` → ver resultado al final de este documento.

| Caso | Pasos | Resultado esperado | Resultado |
|---|---|---|---|
| **AUTO-1** Sensor tapado | 1. Modo AUTO. 2. Tapar el sensor de luz. 3. Esperar la espera configurada (2 s). | Tras ~2 s la lámpara se enciende; la app muestra Luz encendida, Ambiente oscuro, sensor `1`; el historial registra el cambio. | |
| **AUTO-2** Sensor destapado | 1. Desde AUTO-1 (lámpara encendida), destapar el sensor. 2. Esperar ~2 s. | Tras ~2 s la lámpara se apaga; la app muestra Luz apagada y Ambiente claro. | |
| **AUTO-3** Anti-rebote | 1. Modo AUTO, sensor destapado. 2. Tapar el sensor menos de 1 s y destapar. | La lámpara no cambia (el cambio no se mantuvo durante la espera). | |
| **ON** Modo encendido | 1. Pulsar ON. 2. Con el sensor destapado, observar. 3. Tapar y destapar el sensor. | La lámpara se enciende y se queda encendida aunque haya luz; el sensor no la afecta. | |
| **OFF** Modo apagado | 1. Pulsar OFF. 2. Tapar el sensor y esperar más que la espera. | La lámpara se apaga y se mantiene apagada aunque esté oscuro. | |
| **ESPERA** Valores 1 a 30 | 1. Guardar espera = 1 s; en AUTO tapar el sensor y medir cuánto tarda en encender. 2. Repetir con 10 s. 3. Probar el límite 30 s. 4. Intentar bajar de 1 y subir de 30 en la app. | Tarda aproximadamente el valor configurado. La app no permite valores fuera de 1..30. El estado muestra `E=` con el valor guardado. | |
| **HOR-1** Horario que apaga a las 23:00 | 1. Sincronizar hora. 2. Configurar horario 23:00 → 06:00 y guardar. 3. Modo AUTO, sensor tapado (lámpara encendida). 4. Esperar a que la hora del dispositivo pase de 22:59 a 23:00 (o usar la hora simulada en modo demo). | A las 23:00 la lámpara se apaga aunque siga oscuro; la app muestra la franja `ON,23:00,06:00`. | |
| **HOR-2** Franja que cruza medianoche | 1. Con el horario 23:00 → 06:00 activo y sensor tapado, comprobar a las 00:30 (dentro) y a las 06:00 (fin exclusivo). | A las 00:30 la lámpara está apagada. A las 06:00 ya está fuera de la franja y, si sigue oscuro, se enciende. | |
| **HOR-3** Horario inválido (inicio = fin) | 1. Activar el horario con inicio 22:00 y fin 22:00. 2. Pulsar Guardar horario. | La app rechaza el horario con un mensaje de error y no envía la orden (o el dispositivo responde `ERR:RANGO`). El horario anterior no cambia. | |
| **HOR-4** Horario sin hora sincronizada | 1. Reiniciar el ESP32 (hora `--:--`) sin que la app sincronice. 2. Con horario activo y sensor tapado, observar. | El horario se ignora y la lámpara sigue al sensor; la app avisa que no hay hora sincronizada. | |
| **HOR-5** Desactivar horario | 1. Apagar el interruptor de apagado programado y guardar. | El estado muestra `F=OFF`; la lámpara vuelve a seguir solo al sensor. | |
| **PERS** Persistencia | 1. Configurar modo, espera y horario. 2. Reiniciar el ESP32 sin conectar la app. | Modo, espera y horario se conservan (la hora se pierde y vuelve a `--:--`). Sin app, el dispositivo funciona igual en AUTO. | |
| **REC-1** Reconexión manual | 1. Conectado, alejar el celular o apagar el Bluetooth hasta que se pierda la conexión. 2. Volver a acercar / activar. 3. Pulsar Reconectar. | La app muestra Desconectado y luego se reconecta; vuelve a mostrar el estado y sincroniza la hora. | |
| **REC-2** Dispositivo sigue operando | 1. Desconectar la app. 2. Tapar y destapar el sensor. | La lámpara responde igual sin app, con la última configuración. | |
| **REC-3** Una sola conexión | 1. Con un celular conectado, intentar conectar un segundo celular. | El segundo no puede conectarse hasta que el primero se desconecte. | |
| **DEMO** Modo demo | 1. Activar el interruptor Modo demo (sin dispositivo). 2. Pulsar *Simular sensor tapado*. 3. Cambiar modos ON/OFF/AUTO. 4. Configurar horario 23:00 → 06:00, fijar hora simulada 22:59:50 con el sensor tapado. | Aparece la franja «MODO DEMO». La luz sigue las mismas reglas que el dispositivo real; a las 23:00 simuladas la luz se apaga. | |
| **VOZ-1** Orden válida | 1. Pulsar el micrófono. 2. Decir «prende la luz». 3. Repetir con «apaga la luz» y «modo automático». | Muestra lo entendido, envía `MODO=ON` / `MODO=OFF` / `MODO=AUTO`, la lámpara cambia y la app responde por voz «Listo, luz encendida.» (etc.). | |
| **VOZ-2** Negación | 1. Decir «no apagues la luz». | No se ejecuta ninguna orden; responde que no ejecutó nada por la negación y pide repetir sin «no». | |
| **VOZ-3** Orden ambigua | 1. Decir «prende y apaga la luz». | No se ejecuta nada; responde que dijo cosas distintas a la vez y pide una sola orden. | |
| **VOZ-4** Consulta de estado | 1. Decir «¿está prendida la luz?». | Responde el estado actual de la luz y el modo, sin enviar ninguna orden. | |
| **VOZ-5** Error de micrófono | 1. Denegar el permiso de micrófono (candado de la barra de direcciones) y pulsar el micrófono. 2. Repetir sin hablar (silencio). 3. Repetir sin internet. | Permiso: mensaje «No tengo permiso para usar el micrófono…». Silencio: «No escuché nada…». Sin internet: «Sin internet: el reconocimiento de voz de Chrome necesita conexión.». Los botones siguen funcionando. | |
| **VOZ-6** Voz sin conexión BLE | 1. Sin conectar ni modo demo, decir «prende la luz». | Responde «No pude hacerlo.» e indica conectar el dispositivo o activar el modo demo. | |
| **PWA-1** Instalación | 1. Abrir la URL publicada en Chrome Android. 2. Menú ⋮ → *Instalar aplicación*. 3. Abrir desde el ícono de la pantalla principal. | Se instala con el ícono de CuidaNoche y se abre a pantalla completa (sin barra del navegador). | |
| **PWA-2** Abrir sin red | 1. Con la app instalada y abierta al menos una vez con internet, activar modo avión (con Bluetooth encendido) y abrirla. | La interfaz carga desde caché; el Bluetooth sigue permitiendo conectar y controlar el dispositivo. | |
| **PWA-3** Navegador no compatible | 1. Abrir la URL en Safari / iPhone (o Firefox). | La app muestra un aviso de que Web Bluetooth no está disponible; el modo demo sigue funcionando. | |

## Resultado de las pruebas automáticas

Ejecutado con `npm test` en `app/` (Node, `node --test`):

| Fecha | Pruebas | Pasaron | Fallaron |
|---|---|---|---|
| 2026-12-10 | 82 | 82 | 0 |

> Las pruebas automáticas cubren la lógica de la app (protocolo, órdenes, intérprete de voz, simulador del dispositivo, cliente BLE con simulación, formato e historial). **No sustituyen** las pruebas anteriores con el hardware real.

## Datos de la ejecución en el equipo real

Completar al probar:

- Fecha: ______  Responsable: ______
- Celular / versión de Chrome: ______
- Versión de la app (pie de página): ______
- Observaciones generales: ______
