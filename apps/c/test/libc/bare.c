/* the smallest hosted program: no output and no function whose address is taken; exit still calls the atexit
   handlers through a pointer, so the module needs a (possibly empty) table */
int main(void) { return 7; }
