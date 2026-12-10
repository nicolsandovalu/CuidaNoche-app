/*
  CuidaNoche - Luz de apoyo nocturno
  Si esta oscuro, el LED y el rele se activan solos (modo AUTO).

  Sensor de luz DO -> D33
  LED (con resistencia de 220 ohm) -> D19
  Rele -> D18

  Sin delay(): todo el temporizado usa millis().
*/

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
const unsigned long TIEMPO_CONFIRMACION = 2000;

// Cada cuanto se lee el sensor y se imprime por Serial
const unsigned long INTERVALO_REPORTE = 500;

// ---------- Modos (listos para BLE, aun sin usar) ----------
enum ModoLuz { MODO_AUTO, MODO_ON, MODO_OFF };
ModoLuz modo = MODO_AUTO;

// ---------- Estado ----------
bool estaOscuro = false;       // estado confirmado
bool ultimaDeteccion = false;  // lo ultimo que vio el sensor
bool luzEncendida = false;     // estado actual de LED + rele
unsigned long inicioCambio = 0;
unsigned long ultimoReporte = 0;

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
    default:       return estaOscuro;  // MODO_AUTO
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

  if (ahora - inicioCambio >= TIEMPO_CONFIRMACION) {
    estaOscuro = ultimaDeteccion;
  }

  bool deseada = luzDeseada();
  if (deseada != luzEncendida) {
    aplicarLuz(deseada);
  }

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
