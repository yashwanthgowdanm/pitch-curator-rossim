// Pitch Curator: controller logic with no Arduino calls, so it can be tested on a PC.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace curator {

constexpr float kWheelX = 0.27f, kWheelY = 0.375f, kWheelR = 0.105f;  // m
constexpr float kMaxSpeed = 0.5f;        // m/s
constexpr float kMaxTurn = 0.3f;         // rad/s
constexpr float kMaxAccel = 0.4f;        // m/s^2
constexpr uint32_t kDriveTimeoutMs = 300;  // no drive command for this long: stop
constexpr float kReachX = 0.15f, kReachY = 0.28f;  // m, tool carriage
constexpr int kMaxBlows = 14;
constexpr float kMaxDoseMl = 6.0f;       // one 1 cm cell can never need more

inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

// ---- Messages: BODY*XX, where XX is the XOR of the bytes in BODY ----
struct Message {
  char name[8] = {0};
  float v[4] = {0, 0, 0, 0};
  int n = 0;
};

inline uint8_t checksum(const char* s, size_t len) {
  uint8_t x = 0;
  for (size_t i = 0; i < len; i++) x ^= static_cast<uint8_t>(s[i]);
  return x;
}

inline bool parse(const char* line, Message& m) {
  const char* star = strrchr(line, '*');
  if (!star || star == line || strlen(star) < 3) return false;
  char* end;
  const long want = strtol(star + 1, &end, 16);
  if (end != star + 3 || want != checksum(line, star - line)) return false;
  m = Message();
  const char* p = line;
  size_t k = 0;
  while (p < star && *p != ',') {
    if (k + 1 >= sizeof m.name) return false;
    m.name[k++] = *p++;
  }
  while (p < star) {
    if (m.n >= 4) return false;
    m.v[m.n] = strtof(p + 1, &end);
    if (end == p + 1 || !std::isfinite(m.v[m.n])) return false;
    m.n++;
    p = end;
    if (p < star && *p != ',') return false;
  }
  return true;
}

// ---- Drive: every wheel steers and drives, so the base can slide sideways ----
struct Wheel {
  float angle = 0;  // rad, within +-90 degrees of straight ahead
  float speed = 0;  // rad/s at the wheel
};

// Order: front left, front right, rear left, rear right. +x forward, +y left.
inline void wheels(float vx, float vy, float w, Wheel out[4]) {
  static const float px[4] = {kWheelX, kWheelX, -kWheelX, -kWheelX};
  static const float py[4] = {kWheelY, -kWheelY, kWheelY, -kWheelY};
  for (int i = 0; i < 4; i++) {
    const float x = vx - w * py[i], y = vy + w * px[i];
    float s = std::sqrt(x * x + y * y);
    if (s < 1e-4f) { out[i].speed = 0; continue; }  // keep the last angle when stopped
    float a = std::atan2(y, x);
    if (a > 1.5708f) { a -= 3.14159265f; s = -s; }
    else if (a < -1.5708f) { a += 3.14159265f; s = -s; }
    out[i].angle = a;
    out[i].speed = s / kWheelR;
  }
}

class Drive {
 public:
  void command(float vx, float vy, float w, uint32_t now) {
    tx_ = clampf(vx, -kMaxSpeed, kMaxSpeed);
    ty_ = clampf(vy, -kMaxSpeed, kMaxSpeed);
    tw_ = clampf(w, -kMaxTurn, kMaxTurn);
    last_ = now;
    armed_ = true;
  }
  void stop() { tx_ = ty_ = tw_ = x_ = y_ = w_ = 0; armed_ = false; }
  // Returns false when the command has gone stale. The robot then ramps down.
  bool update(uint32_t now, float dt, Wheel out[4]) {
    const bool fresh = armed_ && (now - last_) <= kDriveTimeoutMs;
    if (!fresh) tx_ = ty_ = tw_ = 0;
    const float d = kMaxAccel * dt;
    x_ += clampf(tx_ - x_, -d, d);
    y_ += clampf(ty_ - y_, -d, d);
    w_ += clampf(tw_ - w_, -2 * d, 2 * d);
    wheels(x_, y_, w_, out);
    return fresh;
  }
  bool moving() const { return std::fabs(x_) + std::fabs(y_) + std::fabs(w_) > 0.005f; }

 private:
  float tx_ = 0, ty_ = 0, tw_ = 0, x_ = 0, y_ = 0, w_ = 0;
  uint32_t last_ = 0;
  bool armed_ = false;
};

// ---- What the tools may do ----
enum Fault { kOk = 0, kEstop = 1, kBumper = 2, kReach = 3, kMoving = 4, kDose = 5, kAxis = 6 };

inline Fault checkTool(const Message& m, const Drive& d) {
  if (d.moving()) return kMoving;  // tools never touch the clay while the robot moves
  if (m.n < 3) return kReach;
  if (std::fabs(m.v[0]) > kReachX + 1e-4f || std::fabs(m.v[1]) > kReachY + 1e-4f) return kReach;
  if (!strcmp(m.name, "FILL") && (m.v[2] < 0 || m.v[2] > kMaxDoseMl)) return kDose;
  if (!strcmp(m.name, "TAMP") && (m.v[2] < 1 || m.v[2] > kMaxBlows)) return kDose;
  return kOk;
}

}  // namespace curator
