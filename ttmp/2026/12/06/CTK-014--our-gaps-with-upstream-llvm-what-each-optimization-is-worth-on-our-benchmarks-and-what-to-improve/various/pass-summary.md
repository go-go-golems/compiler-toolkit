#### sqlite3VdbeExec (sqlite)

middle end, first print → last: instructions 13591 → 11825, blocks 1799 → 2050, calls 416 → 471

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| InlinerPass | 2 | 2 | 4967 | 1016 | 62 | op:br +1014, op:load +911, op:getelementptr +856, op:icmp +594, op:store +397, op:phi +260, op:and +201, op:ca |
| LCSSAPass | 8 | 8 | 5807 | 0 | 0 | op:phi +5807 |
| SROAPass | 3 | 3 | -4307 | 0 | 0 | op:load -2810, op:store -901, intrinsics -591, op:call -591, op:alloca -309, op:phi +304 |
| InstCombinePass | 12 | 12 | -4168 | 0 | 0 | op:phi -3704, op:i8 +198, op:i32 -196, op:zext -188, op:getelementptr -65, op:trunc -54, op:add -39, op:sub -3 |
| SimplifyCFGPass | 11 | 11 | -2184 | -1437 | -4 | op:br -1421, op:phi -779, op:select +93, op:i32 -32, op:load -15, op:] -14, op:switch -14, op:add +8, op:call  |
| GVNPass | 2 | 2 | -1582 | 21 | 0 | op:phi -1333, op:getelementptr -230, op:load -26, op:br +21, op:icmp -8, op:and -3, op:add -1, op:mul -1, op:t |
| LoopSimplifyPass | 7 | 7 | 755 | 740 | 0 | op:br +740, op:phi +15 |
| LoopUnrollPass | 1 | 1 | 1209 | 174 | 0 | op:phi +775, op:br +174, op:getelementptr +78, op:add +60, op:store +40, op:icmp +38, op:load +12, op:and +11, |

#### inflate_fast (zlib-inflate)

middle end, first print → last: instructions 815 → 720, blocks 66 → 66, calls 0 → 0

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| LoopUnrollPass | 1 | 1 | 391 | 43 | 0 | op:phi +113, op:getelementptr +88, op:load +44, op:store +44, op:br +43, op:add +25, op:icmp +20, op:sub +7, o |
| SROAPass | 1 | 1 | -367 | 0 | 0 | op:load -240, op:store -117, op:phi +55, intrinsics -42, op:call -42, op:alloca -23 |
| LCSSAPass | 5 | 5 | 219 | 0 | 0 | op:phi +219 |
| InstCombinePass | 6 | 6 | -171 | 0 | 0 | op:phi -152, op:sub -19, op:icmp -7, op:xor +7, op:add -3, op:getelementptr +2, op:or +2, op:and +1, op:shl -1 |
| SimplifyCFGPass | 6 | 5 | -73 | -64 | 0 | op:br -64, op:phi -19, op:store -5, op:load +4, op:zext +4, op:getelementptr -3, op:icmp +3, op:lshr +2, op:se |
| InstSimplifyPass | 1 | 1 | -57 | 0 | 0 | op:phi -57 |
| LoopSimplifyPass | 4 | 4 | 25 | 25 | 0 | op:br +25 |
| GVNPass | 1 | 1 | -40 | 0 | 0 | op:phi -40 |

#### inflate (zlib-inflate)

middle end, first print → last: 

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|

#### longest_match (zlib-deflate)

middle end, first print → last: instructions 355 → 159, blocks 30 → 26, calls 0 → 0

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| SROAPass | 1 | 1 | -147 | 0 | 0 | op:load -79, op:store -45, intrinsics -24, op:call -24, op:phi +17, op:alloca -16 |
| InstCombinePass | 6 | 6 | -60 | 0 | 0 | op:phi -32, op:zext -24, op:sub -6, op:select -4, intrinsics +3, op:add +3, op:call +3, op:icmp -3, op:getelem |
| SimplifyCFGPass | 6 | 5 | 31 | 1 | 0 | op:getelementptr +14, op:phi +10, op:select +6, op:br +1 |
| EarlyCSEPass | 2 | 2 | -24 | 0 | 0 | op:getelementptr -13, op:load -10, op:sub -1 |
| LCSSAPass | 3 | 3 | 24 | 0 | 0 | op:phi +24 |
| JumpThreadingPass | 1 | 1 | -8 | -8 | 0 | op:br -8 |
| GVNPass | 1 | 1 | -15 | 0 | 0 | op:phi -8, op:getelementptr -7 |
| LoopUnrollPass | 1 | 1 | 9 | 1 | 0 | op:phi +8, op:br +1 |

#### core_state_transition (coremark-core_state)

middle end, first print → last: instructions 219 → 89, blocks 36 → 22, calls 6 → 0

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| SimplifyCFGPass | 6 | 5 | -57 | -19 | 0 | op:br -21, op:add -11, op:store -11, op:load -10, op:phi -7, op:i8 +5, op:icmp -4, op:] +2, op:or -2, op:switc |
| SROAPass | 1 | 1 | -69 | 0 | 0 | op:load -40, op:store -23, intrinsics -6, op:call -6, op:alloca -5, op:phi +5 |
| InlinerPass | 1 | 1 | 12 | 0 | -6 | op:add +6, op:call -6, op:icmp +6, op:zext +6 |
| LCSSAPass | 5 | 5 | 30 | 0 | 0 | op:phi +30 |
| InstCombinePass | 6 | 6 | -29 | 0 | 0 | op:phi -15, op:icmp -7, op:zext -7, op:select -3, op:or +2, op:and +1 |
| EarlyCSEPass | 1 | 1 | -12 | 0 | 0 | op:zext -10, op:getelementptr -1, op:load -1 |
| GVNPass | 1 | 1 | -11 | 0 | 0 | op:getelementptr -7, op:phi -4 |
| LoopSimplifyPass | 4 | 4 | 4 | 4 | 0 | op:br +4 |

#### crcu8 (coremark-core_util)

middle end, first print → last: instructions 76 → 63, blocks 10 → 1, calls 0 → 0

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| GVNPass | 1 | 1 | 47 | -2 | 0 | op:xor +14, op:lshr +13, op:and +7, op:select +7, op:trunc +7, op:icmp +6, op:phi -4, op:br -2, op:add -1 |
| SROAPass | 1 | 1 | -32 | 0 | 0 | op:store -15, op:load -12, intrinsics -6, op:call -6, op:phi +6, op:alloca -5 |
| InstCombinePass | 4 | 4 | -23 | -1 | 0 | op:zext -8, op:trunc -6, op:and -2, op:phi -2, op:br -1, op:icmp -1, op:or -1, op:select -1, op:xor -1 |
| SimplifyCFGPass | 2 | 1 | -6 | -6 | 0 | op:br -6, op:phi -2, op:select +2 |
| LCSSAPass | 2 | 2 | 2 | 0 | 0 | op:phi +2 |
| EarlyCSEPass | 1 | 1 | -1 | 0 | 0 | op:zext -1 |
| IPSCCPPass | 1 | 1 | 0 | 0 | 0 | op:ashr -2, op:lshr +2 |
| GlobalOptPass | 1 | 1 | 0 | 0 | 0 |  |

#### core_list_find (coremark-core_list_join)

middle end, first print → last: instructions 60 → 31, blocks 10 → 9, calls 0 → 0

| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |
|---|---:|---:|---:|---:|---:|---|
| SimplifyCFGPass | 6 | 5 | -21 | -14 | 0 | op:br -14, op:phi -8, op:icmp +1 |
| LoopSimplifyPass | 4 | 4 | 20 | 12 | 0 | op:br +12, op:phi +8 |
| SROAPass | 1 | 1 | -18 | 0 | 0 | op:load -12, op:store -6, op:alloca -3, op:phi +3 |
| LoopUnrollPass | 1 | 1 | 5 | 3 | 0 | op:br +3, op:phi +2 |
| EarlyCSEPass | 2 | 2 | -6 | 0 | 0 | op:getelementptr -5, op:load -1 |
| JumpThreadingPass | 1 | 1 | -4 | -2 | 0 | op:br -2, op:phi -2 |
| InstCombinePass | 1 | 1 | -5 | 0 | 0 | op:sext -5 |
| IPSCCPPass | 1 | 1 | 0 | 0 | 0 |  |

