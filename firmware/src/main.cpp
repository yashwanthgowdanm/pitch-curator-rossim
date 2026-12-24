// Pitch Curator controller for an ESP32-S3.
// Receives text commands from the computer, runs motors and tools, enforces limits.
//
//   V,vx,vy,w        drive, repeated at least every 300 ms
//   STOP             stop everything
//   FLASH,k          fire LED strip k and the camera together
//   SCAN,i           read laser row i of the work area        -> ROW,h0,h1,...
//   BRUSH/MIST,x,y,0 work at a point                          -> OK
//   FILL,x,y,ml      dose loam                                -> OK
//   TAMP,x,y,blows                                            -> OK
//   ROLLER,0|1       lift or lower                            -> OK
//   FAULT,n is sent if anything is wrong (codes in curator_logic.h)
//
// EDIT THE PINS AND THE FOUR HARDWARE HOOKS for the parts you buy.
#include <Arduino.h>

#include "curator_logic.h"
using namespace curator;

namespace pin {
constexpr int ESTOP = 4, BUMPER = 5;              // both normally closed to ground: open = stop
constexpr int LED[4] = {6, 7, 15, 16}, CAMERA = 17;
constexpr int BRUSH = 18, MIST = 8, AUGER = 9, TAMPER = 10, ROLLER_DOWN = 11, ROLLER_UP = 12;
constexpr int X_STEP = 13, X_DIR = 14, Y_STEP = 21, Y_DIR = 47, TAMPER_HOME = 48;
}

constexpr float kStepsPerM = 40000.0f;            // 200 steps x 16 microsteps / 80 mm belt travel
constexpr float kAugerMlPerS = 12.0f;             // calibrate with your loam on a kitchen scale
constexpr uint32_t kFlashUs = 400;

Drive drive;
Wheel wheel[4];
char line[96];
size_t used = 0;
float toolX = 0, toolY = 0;
bool faulted = false;
uint32_t lastTick = 0;

// ---- Hardware hooks -------------------------------------------------------
void setWheel(int, const Wheel&) { /* send angle and speed to steering servo and hub motor i */ }
bool readLaserRow(int, float*, int) { return false; /* fill heights in mm, return true when valid */ }
bool homeCarriage() { return false; /* find both axis end stops, then centre. true when done */ }
void allMotorsOff() { /* open the main contactor */ }
// ---------------------------------------------------------------------------

void reply(const char* body) { Serial.printf("%s*%02X\n", body, checksum(body, strlen(body))); }

void toolsOff() {
  for (int p : {pin::BRUSH, pin::MIST, pin::AUGER, pin::TAMPER, pin::ROLLER_DOWN, pin::ROLLER_UP}) digitalWrite(p, LOW);
  for (int p : pin::LED) digitalWrite(p, LOW);
}

void fault(Fault f) {
  drive.stop();
  toolsOff();
  allMotorsOff();
  faulted = true;                                 // only a power cycle clears it
  char b[16];
  snprintf(b, sizeof b, "FAULT,%d", f);
  reply(b);
}

bool safe() {
  if (faulted) return false;
  if (digitalRead(pin::ESTOP) == HIGH) { fault(kEstop); return false; }
  if (digitalRead(pin::BUMPER) == HIGH) { fault(kBumper); return false; }
  return true;
}

// Waits while still watching the stop button.
bool hold(uint32_t ms) {
  const uint32_t t = millis();
  while (millis() - t < ms) { if (!safe()) return false; delay(1); }
  return true;
}

bool moveTool(float x, float y) {
  long nx = lroundf((x - toolX) * kStepsPerM), ny = lroundf((y - toolY) * kStepsPerM);
  digitalWrite(pin::X_DIR, nx > 0);
  digitalWrite(pin::Y_DIR, ny > 0);
  nx = labs(nx); ny = labs(ny);
  for (long i = 0, n = max(nx, ny); i < n; i++) {
    if ((i & 63) == 0 && !safe()) return false;
    if (i < nx) digitalWrite(pin::X_STEP, HIGH);
    if (i < ny) digitalWrite(pin::Y_STEP, HIGH);
    delayMicroseconds(4);
    digitalWrite(pin::X_STEP, LOW);
    digitalWrite(pin::Y_STEP, LOW);
    delayMicroseconds(max(80L, 400L - (i < n - i ? i : n - i)));   // ramp up, then down
  }
  toolX = x; toolY = y;
  return true;
}

bool pulse(int p, uint32_t ms) {
  digitalWrite(p, HIGH);
  const bool ok = hold(ms);
  digitalWrite(p, LOW);
  return ok;
}

bool tamp(int blows) {                            // one cam turn = one blow, counted at the home switch
  digitalWrite(pin::TAMPER, HIGH);
  bool ok = true;
  for (int n = 0; n < blows && ok; n++) {
    const uint32_t t = millis();
    while (ok && digitalRead(pin::TAMPER_HOME) == LOW) { ok = safe(); if (millis() - t > 1000) { fault(kAxis); ok = false; } }
    while (ok && digitalRead(pin::TAMPER_HOME) == HIGH) { ok = safe(); if (millis() - t > 1000) { fault(kAxis); ok = false; } }
  }
  digitalWrite(pin::TAMPER, LOW);
  return ok;
}

void run(const Message& m) {
  const auto is = [&](const char* s) { return !strcmp(m.name, s); };
  if (is("STOP")) { drive.stop(); toolsOff(); return; }
  if (!safe()) return;
  if (is("V") && m.n == 3) { drive.command(m.v[0], m.v[1], m.v[2], millis()); return; }
  if (is("FLASH") && m.n == 1 && m.v[0] >= 0 && m.v[0] < 4) {
    const int p = pin::LED[int(m.v[0])];
    digitalWrite(p, HIGH);
    digitalWrite(pin::CAMERA, HIGH);
    delayMicroseconds(kFlashUs);
    digitalWrite(p, LOW);
    digitalWrite(pin::CAMERA, LOW);
    return;
  }
  if (is("SCAN") && m.n == 1) {
    if (drive.moving()) { fault(kMoving); return; }
    const int i = constrain(int(m.v[0]), 0, 30);
    float h[57];
    if (!moveTool((i - 15) * 0.01f, 0)) return;
    if (!readLaserRow(i, h, 57)) { fault(kAxis); return; }
    char b[57 * 8 + 8];
    int k = snprintf(b, sizeof b, "ROW");
    for (float v : h) k += snprintf(b + k, sizeof b - k, ",%.1f", clampf(v, -99.9f, 99.9f));
    reply(b);
    return;
  }
  if (is("ROLLER") && m.n == 1) {
    if (drive.moving()) { fault(kMoving); return; }
    if (pulse(m.v[0] > 0.5f ? pin::ROLLER_DOWN : pin::ROLLER_UP, 1500)) reply("OK");
    return;
  }
  if (is("BRUSH") || is("MIST") || is("FILL") || is("TAMP")) {
    const Fault f = checkTool(m, drive);
    if (f != kOk) { fault(f); return; }
    if (!moveTool(m.v[0], m.v[1])) return;
    bool ok = is("BRUSH") ? pulse(pin::BRUSH, 60) : is("MIST") ? pulse(pin::MIST, 20)
            : is("FILL") ? pulse(pin::AUGER, uint32_t(1000 * m.v[2] / kAugerMlPerS)) : tamp(int(m.v[2]));
    if (ok) reply("OK");
  }
}

void setup() {
  Serial.setRxBufferSize(1024);
  Serial.begin(460800);
  pinMode(pin::ESTOP, INPUT_PULLUP);
  pinMode(pin::BUMPER, INPUT_PULLUP);
  pinMode(pin::TAMPER_HOME, INPUT_PULLUP);
  for (int p : pin::LED) pinMode(p, OUTPUT);
  for (int p : {pin::CAMERA, pin::BRUSH, pin::MIST, pin::AUGER, pin::TAMPER, pin::ROLLER_DOWN, pin::ROLLER_UP, pin::X_STEP, pin::X_DIR, pin::Y_STEP, pin::Y_DIR}) pinMode(p, OUTPUT);
  toolsOff();
  if (!homeCarriage()) fault(kAxis);              // stays locked until the hook is written
  lastTick = millis();
}

void loop() {
  safe();
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n') {
      line[used] = 0;
      Message m;
      if (used < sizeof line - 1 && parse(line, m)) run(m);
      used = 0;
    } else if (used < sizeof line - 1) line[used++] = c;
  }
  const uint32_t now = millis();
  if (now - lastTick >= 10) {
    drive.update(now, (now - lastTick) / 1000.0f, wheel);
    lastTick = now;
    if (!faulted) for (int i = 0; i < 4; i++) setWheel(i, wheel[i]);
  }
}
