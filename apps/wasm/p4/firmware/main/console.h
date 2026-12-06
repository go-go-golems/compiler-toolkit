/* console.h — line input on UART0; each line goes to the handler, in the console task (core 0). */
#pragma once

typedef void (*console_handler)(char *line);
void console_start(console_handler h);
