/* mandel.c — floating point: the Mandelbrot set as text. */
#include <stdio.h>

static int escape(double cr, double ci, int limit) {
  double zr = 0, zi = 0;
  int k = 0;
  while (k < limit && zr * zr + zi * zi <= 4.0) {
    double t = zr * zr - zi * zi + cr;
    zi = 2 * zr * zi + ci;
    zr = t;
    k++;
  }
  return k;
}

int main(void) {
  const char *shade = " .:-=+*#%@";
  for (int y = 0; y < 24; y++) {
    for (int x = 0; x < 72; x++) {
      int k = escape(-2.2 + x * 3.0 / 72, -1.2 + y * 2.4 / 24, 200);
      putchar(k == 200 ? '@' : shade[k % 9]);
    }
    putchar('\n');
  }
  return 0;
}
