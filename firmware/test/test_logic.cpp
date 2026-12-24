// g++ -std=c++17 -Wall -Wextra -Ifirmware/include firmware/test/test_logic.cpp -o /tmp/t && /tmp/t
#include "curator_logic.h"
using namespace curator;
static int bad = 0;
#define CHECK(c) do { if (!(c)) { printf("FAILED line %d: %s\n", __LINE__, #c); bad++; } } while (0)

static Message msg(const char* body) {
  char b[96];
  snprintf(b, sizeof b, "%s*%02X", body, checksum(body, strlen(body)));
  Message m;
  CHECK(parse(b, m));
  return m;
}

int main() {
  Message m = msg("V,0.4000,-0.1000,0.0000");
  CHECK(!strcmp(m.name, "V") && m.n == 3 && std::fabs(m.v[1] + 0.1f) < 1e-6f);
  CHECK(!parse("V,0.4,0,0*00", m));
  CHECK(!parse("V,0.4,0,0", m));
  CHECK(!parse("*", m));
  char nan[32]; snprintf(nan, sizeof nan, "V,nan,0,0*%02X", checksum("V,nan,0,0", 9)); CHECK(!parse(nan, m));

  Wheel w[4];
  wheels(0.4f, 0, 0, w);
  for (auto& q : w) CHECK(std::fabs(q.angle) < 1e-5f && std::fabs(q.speed - 0.4f / kWheelR) < 1e-4f);
  wheels(0, 0.4f, 0, w);                               // sideways: all wheels at 90 degrees
  for (auto& q : w) CHECK(std::fabs(std::fabs(q.angle) - 1.5708f) < 1e-3f);
  wheels(-0.4f, 0, 0, w);                              // backwards: wheels reverse, they do not swing round
  for (auto& q : w) CHECK(std::fabs(q.angle) < 1e-3f && q.speed < 0);

  Drive d;
  CHECK(!d.update(0, 0.01f, w) && !d.moving());
  d.command(9, 0, 0, 1000);
  uint32_t t = 1000;
  for (int i = 0; i < 300; i++) { d.command(9, 0, 0, t); d.update(t, 0.01f, w); t += 10; }
  CHECK(std::fabs(w[0].speed * kWheelR - kMaxSpeed) < 1e-3f);   // speed limit holds
  CHECK(checkTool(msg("TAMP,0,0,6"), d) == kMoving);
  t += kDriveTimeoutMs;                                          // computer goes quiet
  for (int i = 0; i < 200; i++) { CHECK(!d.update(t, 0.01f, w)); t += 10; }
  CHECK(!d.moving());
  CHECK(checkTool(msg("TAMP,0,0,6"), d) == kOk);
  CHECK(checkTool(msg("TAMP,0,0,99"), d) == kDose);
  CHECK(checkTool(msg("FILL,0.1,0.4,2"), d) == kReach);
  CHECK(checkTool(msg("FILL,0.1,0.2,50"), d) == kDose);
  puts(bad ? "controller logic: FAILED" : "controller logic: all checks passed");
  return bad != 0;
}
