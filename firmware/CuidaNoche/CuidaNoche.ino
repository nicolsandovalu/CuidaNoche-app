/*
  CuidaNoche - Luz de apoyo nocturno
  Si esta oscuro, el LED y el rele se activan solos (modo AUTO).

  Sensor de luz DO -> D33
  LED (con resistencia de 220 ohm) -> D19
  Rele -> D18

  Sin delay(): todo el temporizado usa millis().

  BLE segun docs/PROTOCOLO.md: ESTADO, ORDEN (MODO, ESPERA, HORA, HORARIO) y EVENTO.
  Modo, espera y horario se guardan en memoria no volatil (Preferences).
  Sin app el dispositivo funciona igual, con la ultima configuracion.
  Compatible con core esp32 2.x y 3.x (se elige con ESP_ARDUINO_VERSION_MAJOR).
*/

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <Preferences.h>
#include <BLE2902.h>  // descriptor CCCD (0x2902) para NOTIFY
#include "esp_timer.h"  // reloj de 64 bits (sin desbordamiento)

// ---------- Pines ----------
const int PIN_SENSOR_LUZ = 33;
const int PIN_LED = 19;
const int PIN_RELE = 18;

// ---------- Configuracion ----------
// Valor que entrega el sensor cuando esta oscuro (probado: tapado = 1)
const int VALOR_OSCURO = HIGH;

// Nivel que ACTIVA el rele: HIGH para modulos activos en alto,
// LOW para modulos tipicos de 1 canal "activo en bajo".
const int RELE_ACTIVO = LOW;
const int RELE_INACTIVO = (RELE_ACTIVO == HIGH) ? LOW : HIGH;

// El cambio debe mantenerse 2 segundos antes de actuar
// (ajustable por BLE con ESPERA=1..30; este es el valor por defecto)
const unsigned ESPERA_DEFECTO = 2;
const unsigned ESPERA_MIN = 1, ESPERA_MAX = 30;
unsigned long tiempoConfirmacion = ESPERA_DEFECTO * 1000UL;

// Cada cuanto se lee el sensor y se imprime por Serial
const unsigned long INTERVALO_REPORTE = 500;

// ---------- BLE ----------
#define BLE_NOMBRE "CuidaNoche"
#define UUID_SERVICIO "7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21"
#define UUID_ESTADO   "7d1c0002-5a3b-4e8f-9c2d-1b6f0a4c8e21"
#define UUID_ORDEN    "7d1c0003-5a3b-4e8f-9c2d-1b6f0a4c8e21"
#define UUID_EVENTO   "7d1c0004-5a3b-4e8f-9c2d-1b6f0a4c8e21"
const unsigned long INTERVALO_NOTIFY = 5000;     // notificacion periodica
const unsigned long RETARDO_REANUNCIO = 300;     // tras desconexion

BLEServer *bleServer = nullptr;
BLECharacteristic *bleEstado = nullptr;
BLECharacteristic *bleEvento = nullptr;
Preferences prefs;

// Orden recibida: el callback BLE solo la copia; el loop la procesa.
const size_t ORDEN_MAX = 40;
char ordenPendiente[ORDEN_MAX + 1];
volatile bool hayOrden = false;

// Cola de eventos (se envian de a uno por vuelta de loop)
const int EV_COLA = 6;
const size_t EV_LEN = 32;
char evCola[EV_COLA][EV_LEN];
int evIni = 0, evCnt = 0;
unsigned long ultimoEvento = 0;
const unsigned long EV_SEPARACION = 40;  // ms entre notificaciones
bool bleConectado = false;
bool reanunciar = false;
unsigned long tDesconexion = 0;
unsigned long ultimoNotify = 0;
char ultimoEstado[101] = "";

// ---------- Modos ----------
enum ModoLuz { MODO_AUTO, MODO_ON, MODO_OFF };
ModoLuz modo = MODO_AUTO;

// ---------- Estado ----------
bool estaOscuro = false;       // estado confirmado
bool ambienteInicializado = false;  // evita CAMBIO en la primera confirmacion
bool ultimaDeteccion = false;  // lo ultimo que vio el sensor
bool luzEncendida = false;     // estado actual de LED + rele
unsigned long inicioCambio = 0;
unsigned long ultimoReporte = 0;

// ---------- Reloj y horario ----------
// La hora llega por BLE (HORA=) y NO se guarda: se pierde al reiniciar.
// Se usa esp_timer (64 bits, microsegundos) para que no haya desbordamiento.
bool horaConocida = false;
uint32_t horaRefSeg = 0;     // segundos del dia al sincronizar
int64_t horaRefMs = 0;       // milis (64 bits) al sincronizar

// Franja en que la luz queda apagada (se guarda en Preferences)
bool horarioActivo = false;
uint16_t horarioIni = 0, horarioFin = 0;  // minutos desde 00:00

int64_t milis64() { return esp_timer_get_time() / 1000; }

// Segundos transcurridos del dia (0..86399); solo valido si horaConocida.
uint32_t segundosDelDia() {
  int64_t t = (milis64() - horaRefMs) / 1000 + horaRefSeg;
  return (uint32_t)(t % 86400);
}

// Inicio inclusivo, fin exclusivo; puede cruzar medianoche.
bool enFranja() {
  if (!horarioActivo || !horaConocida) return false;
  uint32_t s = segundosDelDia();
  uint32_t i = horarioIni * 60UL, f = horarioFin * 60UL;
  if (i < f) return s >= i && s < f;
  return s >= i || s < f;
}

// Fuente unica de verdad: LED y rele siempre se escriben juntos.
void aplicarLuz(bool encendida) {
  luzEncendida = encendida;
  digitalWrite(PIN_LED, encendida ? HIGH : LOW);
  digitalWrite(PIN_RELE, encendida ? RELE_ACTIVO : RELE_INACTIVO);
}

// Decide si la luz debe estar encendida segun el modo.
bool luzDeseada() {
  switch (modo) {
    case MODO_ON:  return true;
    case MODO_OFF: return false;
    default:       return estaOscuro && !enFranja();  // MODO_AUTO
  }
}

// Callbacks de conexion. onConnect/onDisconnect(BLEServer*) existen en 2.x y 3.x.
// No se bloquea: solo se marcan banderas y el loop reinicia el anuncio.
class CallbacksServidor : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { bleConectado = true; }
  void onDisconnect(BLEServer *) override {
    bleConectado = false;
    reanunciar = true;
    tDesconexion = millis();
  }
};

void encolarEvento(const char *msg) {
  if (evCnt >= EV_COLA) return;  // cola llena: se descarta
  int pos = (evIni + evCnt) % EV_COLA;
  strncpy(evCola[pos], msg, EV_LEN - 1);
  evCola[pos][EV_LEN - 1] = '\0';
  evCnt++;
}

class CallbacksOrden : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    if (hayOrden) return;  // aun procesando la anterior
    size_t n = c->getLength();
    const uint8_t *d = c->getData();
    if (n > ORDEN_MAX) n = ORDEN_MAX;
    memcpy(ordenPendiente, d, n);
    ordenPendiente[n] = '\0';
    hayOrden = true;
  }
};

void guardarConfig() {
  prefs.putUChar("modo", (uint8_t)modo);
  prefs.putUChar("espera", (uint8_t)(tiempoConfirmacion / 1000UL));
}

void cargarConfig() {
  prefs.begin("cuidanoche", false);
  uint8_t m = prefs.getUChar("modo", MODO_AUTO);
  uint8_t e = prefs.getUChar("espera", ESPERA_DEFECTO);
  modo = (m <= MODO_OFF) ? (ModoLuz)m : MODO_AUTO;
  if (e < ESPERA_MIN || e > ESPERA_MAX) e = ESPERA_DEFECTO;
  tiempoConfirmacion = e * 1000UL;
  horarioActivo = prefs.getUChar("hor_on", 0) == 1;
  horarioIni = prefs.getUShort("hor_ini", 0);
  horarioFin = prefs.getUShort("hor_fin", 0);
  if (horarioIni >= 1440 || horarioFin >= 1440 || horarioIni == horarioFin) horarioActivo = false;
}

// Lee "HH:MM" estricto. 0 = ok, 1 = formato, 2 = rango. Devuelve minutos en *min.
int leerHHMM(const char *t, size_t len, int *h, int *m) {
  if (len != 5 || t[2] != ':') return 1;
  for (int i : {0, 1, 3, 4}) if (t[i] < '0' || t[i] > '9') return 1;
  *h = (t[0] - '0') * 10 + (t[1] - '0');
  *m = (t[3] - '0') * 10 + (t[4] - '0');
  return (*h > 23 || *m > 59) ? 2 : 0;
}

// Valida y ejecuta una orden; responde OK:<orden> o ERR:<motivo> por EVENTO.
void procesarOrden(char *orden) {
  // quitar espacios/saltos al final
  size_t n = strlen(orden);
  while (n > 0 && orden[n - 1] <= ' ') orden[--n] = '\0';

  char resp[EV_LEN];
  char *igual = strchr(orden, '=');
  if (n == 0 || igual == nullptr || igual == orden || *(igual + 1) == '\0') {
    encolarEvento("ERR:FORMATO");
    return;
  }
  *igual = '\0';
  const char *clave = orden;
  const char *valor = igual + 1;
  bool ok = false;

  if (strcmp(clave, "MODO") == 0) {
    ModoLuz nuevo;
    if (strcmp(valor, "AUTO") == 0) nuevo = MODO_AUTO;
    else if (strcmp(valor, "ON") == 0) nuevo = MODO_ON;
    else if (strcmp(valor, "OFF") == 0) nuevo = MODO_OFF;
    else { encolarEvento("ERR:RANGO"); return; }
    if (nuevo != modo) { modo = nuevo; guardarConfig(); }
    ok = true;
  } else if (strcmp(clave, "ESPERA") == 0) {
    for (const char *p = valor; *p; p++) {
      if (*p < '0' || *p > '9' || p - valor > 3) { encolarEvento("ERR:FORMATO"); return; }
    }
    long v = atol(valor);
    if (v < (long)ESPERA_MIN || v > (long)ESPERA_MAX) { encolarEvento("ERR:RANGO"); return; }
    if ((unsigned long)v * 1000UL != tiempoConfirmacion) {
      tiempoConfirmacion = (unsigned long)v * 1000UL;
      guardarConfig();
      inicioCambio = millis();  // reinicia la cuenta con la nueva espera
    }
    ok = true;
  } else if (strcmp(clave, "HORA") == 0) {
    // HH:MM:SS
    int h, m, sg;
    size_t len = strlen(valor);
    if (len != 8 || valor[5] != ':') { encolarEvento("ERR:FORMATO"); return; }
    for (int i : {6, 7}) if (valor[i] < '0' || valor[i] > '9') { encolarEvento("ERR:FORMATO"); return; }
    int r = leerHHMM(valor, 5, &h, &m);
    if (r == 1) { encolarEvento("ERR:FORMATO"); return; }
    sg = (valor[6] - '0') * 10 + (valor[7] - '0');
    if (r == 2 || sg > 59) { encolarEvento("ERR:RANGO"); return; }
    horaRefSeg = h * 3600UL + m * 60UL + sg;
    horaRefMs = milis64();
    horaConocida = true;
    ok = true;
  } else if (strcmp(clave, "HORARIO") == 0) {
    if (strcmp(valor, "OFF") == 0) {
      if (horarioActivo) { horarioActivo = false; prefs.putUChar("hor_on", 0); }
      ok = true;
    } else {
      // ON;HH:MM;HH:MM
      if (strlen(valor) != 14 || strncmp(valor, "ON;", 3) != 0 || valor[8] != ';') {
        encolarEvento("ERR:FORMATO"); return;
      }
      int h1, m1, h2, m2;
      int r1 = leerHHMM(valor + 3, 5, &h1, &m1);
      int r2 = leerHHMM(valor + 9, 5, &h2, &m2);
      if (r1 == 1 || r2 == 1) { encolarEvento("ERR:FORMATO"); return; }
      if (r1 == 2 || r2 == 2) { encolarEvento("ERR:RANGO"); return; }
      uint16_t ini = h1 * 60 + m1, fin = h2 * 60 + m2;
      if (ini == fin) { encolarEvento("ERR:RANGO"); return; }
      horarioActivo = true; horarioIni = ini; horarioFin = fin;
      prefs.putUChar("hor_on", 1);
      prefs.putUShort("hor_ini", ini);
      prefs.putUShort("hor_fin", fin);
      ok = true;
    }
  } else {
    encolarEvento("ERR:CLAVE");
    return;
  }

  if (ok) {
    snprintf(resp, sizeof(resp), "OK:%s=%s", clave, valor);
    encolarEvento(resp);
  }
}

// Envia un evento pendiente (si hay cliente conectado). Sin conexion se descartan.
void enviarEventos(unsigned long ahora) {
  if (evCnt == 0) return;
  if (!bleConectado) { evCnt = 0; return; }
  if (ahora - ultimoEvento < EV_SEPARACION) return;
  bleEvento->setValue((uint8_t *)evCola[evIni], strlen(evCola[evIni]));
  bleEvento->notify();
  evIni = (evIni + 1) % EV_COLA;
  evCnt--;
  ultimoEvento = ahora;
}

// Arma el texto de ESTADO (max 100 bytes).
void armarEstado(char *buf, size_t n) {
  char hora[6] = "--:--";
  if (horaConocida) {
    uint32_t s = segundosDelDia();
    snprintf(hora, sizeof(hora), "%02u:%02u", (unsigned)(s / 3600), (unsigned)(s / 60 % 60));
  }
  char franja[16] = "OFF";
  if (horarioActivo)
    snprintf(franja, sizeof(franja), "ON,%02u:%02u,%02u:%02u", horarioIni / 60, horarioIni % 60,
             horarioFin / 60, horarioFin % 60);
  snprintf(buf, n, "S=%d;A=%c;L=%d;P=%d;M=%s;H=%s;F=%s;E=%lu",
           ultimaDeteccion ? 1 : 0, estaOscuro ? 'O' : 'C',
           luzEncendida ? 1 : 0, luzEncendida ? 1 : 0,
           modo == MODO_AUTO ? "AUTO" : (modo == MODO_ON ? "ON" : "OFF"),
           hora, franja, tiempoConfirmacion / 1000UL);
}

void iniciarBLE() {
  BLEDevice::init(BLE_NOMBRE);
  BLEDevice::setMTU(247);  // MTU local maximo propuesto (antes de crear el servidor)
  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new CallbacksServidor());
  BLEService *srv = bleServer->createService(UUID_SERVICIO);
  bleEstado = srv->createCharacteristic(
      UUID_ESTADO,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  bleEstado->addDescriptor(new BLE2902());
  BLECharacteristic *bleOrden = srv->createCharacteristic(
      UUID_ORDEN, BLECharacteristic::PROPERTY_WRITE);
  bleOrden->setCallbacks(new CallbacksOrden());

  bleEvento = srv->createCharacteristic(
      UUID_EVENTO, BLECharacteristic::PROPERTY_NOTIFY);
  bleEvento->addDescriptor(new BLE2902());

  armarEstado(ultimoEstado, sizeof(ultimoEstado));
  bleEstado->setValue((uint8_t *)ultimoEstado, strlen(ultimoEstado));
  srv->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(UUID_SERVICIO);
  adv->setScanResponse(true);
  adv->start();
}

// Actualiza READ siempre; notifica si cambio algo o 'forzar' (periodico).
void actualizarBLE(unsigned long ahora) {
  char buf[101];
  armarEstado(buf, sizeof(buf));
  bool cambio = strcmp(buf, ultimoEstado) != 0;
  bool periodico = (ahora - ultimoNotify >= INTERVALO_NOTIFY);
  if (cambio) {
    strcpy(ultimoEstado, buf);
    bleEstado->setValue((uint8_t *)ultimoEstado, strlen(ultimoEstado));
  }
  if (bleConectado && (cambio || periodico)) {
    bleEstado->notify();
    ultimoNotify = ahora;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SENSOR_LUZ, INPUT);
  digitalWrite(PIN_RELE, RELE_INACTIVO);  // primero el nivel
  digitalWrite(PIN_LED, LOW);
  pinMode(PIN_RELE, OUTPUT);              // luego el modo
  pinMode(PIN_LED, OUTPUT);
  aplicarLuz(false);
  cargarConfig();
  iniciarBLE();
  Serial.println("=== CuidaNoche iniciado ===");
}

void loop() {
  unsigned long ahora = millis();

  int lectura = digitalRead(PIN_SENSOR_LUZ);
  bool oscuroAhora = (lectura == VALOR_OSCURO);

  if (oscuroAhora != ultimaDeteccion) {
    ultimaDeteccion = oscuroAhora;
    inicioCambio = ahora;
  }

  if (ahora - inicioCambio >= tiempoConfirmacion && estaOscuro != ultimaDeteccion) {
    estaOscuro = ultimaDeteccion;
    if (ambienteInicializado) encolarEvento(estaOscuro ? "CAMBIO:OSCURO" : "CAMBIO:LUZ");
  }
  if (ahora - inicioCambio >= tiempoConfirmacion) ambienteInicializado = true;

  bool deseada = luzDeseada();
  if (deseada != luzEncendida) {
    aplicarLuz(deseada);
  }

  // Reinicio del anuncio tras desconexion (sin delay)
  if (reanunciar && ahora - tDesconexion >= RETARDO_REANUNCIO) {
    reanunciar = false;
    BLEDevice::getAdvertising()->start();
  }

  if (hayOrden) {
    procesarOrden(ordenPendiente);
    hayOrden = false;
  }

  actualizarBLE(ahora);
  enviarEventos(ahora);

  if (ahora - ultimoReporte >= INTERVALO_REPORTE) {
    ultimoReporte = ahora;
    Serial.print("Sensor: ");
    Serial.print(lectura);
    Serial.print(" | Ambiente: ");
    Serial.print(estaOscuro ? "OSCURO" : "CON LUZ");
    Serial.print(" | Luz: ");
    Serial.println(luzEncendida ? "ENCENDIDA" : "APAGADA");
  }
}
