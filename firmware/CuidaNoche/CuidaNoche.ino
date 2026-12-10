/*
  CuidaNoche - Luz de apoyo nocturno
  Si esta oscuro, el LED se enciende solo.

  Sensor de luz DO -> D33
  LED (con resistencia de 220 ohm) -> D19
*/

const int PIN_SENSOR_LUZ = 33;
const int PIN_LED = 19;

// Valor que entrega el sensor cuando esta oscuro (probado: tapado = 1)
const int VALOR_OSCURO = HIGH;

// El cambio debe mantenerse 2 segundos antes de actuar
const unsigned long TIEMPO_CONFIRMACION = 2000;

bool estaOscuro = false;       // estado confirmado
bool ultimaDeteccion = false;  // lo ultimo que vio el sensor
unsigned long inicioCambio = 0;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SENSOR_LUZ, INPUT);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);
  Serial.println("=== CuidaNoche iniciado ===");
}

void loop() {
  int lectura = digitalRead(PIN_SENSOR_LUZ);
  bool oscuroAhora = (lectura == VALOR_OSCURO);

  if (oscuroAhora != ultimaDeteccion) {
    ultimaDeteccion = oscuroAhora;
    inicioCambio = millis();
  }

  if (millis() - inicioCambio >= TIEMPO_CONFIRMACION) {
    estaOscuro = ultimaDeteccion;
  }

  if (estaOscuro) {
    digitalWrite(PIN_LED, HIGH);
  } else {
    digitalWrite(PIN_LED, LOW);
  }

  Serial.print("Sensor: ");
  Serial.print(lectura);
  Serial.print(" | Ambiente: ");
  Serial.print(estaOscuro ? "OSCURO" : "CON LUZ");
  Serial.print(" | Luz: ");
  Serial.println(estaOscuro ? "ENCENDIDA" : "APAGADA");

  delay(500);
}