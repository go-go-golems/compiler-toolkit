/* int main(void) returning a value: the exit code; and stdout that is still buffered when main returns */
#include <stdio.h>
static int counter;
int main(void) {
  for (int i = 0; i < 1000; i++) counter += i;
  printf("%d", counter);
  return 200;
}
