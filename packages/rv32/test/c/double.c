// double.c — f64 without a D extension: gcc calls libgcc's soft-float routines. A few steps of an n-body system, a
// Mandelbrot row, and conversions; results as bit patterns.
#include "rt.h"
static double dv(uint64_t u) { union { uint64_t u; double d; } x = { u }; return x.d; }
static double dsqrt(double x) { double r = x > 1 ? x : 1; for (int i = 0; i < 60; i++) r = 0.5 * (r + x / r); return r; }
struct B { double x, y, z, vx, vy, vz, m; };
static struct B bodies[3] = { { 0, 0, 0, 0, 0, 0, 39.47841760435743 }, { 4.84, -1.16, -0.10, 0.606, 2.81, -0.02, 0.037 },
  { 8.34, 4.12, -0.40, -1.01, 1.82, 0.008, 0.011 } };
int main(void) {
  for (int step = 0; step < 50; step++) {
    for (int i = 0; i < 3; i++)
      for (int j = i + 1; j < 3; j++) {
        double dx = bodies[i].x - bodies[j].x, dy = bodies[i].y - bodies[j].y, dz = bodies[i].z - bodies[j].z;
        double d2 = dx * dx + dy * dy + dz * dz, mag = 0.01 / (d2 * dsqrt(d2));
        bodies[i].vx -= dx * bodies[j].m * mag; bodies[j].vx += dx * bodies[i].m * mag;
        bodies[i].vy -= dy * bodies[j].m * mag; bodies[j].vy += dy * bodies[i].m * mag;
        bodies[i].vz -= dz * bodies[j].m * mag; bodies[j].vz += dz * bodies[i].m * mag;
      }
    for (int i = 0; i < 3; i++) { bodies[i].x += 0.01 * bodies[i].vx; bodies[i].y += 0.01 * bodies[i].vy; bodies[i].z += 0.01 * bodies[i].vz; }
  }
  for (int i = 0; i < 3; i++) { emit64(dbits(bodies[i].x)); emit64(dbits(bodies[i].vy)); }
  for (int px = 0; px < 32; px++) {
    double cr = -2.0 + px * (3.0 / 32), ci = 0.375, zr = 0, zi = 0;
    int n = 0;
    while (n < 200 && zr * zr + zi * zi <= 4.0) { double t = zr * zr - zi * zi + cr; zi = 2 * zr * zi + ci; zr = t; n++; }
    emit((uint32_t)n);
  }
  for (int k = 0; k < 60; k++) {
    double a = dv(((uint64_t)rnd() << 32 | rnd()) & 0xbfffffffffffffffull), b = (double)(int32_t)rnd() / 1024.0;
    emit64(dbits(a + b)); emit64(dbits(a * b)); emit64(dbits(b / 3.0)); emit(a < b); emit(b >= 0.5);
    emit((uint32_t)(int32_t)b); emit((uint32_t)(int64_t)(b * 1e6)); emit64(dbits((double)(int64_t)((uint64_t)rnd() << 20)));
    emit(fbits((float)b)); emit64(dbits((double)(float)b * 1.5));
  }
  return 0;
}
