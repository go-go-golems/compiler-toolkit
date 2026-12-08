# MicroPython 1.29.0: upstream's run-tests.py on gcc -O2 and ctk-c (CTK-024)

From scripts/20-reproduce.sh (2026-12-07, laptop, code at 08e6c30): 347 .py tests with a .exp in basics, micropython, misc, extmod, float, import, io, stress, unicode, cmdline. Classified by scripts/13-classify.py. Without -fgc-roots, under the stress, run-tests.py stops at its platform probe: `ValueError: cannot detect platform: b'CRASH'`, and the harness's micropython-gcstress runs fail 191 of 191.

| build | tests | pass | fail | skip | flaky (ignored) |
| build | tests | pass | fail | skip | flaky (ignored) |
|---|---|---|---|---|---|
| gcc -O2 (reference) | 347 | 211 | 14 | 121 | 1 |
| ctk-c | 347 | 210 | 15 | 121 | 1 |
| ctk-c, a collection per allocation | 347 | 209 | 16 | 121 | 1 |

### Failures: gcc -O2 (reference)

| test | class |
|---|---|
| basics/memoryview_slice_size.py | gcc's build only: 64-bit: on x86-64 slicing a memoryview past 2**56 gives no OverflowError in this port's configuration (the wasm32 builds take the test's 32-bit branch and pass) |
| cmdline/cmd_showbc.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_const.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_opt.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_verbose.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/repl_autocomplete.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autocomplete_underscore.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autoindent.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_basic.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_cont.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_ctrl_c_interrupt_execution.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_inspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_micropyinspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_paste.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |

### Failures: ctk-c

| test | class |
|---|---|
| cmdline/cmd_showbc.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_const.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_opt.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_verbose.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/repl_autocomplete.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autocomplete_underscore.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autoindent.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_basic.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_cont.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_ctrl_c_interrupt_execution.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_inspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_micropyinspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_paste.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| extmod/vfs_posix_enoent.py | wasi-libc: the working directory is a string; getcwd() does not fail when it was removed |
| extmod/vfs_posix_paths.py | wasi-libc: chdir('dir/..') keeps the '..' in the working directory |

Passing here, failing on gcc: basics/memoryview_slice_size.py: 64-bit: on x86-64 slicing a memoryview past 2**56 gives no OverflowError in this port's configuration (the wasm32 builds take the test's 32-bit branch and pass)

### Failures: ctk-c, a collection per allocation

| test | class |
|---|---|
| cmdline/cmd_showbc.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_const.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_showbc_opt.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/cmd_verbose.py | missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not |
| cmdline/repl_autocomplete.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autocomplete_underscore.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_autoindent.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_basic.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_cont.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_ctrl_c_interrupt_execution.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_inspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_micropyinspect.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| cmdline/repl_paste.py | missing port feature: a REPL (the port has none: a WASI command has no terminal) |
| extmod/vfs_posix_enoent.py | wasi-libc: the working directory is a string; getcwd() does not fail when it was removed |
| extmod/vfs_posix_paths.py | wasi-libc: chdir('dir/..') keeps the '..' in the working directory |
| stress/recursive_iternext.py | TIMEOUT under a collection per allocation (run-tests.py's limit): slow, not wrong |

Passing here, failing on gcc: basics/memoryview_slice_size.py: 64-bit: on x86-64 slicing a memoryview past 2**56 gives no OverflowError in this port's configuration (the wasm32 builds take the test's 32-bit branch and pass)

### Skipped (run-tests.py's feature checks: what the port does not have)

- basics (5): exception_chain, fun_code_colines, fun_code_full, nanbox_smallint, subclass_native_call
- cmdline (4): cmd_parsetree, repl_emacs_keys, repl_sys_ps1_ps2, repl_words_move
- extmod (47): asyncio_as_uasyncio, asyncio_cancel_self, asyncio_event_queue, asyncio_gather, asyncio_gather_notimpl, asyncio_heaplock, asyncio_iterator_event, asyncio_micropython, asyncio_threadsafeflag, asyncio_wait_for, asyncio_wait_for_fwd, btree1, btree_closed, btree_error, btree_gc, cryptolib_aes128_cbc, cryptolib_aes128_ctr, cryptolib_aes128_ecb, cryptolib_aes128_ecb_enc, cryptolib_aes128_ecb_inpl, cryptolib_aes128_ecb_into, cryptolib_aes256_cbc, cryptolib_aes256_ecb, machine_disable_irq, machine_i2s_rate, machine_mem_backup, machine_pinbase, machine_pulse, machine_rtc, machine_signal, machine_spi_rate, machine_uart_irq_txidle, machine_uart_tx, select_poll_custom, select_poll_eintr, ssl_basic, ssl_cadata, ssl_ioctl, ssl_keycert, ssl_keycert_pkcs8, ssl_poll, tls_dtls, tls_psk, tls_sslcontext_ciphers, tls_sslcontext_micropython, websocket_basic, websocket_toobig
- micropython (59): import_mpy_native, import_mpy_native_gc, kbd_intr, meminfo, native_closure, native_const, native_const_intbig, native_for, native_fun_attrs, native_fun_attrs_code, native_gen, native_misc, native_try, native_try_deep, native_while, native_with, ringio_async, schedule_kbd_intr, viper_addr, viper_args, viper_binop_arith, viper_binop_arith_uint, viper_binop_bitwise_uint, viper_binop_comp, viper_binop_comp_imm, viper_binop_comp_uint, viper_binop_divmod, viper_binop_multi_comp, viper_cond, viper_const, viper_const_intbig, viper_error, viper_globals, viper_import, viper_large_jump, viper_misc, viper_misc2, viper_misc3, viper_misc_intbig, viper_preserve_invariants, viper_ptr16_load, viper_ptr16_load_boundary, viper_ptr16_store, viper_ptr16_store_boundary, viper_ptr32_load, viper_ptr32_load_boundary, viper_ptr32_store, viper_ptr32_store_boundary, viper_ptr8_load, viper_ptr8_load_boundary, viper_ptr8_store, viper_ptr8_store_boundary, viper_storeattr, viper_subscr, viper_subscr_multi, viper_try, viper_types, viper_unop, viper_with
- misc (6): cexample_class, cexample_module, cexample_subclass, sys_settrace_cov, sys_settrace_generator, sys_settrace_loop

unexplained failures: 0
