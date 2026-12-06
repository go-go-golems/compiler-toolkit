### crc32

Instructions (Ir), whole run: ref 2,896,524, ctkc 3,073,220; ctk-c / ref = **1.06**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| crc32pseudo | 92.6% | – | 2,846,466 | – | 1610.9% |
| [libc] do_lookup_x | 1.5% | 46,739 | 46,739 | 1.00 | 0.0% |
| _dl_relocate_object | 1.2% | 36,781 | 36,937 | 1.00 | 0.1% |
| [libc] _dl_lookup_symbol_x | 1.1% | 32,411 | 32,411 | 1.00 | 0.0% |
| [libc] strcmp | 0.4% | 13,784 | 13,784 | 1.00 | 0.0% |
| [libc] __GI___tunables_init | 0.4% | 12,119 | 12,119 | 1.00 | 0.0% |

### edn

Instructions (Ir), whole run: ref 4,088,140, ctkc 4,777,288; ctk-c / ref = **1.17**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| fir | 42.4% | – | 2,024,352 | – | 293.8% |
| fir_no_red_ld | 28.3% | – | 1,351,856 | – | 196.2% |
| jpegdct | 6.9% | 236,896 | 331,584 | 1.40 | 13.7% |
| benchmark_body | 4.7% | 3,602,668 | 222,518 | 0.06 | -490.5% |
| vec_mpy1 | 3.6% | – | 171,952 | – | 24.9% |
| latsynth | 3.5% | – | 167,024 | – | 24.2% |

### huffbench

Instructions (Ir), whole run: ref 3,706,276, ctkc 3,893,938; ctk-c / ref = **1.05**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| compdecomp | 90.9% | 3,464,160 | 3,539,088 | 1.02 | 39.9% |
| heap_adjust | 2.9% | – | 111,264 | – | 59.3% |
| [libc] do_lookup_x | 1.2% | 47,799 | 47,799 | 1.00 | 0.0% |
| _dl_relocate_object | 0.9% | 37,046 | 36,783 | 0.99 | -0.1% |
| [libc] _dl_lookup_symbol_x | 0.9% | 33,181 | 33,181 | 1.00 | 0.0% |
| [libc] strcmp | 0.4% | 13,920 | 13,915 | 1.00 | -0.0% |

### matmult-int

Instructions (Ir), whole run: ref 2,328,239, ctkc 3,709,257; ctk-c / ref = **1.59**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| Multiply | 92.5% | – | 3,430,624 | – | 248.4% |
| [libc] do_lookup_x | 1.3% | 47,249 | 47,799 | 1.01 | 0.0% |
| _dl_relocate_object | 1.0% | 36,868 | 37,176 | 1.01 | 0.0% |
| [libc] _dl_lookup_symbol_x | 0.9% | 32,800 | 33,181 | 1.01 | 0.0% |
| [libc] __memcpy_avx_unaligned_erms | 0.5% | 17,610 | 17,453 | 0.99 | -0.0% |
| memcmp'2 | 0.4% | – | 14,405 | – | 1.0% |

### minver

Instructions (Ir), whole run: ref 784,052, ctkc 1,012,740; ctk-c / ref = **1.29**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| minver | 46.2% | 524,308 | 468,152 | 0.89 | -24.6% |
| mmul | 24.2% | – | 245,196 | – | 107.2% |
| [libc] do_lookup_x | 4.7% | 46,739 | 47,249 | 1.01 | 0.2% |
| _dl_relocate_object | 3.7% | 36,794 | 37,115 | 1.01 | 0.1% |
| [libc] _dl_lookup_symbol_x | 3.2% | 32,411 | 32,800 | 1.01 | 0.2% |
| [runtime] ctkw_memory_copy | 3.0% | – | 30,024 | – | 13.1% |

### nbody

Instructions (Ir), whole run: ref 298,335, ctkc 372,081; ctk-c / ref = **1.25**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| bodies_energy | 38.4% | – | 142,800 | – | 193.6% |
| [libc] do_lookup_x | 12.6% | 46,739 | 46,739 | 1.00 | 0.0% |
| _dl_relocate_object | 9.9% | 36,755 | 37,002 | 1.01 | 0.3% |
| [libc] _dl_lookup_symbol_x | 8.7% | 32,411 | 32,411 | 1.00 | 0.0% |
| [libc] strcmp | 3.7% | 13,818 | 13,818 | 1.00 | 0.0% |
| [libc] __GI___tunables_init | 3.3% | 12,119 | 12,119 | 1.00 | 0.0% |

### nettle-aes

Instructions (Ir), whole run: ref 4,584,371, ctkc 4,132,603; ctk-c / ref = **0.90**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| _nettle_aes_decrypt | 41.1% | 1,986,534 | 1,698,737 | 0.85 | 63.7% |
| _nettle_aes_encrypt | 41.1% | 2,004,230 | 1,698,737 | 0.85 | 67.6% |
| _aes_set_key | 7.9% | 229,416 | 324,690 | 1.42 | -21.1% |
| _nettle_aes_invert | 3.9% | 121,818 | 159,264 | 1.31 | -8.3% |
| [libc] do_lookup_x | 1.1% | 46,739 | 46,739 | 1.00 | -0.0% |
| _dl_relocate_object | 0.9% | 36,459 | 36,706 | 1.01 | -0.1% |

### nettle-sha256

Instructions (Ir), whole run: ref 4,091,110, ctkc 4,520,732; ctk-c / ref = **1.10**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| _nettle_sha256_compress | 88.8% | 3,707,088 | 4,015,536 | 1.08 | 71.8% |
| _nettle_write_be32 | 1.8% | – | 80,444 | – | 18.7% |
| [libc] do_lookup_x | 1.1% | 47,289 | 47,799 | 1.01 | 0.1% |
| sha256_write_digest | 1.1% | – | 47,600 | – | 11.1% |
| _dl_relocate_object | 0.8% | 36,517 | 36,861 | 1.01 | 0.1% |
| [libc] _dl_lookup_symbol_x | 0.7% | 32,792 | 33,181 | 1.01 | 0.1% |

### nsichneu

Instructions (Ir), whole run: ref 4,226,664, ctkc 5,314,879; ctk-c / ref = **1.26**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| benchmark_body | 95.8% | 4,002,774 | 5,089,402 | 1.27 | 99.9% |
| [libc] do_lookup_x | 0.9% | 46,739 | 46,739 | 1.00 | 0.0% |
| _dl_relocate_object | 0.7% | 36,316 | 36,498 | 1.00 | 0.0% |
| [libc] _dl_lookup_symbol_x | 0.6% | 32,411 | 32,411 | 1.00 | 0.0% |
| [libc] strcmp | 0.3% | 13,700 | 13,700 | 1.00 | 0.0% |
| [libc] __GI___tunables_init | 0.2% | 12,119 | 12,119 | 1.00 | 0.0% |

### picojpeg

Instructions (Ir), whole run: ref 5,444,494, ctkc 5,993,490; ctk-c / ref = **1.10**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| decodeNextMCU | 14.2% | – | 853,020 | – | 155.4% |
| idctCols | 12.1% | – | 723,856 | – | 131.8% |
| convertCb | 10.2% | – | 608,776 | – | 110.9% |
| convertCr | 10.2% | – | 608,776 | – | 110.9% |
| copyY | 7.1% | – | 428,456 | – | 78.0% |
| addAndClamp | 6.7% | – | 404,222 | – | 73.6% |

### qrduino

Instructions (Ir), whole run: ref 5,219,044, ctkc 7,099,157; ctk-c / ref = **1.36**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| badcheck | 65.4% | – | 4,644,396 | – | 247.0% |
| applymask | 16.6% | 1,209,246 | 1,177,692 | 0.97 | -1.7% |
| badruns | 10.0% | 475,746 | 712,308 | 1.50 | 12.6% |
| fillframe | 2.3% | – | 162,282 | – | 8.6% |
| initframe | 0.9% | 74,844 | 63,444 | 0.85 | -0.6% |
| [libc] do_lookup_x | 0.7% | 47,799 | 47,799 | 1.00 | 0.0% |

### sglib-combined

Instructions (Ir), whole run: ref 3,216,187, ctkc 5,005,070; ctk-c / ref = **1.56**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| benchmark_body | 40.7% | 1,382,270 | 2,035,914 | 1.47 | 36.5% |
| sglib_dllist_sort | 12.8% | 427,770 | 641,850 | 1.50 | 12.0% |
| sglib__rbtree_it_compute_current_elem | 10.1% | 417,120 | 507,300 | 1.22 | 5.0% |
| sglib___rbtree_add_recursive'2 | 9.0% | 466,920 | 448,260 | 0.96 | -1.0% |
| malloc_beebs | 4.5% | 171,000 | 225,000 | 1.32 | 3.0% |
| sglib___rbtree_fix_left_insertion_discrepancy | 3.3% | – | 167,340 | – | 9.3% |

### slre

Instructions (Ir), whole run: ref 3,709,430, ctkc 5,544,780; ctk-c / ref = **1.50**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| bar'2 | 37.8% | 2,478,852 | 2,097,678 | 0.85 | -20.8% |
| match_set | 21.1% | – | 1,168,164 | – | 63.6% |
| set_len | 12.3% | – | 682,317 | – | 37.2% |
| match_op | 8.7% | 567,432 | 482,628 | 0.85 | -4.6% |
| bar | 5.6% | 246,864 | 309,579 | 1.25 | 3.4% |
| get_op_len | 3.9% | – | 218,670 | – | 11.9% |

### st

Instructions (Ir), whole run: ref 293,801, ctkc 354,965; ctk-c / ref = **1.21**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| Initialize | 18.6% | – | 65,940 | – | 107.8% |
| [libc] do_lookup_x | 13.2% | 46,739 | 46,739 | 1.00 | 0.0% |
| _dl_relocate_object | 10.4% | 36,742 | 37,041 | 1.01 | 0.5% |
| [libc] _dl_lookup_symbol_x | 9.1% | 32,411 | 32,411 | 1.00 | 0.0% |
| Calc_LinCorrCoef | 7.8% | – | 27,496 | – | 45.0% |
| Calc_Var_Stddev | 5.2% | – | 18,480 | – | 30.2% |

### statemate

Instructions (Ir), whole run: ref 2,059,102, ctkc 2,799,056; ctk-c / ref = **1.36**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| FH_DU | 74.6% | 1,522,875 | 2,086,830 | 1.37 | 76.2% |
| interface | 5.0% | 80,565 | 139,515 | 1.73 | 8.0% |
| benchmark_body | 3.4% | 115,947 | 96,309 | 0.83 | -2.6% |
| generic_BLOCK_ERKENNUNG_CTRL | 2.8% | 47,160 | 78,600 | 1.67 | 4.2% |
| generic_FH_TUERMODUL_CTRL | 2.8% | 47,160 | 78,600 | 1.67 | 4.2% |
| [libc] do_lookup_x | 1.7% | 46,739 | 47,289 | 1.01 | 0.1% |

### ud

Instructions (Ir), whole run: ref 3,595,847, ctkc 3,274,795; ctk-c / ref = **0.91**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| ludcmp | 71.5% | 3,262,674 | 2,339,778 | 0.72 | 287.5% |
| benchmark_body | 21.6% | 106,504 | 708,467 | 6.65 | -187.5% |
| [libc] do_lookup_x | 1.4% | 47,289 | 46,739 | 0.99 | 0.2% |
| _dl_relocate_object | 1.1% | 36,868 | 36,950 | 1.00 | -0.0% |
| [libc] _dl_lookup_symbol_x | 1.0% | 32,792 | 32,411 | 0.99 | 0.1% |
| [libc] strcmp | 0.4% | 14,155 | 13,866 | 0.98 | 0.1% |

### wikisort

Instructions (Ir), whole run: ref 1,059,157, ctkc 7,438,269; ctk-c / ref = **7.02**

| function (ctk-c's hottest) | share of ctk-c | ref | ctkc | ctk-c / ref | share of the excess |
|---|---:|---:|---:|---:|---:|
| [runtime] ctkw_memory_copy | 33.2% | 5,472 | 2,470,680 | 451.51 | 38.6% |
| [libc] __memcpy_avx_unaligned_erms | 24.1% | 16,282 | 1,796,547 | 110.34 | 27.9% |
| InsertionSort | 22.2% | – | 1,650,432 | – | 25.9% |
| WikiMerge | 4.2% | – | 310,852 | – | 4.9% |
| TestCompare | 3.7% | – | 277,102 | – | 4.3% |
| [unknown] 0x0000000004845380 | 3.7% | 613 | 274,525 | 447.84 | 4.3% |

