## R_DrawColumn, riscv32-o2, middle
+---------+-------------------------+--------------+-----------------------------------------------------------------------------------------+
| ordinal | pass                    | instructions | delta                                                                                   |
+---------+-------------------------+--------------+-----------------------------------------------------------------------------------------+
| 0       | Annotation2MetadataPass | 89           |                                                                                         |
| 5       | SimplifyCFGPass         | 82           | op:br -3, op:i32 -2, op:select +2, op:] -1, op:load -1, op:switch -1, op:unreachable -1 |
| 6       | SROAPass                | 55           | op:store -9, intrinsics -8, op:call -8, op:load -8, op:alloca -5, op:phi +3             |
| 7       | EarlyCSEPass            | 49           | op:load -6                                                                              |
| 27      | GlobalOptPass           | 49           |                                                                                         |
| 29      | InstCombinePass         | 49           | op:or +2, op:select -2, op:ashr -1, op:lshr +1                                          |
| 30      | SimplifyCFGPass         | 47           | op:br -2                                                                                |
| 63      | TailCallElimPass        | 47           |                                                                                         |
| 65      | ReassociatePass         | 47           |                                                                                         |
| 67      | LoopSimplifyPass        | 48           | op:br +1                                                                                |
| 75      | SimplifyCFGPass         | 47           | op:br -1                                                                                |
| 77      | LoopSimplifyPass        | 48           | op:br +1                                                                                |
| 86      | GVNPass                 | 50           | op:phi +2                                                                               |
| 90      | JumpThreadingPass       | 49           | op:br -1                                                                                |
| 96      | LoopSimplifyPass        | 50           | op:br +1                                                                                |
| 100     | SimplifyCFGPass         | 49           | op:br -1                                                                                |
| 335     | LoopSimplifyPass        | 50           | op:br +1                                                                                |
| 345     | SimplifyCFGPass         | 49           | op:br -1                                                                                |
| 349     | LoopUnrollPass          | 50           | op:br +1                                                                                |
| 362     | SimplifyCFGPass         | 49           | op:br -1                                                                                |
+---------+-------------------------+--------------+-----------------------------------------------------------------------------------------+
## R_DrawColumn, riscv32-o2, backend
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                        | instructions | delta                                                                                                                              |
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
| 0       | pre-isel-intrinsic-lowering | 49           |                                                                                                                                    |
| 4       | loop-simplify               | 50           | op:br +1                                                                                                                           |
| 13      | mergeicmps                  | 54           | op:mul +2, op:add +1, op:getelementptr +1, op:phi -1, op:sub +1                                                                    |
| 26      | codegenprepare              | 53           | op:br -1                                                                                                                           |
| 140     | riscv-isel                  | 77           |                                                                                                                                    |
| 149     | early-machinelicm           | 77           |                                                                                                                                    |
| 150     | machine-cse                 | 76           | op:LUI -1                                                                                                                          |
| 154     | machine-combiner            | 76           |                                                                                                                                    |
| 164     | unreachable-mbb-elimination | 76           |                                                                                                                                    |
| 165     | livevars                    | 76           |                                                                                                                                    |
| 166     | phi-node-elimination        | 84           | op:COPY +12, op:PHI -4, op:BGEU +1, op:BLTU -1                                                                                     |
| 167     | twoaddressinstruction       | 84           |                                                                                                                                    |
| 169     | liveintervals               | 84           |                                                                                                                                    |
| 170     | register-coalescer          | 73           | op:COPY -11                                                                                                                        |
| 172     | machine-scheduler           | 73           |                                                                                                                                    |
| 173     | livedebugvars               | 73           |                                                                                                                                    |
| 181     | greedy                      | 73           |                                                                                                                                    |
| 182     | virtregrewriter             | 71           | op:COPY -2                                                                                                                         |
| 192     | prologepilog                | 84           | op:CFI_INSTRUCTION +5, op:LW +4, op:SW +4, stackLoads +4, stackStores +4, op:ADDI +2, op:ADJCALLSTACKDOWN -1, op:ADJCALLSTACKUP -1 |
| 194     | branch-folder               | 80           | op:PseudoBR -4                                                                                                                     |
| 197     | postrapseudos               | 80           | op:ADDI +3, op:COPY -3                                                                                                             |
| 517     | machine-outliner            | 53           |                                                                                                                                    |
| 518     | stack-frame-layout          | 80           |                                                                                                                                    |
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
## R_DrawSpan, riscv32-o2, middle
+---------+-------------------------+--------------+--------------------------------------------------------------------------------+
| ordinal | pass                    | instructions | delta                                                                          |
+---------+-------------------------+--------------+--------------------------------------------------------------------------------+
| 0       | Annotation2MetadataPass | 102          |                                                                                |
| 9       | SimplifyCFGPass         | 101          | op:br -4, op:select +3                                                         |
| 10      | SROAPass                | 64           | intrinsics -14, op:call -14, op:store -10, op:load -9, op:alloca -7, op:phi +3 |
| 11      | EarlyCSEPass            | 58           | op:load -6                                                                     |
| 27      | GlobalOptPass           | 58           |                                                                                |
| 32      | InstCombinePass         | 58           | op:ashr -2, op:lshr +2, op:or +2, op:select -2                                 |
| 117     | TailCallElimPass        | 58           |                                                                                |
| 119     | ReassociatePass         | 58           | op:add +1, op:or -1                                                            |
| 130     | InstCombinePass         | 58           | op:add -1, op:or +1                                                            |
| 140     | GVNPass                 | 61           | op:phi +3                                                                      |
+---------+-------------------------+--------------+--------------------------------------------------------------------------------+
## R_DrawSpan, riscv32-o2, backend
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                        | instructions | delta                                                                                                                              |
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
| 0       | pre-isel-intrinsic-lowering | 61           |                                                                                                                                    |
| 40      | mergeicmps                  | 62           | op:add +3, op:or -2, op:getelementptr +1, op:phi -1                                                                                |
| 46      | consthoist                  | 63           | op:bitcast +1                                                                                                                      |
| 216     | riscv-isel                  | 89           |                                                                                                                                    |
| 225     | early-machinelicm           | 89           |                                                                                                                                    |
| 226     | machine-cse                 | 86           | op:LUI -3                                                                                                                          |
| 230     | machine-combiner            | 86           |                                                                                                                                    |
| 240     | unreachable-mbb-elimination | 86           |                                                                                                                                    |
| 241     | livevars                    | 86           |                                                                                                                                    |
| 242     | phi-node-elimination        | 96           | op:COPY +15, op:PHI -5, op:BGEU +1, op:BLTU -1                                                                                     |
| 243     | twoaddressinstruction       | 96           |                                                                                                                                    |
| 245     | liveintervals               | 96           |                                                                                                                                    |
| 246     | register-coalescer          | 82           | op:COPY -14                                                                                                                        |
| 248     | machine-scheduler           | 82           |                                                                                                                                    |
| 249     | livedebugvars               | 82           |                                                                                                                                    |
| 257     | greedy                      | 82           |                                                                                                                                    |
| 258     | virtregrewriter             | 78           | op:COPY -4                                                                                                                         |
| 268     | prologepilog                | 91           | op:CFI_INSTRUCTION +5, op:LW +4, op:SW +4, stackLoads +4, stackStores +4, op:ADDI +2, op:ADJCALLSTACKDOWN -1, op:ADJCALLSTACKUP -1 |
| 270     | branch-folder               | 86           | op:PseudoBR -5, op:BGEU -1, op:BLTU +1                                                                                             |
| 273     | postrapseudos               | 86           | op:ADDI +1, op:COPY -1                                                                                                             |
| 517     | machine-outliner            | 63           |                                                                                                                                    |
| 524     | stack-frame-layout          | 86           |                                                                                                                                    |
+---------+-----------------------------+--------------+------------------------------------------------------------------------------------------------------------------------------------+
## R_RenderSegLoop, riscv32-o2, middle
+---------+-------------------------+--------------+------------------------------------------------------------------------------------------------------------+
| ordinal | pass                    | instructions | delta                                                                                                      |
+---------+-------------------------+--------------+------------------------------------------------------------------------------------------------------------+
| 0       | Annotation2MetadataPass | 385          |                                                                                                            |
| 13      | SimplifyCFGPass         | 376          | op:br -10, op:select +1                                                                                    |
| 14      | SROAPass                | 299          | op:load -40, op:store -20, intrinsics -16, op:call -16, op:alloca -8, op:phi +7                            |
| 15      | EarlyCSEPass            | 269          | op:load -17, op:getelementptr -6, op:sext -6, op:add -1                                                    |
| 27      | GlobalOptPass           | 269          |                                                                                                            |
| 35      | InstCombinePass         | 259          | op:sub -9, op:add +5, op:getelementptr -4, intrinsics +1, op:call +1, op:icmp -1, op:load -1, op:select -1 |
| 36      | SimplifyCFGPass         | 246          | op:br -13, op:phi -6, op:select +6                                                                         |
| 163     | EarlyCSEPass            | 229          | op:load -12, op:getelementptr -2, op:sext -2, op:add -1                                                    |
| 168     | InstCombinePass         | 227          | intrinsics +2, op:call +2, op:icmp -2, op:select -2                                                        |
| 171     | TailCallElimPass        | 227          |                                                                                                            |
| 173     | ReassociatePass         | 227          |                                                                                                            |
| 183     | SimplifyCFGPass         | 230          | op:load +2, op:br -1, op:icmp +1, op:phi +1                                                                |
| 184     | InstCombinePass         | 229          | op:load -1                                                                                                 |
| 185     | LoopSimplifyPass        | 231          | op:br +2                                                                                                   |
| 194     | GVNPass                 | 233          | op:phi +4, op:load -2                                                                                      |
| 198     | JumpThreadingPass       | 232          | op:br -1                                                                                                   |
| 204     | LoopSimplifyPass        | 233          | op:br +1                                                                                                   |
| 208     | SimplifyCFGPass         | 231          | op:phi +5, op:getelementptr -4, op:store -4, op:br +1                                                      |
| 209     | InstCombinePass         | 230          | op:phi -1                                                                                                  |
| 395     | LoopSimplifyPass        | 231          | op:br +1                                                                                                   |
| 405     | SimplifyCFGPass         | 230          | op:br -1                                                                                                   |
| 409     | LoopUnrollPass          | 231          | op:br +1                                                                                                   |
| 422     | SimplifyCFGPass         | 230          | op:br -1                                                                                                   |
+---------+-------------------------+--------------+------------------------------------------------------------------------------------------------------------+
## R_RenderSegLoop, riscv32-o2, backend
+---------+-----------------------------+--------------+-----------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                        | instructions | delta                                                                                                                                   |
+---------+-----------------------------+--------------+-----------------------------------------------------------------------------------------------------------------------------------------+
| 0       | pre-isel-intrinsic-lowering | 230          |                                                                                                                                         |
| 58      | loop-simplify               | 231          | op:br +1                                                                                                                                |
| 73      | consthoist                  | 232          | op:bitcast +1                                                                                                                           |
| 80      | codegenprepare              | 231          | op:br -1                                                                                                                                |
| 292     | riscv-isel                  | 338          |                                                                                                                                         |
| 293     | finalize-isel               | 345          | op:PHI +7, op:Select_GPR_Using_CC_GPR -7, op:BLT +6, op:BLTU +1                                                                         |
| 301     | early-machinelicm           | 309          | op:LUI -33, op:ADDI -3                                                                                                                  |
| 302     | machine-cse                 | 299          | op:ADDI -6, op:LUI -2, op:SLLI -2                                                                                                       |
| 303     | machine-sink                | 299          | op:BEQ -1, op:BNE +1                                                                                                                    |
| 316     | unreachable-mbb-elimination | 299          |                                                                                                                                         |
| 317     | livevars                    | 299          |                                                                                                                                         |
| 318     | phi-node-elimination        | 339          | op:COPY +57, op:PHI -17, op:BEQ -3, op:BNE +3, op:BGE -1, op:BLT +1                                                                     |
| 319     | twoaddressinstruction       | 339          |                                                                                                                                         |
| 321     | liveintervals               | 339          |                                                                                                                                         |
| 322     | register-coalescer          | 285          | op:COPY -55, op:ADDI +1                                                                                                                 |
| 324     | machine-scheduler           | 285          |                                                                                                                                         |
| 325     | livedebugvars               | 285          |                                                                                                                                         |
| 333     | greedy                      | 304          | op:LUI +14, op:LW +2, op:SW +2, stackLoads +2, stackStores +2, op:ADDI +1                                                               |
| 334     | virtregrewriter             | 295          | op:COPY -9                                                                                                                              |
| 344     | prologepilog                | 323          | op:CFI_INSTRUCTION +14, op:LW +13, op:SW +13, stackLoads +13, stackStores +13, op:ADJCALLSTACKDOWN -7, op:ADJCALLSTACKUP -7, op:ADDI +2 |
| 346     | branch-folder               | 305          | op:PseudoBR -16, op:BEQ +3, op:BNE -3, op:ADDI -2, op:BGE +1, op:BLT -1                                                                 |
| 349     | postrapseudos               | 305          | op:ADDI +9, op:COPY -9                                                                                                                  |
| 354     | block-placement             | 306          | op:BGE +1, op:BLT -1, op:PseudoBR +1                                                                                                    |
| 358     | branch-relaxation           | 306          |                                                                                                                                         |
| 517     | machine-outliner            | 231          |                                                                                                                                         |
| 530     | stack-frame-layout          | 306          |                                                                                                                                         |
+---------+-----------------------------+--------------+-----------------------------------------------------------------------------------------------------------------------------------------+
## R_StoreWallRange, riscv32-o2, middle
+---------+--------------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                           | instructions | delta                                                                                                                                                                               |
+---------+--------------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------+
| 0       | Annotation2MetadataPass        | 916          |                                                                                                                                                                                     |
| 17      | SimplifyCFGPass                | 898          | op:br -16, op:select +4, op:i32 -2, op:] -1, op:load -1, op:switch -1, op:unreachable -1                                                                                            |
| 18      | SROAPass                       | 821          | op:load -40, op:store -18, intrinsics -12, op:call -12, op:alloca -9, op:phi +2                                                                                                     |
| 19      | EarlyCSEPass                   | 763          | op:load -32, op:getelementptr -26                                                                                                                                                   |
| 25      | IPSCCPPass                     | 763          |                                                                                                                                                                                     |
| 27      | GlobalOptPass                  | 763          |                                                                                                                                                                                     |
| 38      | InstCombinePass                | 719          | op:load -26, op:sext -12, op:phi +3, op:store -3, op:sub -3, intrinsics +2, op:add +2, op:call +2, op:getelementptr -2, op:icmp -2, op:mul -2, op:select -2, op:shl +2, op:trunc -1 |
| 39      | SimplifyCFGPass                | 714          | op:br -9, op:select +4, op:or +1, op:phi -1                                                                                                                                         |
| 213     | InlinerPass                    | 796          | op:getelementptr +22, op:store +16, op:load +14, intrinsics +10, op:br +10, op:call +8, op:icmp +6, op:phi +4, op:add +2                                                            |
| 217     | EarlyCSEPass                   | 693          | op:load -79, op:getelementptr -21, op:sext -2, op:icmp -1                                                                                                                           |
| 219     | JumpThreadingPass              | 691          | op:br -2                                                                                                                                                                            |
| 220     | CorrelatedValuePropagationPass | 691          |                                                                                                                                                                                     |
| 222     | InstCombinePass                | 691          | op:select -3, op:zext +3                                                                                                                                                            |
| 225     | TailCallElimPass               | 691          |                                                                                                                                                                                     |
| 227     | ReassociatePass                | 693          | op:add +3, op:sub -1                                                                                                                                                                |
| 229     | LoopSimplifyPass               | 697          | op:br +4                                                                                                                                                                            |
| 243     | SimplifyCFGPass                | 693          | op:br -4                                                                                                                                                                            |
| 244     | InstCombinePass                | 691          | op:add -3, op:sub +1                                                                                                                                                                |
| 245     | LoopSimplifyPass               | 695          | op:br +4                                                                                                                                                                            |
| 258     | GVNPass                        | 694          | op:load -23, op:phi +22, op:br +1, op:sub -1                                                                                                                                        |
| 260     | BDCEPass                       | 693          | op:getelementptr -1                                                                                                                                                                 |
| 261     | InstCombinePass                | 690          | op:or -1, op:phi -1, op:sext -1                                                                                                                                                     |
| 262     | JumpThreadingPass              | 688          | op:br -2                                                                                                                                                                            |
| 266     | DSEPass                        | 685          | op:store -3                                                                                                                                                                         |
| 268     | LoopSimplifyPass               | 687          | op:br +2                                                                                                                                                                            |
| 273     | SimplifyCFGPass                | 676          | op:br -8, op:store -7, op:phi +6, op:getelementptr -2, op:add -1, op:select +1                                                                                                      |
| 274     | InstCombinePass                | 673          | op:phi -2, op:or -1                                                                                                                                                                 |
| 425     | LoopSimplifyPass               | 677          | op:br +4                                                                                                                                                                            |
| 437     | SimplifyCFGPass                | 671          | op:br -6                                                                                                                                                                            |
| 441     | LoopUnrollPass                 | 675          | op:br +4                                                                                                                                                                            |
| 455     | SimplifyCFGPass                | 671          | op:br -4                                                                                                                                                                            |
+---------+--------------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------+
## R_StoreWallRange, riscv32-o2, backend
+---------+-----------------------------+--------------+--------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                        | instructions | delta                                                                                                                                |
+---------+-----------------------------+--------------+--------------------------------------------------------------------------------------------------------------------------------------+
| 0       | pre-isel-intrinsic-lowering | 671          |                                                                                                                                      |
| 85      | loop-simplify               | 675          | op:br +4                                                                                                                             |
| 96      | mergeicmps                  | 685          | op:add +4, op:getelementptr +2, op:phi +2, op:sub +2                                                                                 |
| 109     | codegenprepare              | 696          | op:getelementptr +13, op:br -2                                                                                                       |
| 368     | riscv-isel                  | 904          |                                                                                                                                      |
| 369     | finalize-isel               | 915          | op:PHI +11, op:Select_GPR_Using_CC_GPR -11, op:BLT +8, op:BLTU +2, op:BEQ +1                                                         |
| 376     | dead-mi-elimination         | 911          | op:COPY -4                                                                                                                           |
| 377     | early-machinelicm           | 911          |                                                                                                                                      |
| 378     | machine-cse                 | 892          | op:LUI -12, op:ADDI -4, op:SLLI -2, op:COPY -1                                                                                       |
| 379     | machine-sink                | 893          | op:BEQ -2, op:BGEU +2, op:BLTU -2, op:BNE +2, op:PseudoBR +1                                                                         |
| 382     | machine-combiner            | 893          |                                                                                                                                      |
| 384     | riscv-merge-base-offset     | 891          | op:ADD -1, op:LUI -1                                                                                                                 |
| 392     | unreachable-mbb-elimination | 891          |                                                                                                                                      |
| 393     | livevars                    | 891          |                                                                                                                                      |
| 394     | phi-node-elimination        | 996          | op:COPY +151, op:PHI -46, op:BEQ +3, op:BNE -3                                                                                       |
| 395     | twoaddressinstruction       | 996          |                                                                                                                                      |
| 397     | liveintervals               | 996          |                                                                                                                                      |
| 398     | register-coalescer          | 846          | op:COPY -153, op:ADDI +2, op:LUI +1                                                                                                  |
| 400     | machine-scheduler           | 846          |                                                                                                                                      |
| 401     | livedebugvars               | 846          |                                                                                                                                      |
| 409     | greedy                      | 846          |                                                                                                                                      |
| 410     | virtregrewriter             | 808          | op:COPY -38                                                                                                                          |
| 413     | machine-cp                  | 807          | op:COPY -1                                                                                                                           |
| 418     | postra-machine-sink         | 807          |                                                                                                                                      |
| 420     | prologepilog                | 796          | op:ADJCALLSTACKDOWN -19, op:ADJCALLSTACKUP -19, op:CFI_INSTRUCTION +9, op:LW +8, op:SW +8, stackLoads +8, stackStores +8, op:ADDI +2 |
| 422     | branch-folder               | 750          | op:PseudoBR -46, op:BEQ -3, op:BNE +3, op:BGE -1, op:BLT +1                                                                          |
| 424     | machine-cp                  | 750          |                                                                                                                                      |
| 425     | postrapseudos               | 750          | op:ADDI +37, op:COPY -37                                                                                                             |
| 430     | block-placement             | 757          | op:BGE +9, op:BLT -2, op:BEQ -1, op:BNE +1                                                                                           |
| 434     | branch-relaxation           | 757          |                                                                                                                                      |
| 517     | machine-outliner            | 696          |                                                                                                                                      |
| 536     | stack-frame-layout          | 757          |                                                                                                                                      |
+---------+-----------------------------+--------------+--------------------------------------------------------------------------------------------------------------------------------------+
## R_MapPlane, riscv32-o2, middle
+---------+-------------------------+--------------+-------------------------------------------------------------------------------------------------------------+
| ordinal | pass                    | instructions | delta                                                                                                       |
+---------+-------------------------+--------------+-------------------------------------------------------------------------------------------------------------+
| 0       | Annotation2MetadataPass | 145          |                                                                                                             |
| 21      | SimplifyCFGPass         | 144          | op:br -3, op:select +2                                                                                      |
| 22      | SROAPass                | 89           | op:load -32, op:store -9, intrinsics -8, op:call -8, op:alloca -7, op:phi +1                                |
| 23      | EarlyCSEPass            | 86           | op:load -2, op:getelementptr -1                                                                             |
| 27      | GlobalOptPass           | 86           |                                                                                                             |
| 41      | InstCombinePass         | 85           | op:phi +2, op:select -2, op:store -2, intrinsics +1, op:add +1, op:call +1, op:icmp -1, op:or +1, op:sub -1 |
| 42      | SimplifyCFGPass         | 86           | op:br -3, op:select +2, op:xor +2                                                                           |
| 282     | EarlyCSEPass            | 85           | op:load -1                                                                                                  |
| 287     | InstCombinePass         | 83           | op:xor -2                                                                                                   |
| 290     | TailCallElimPass        | 83           |                                                                                                             |
| 292     | ReassociatePass         | 83           |                                                                                                             |
+---------+-------------------------+--------------+-------------------------------------------------------------------------------------------------------------+
## R_MapPlane, riscv32-o2, backend
+---------+-----------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------+
| ordinal | pass                        | instructions | delta                                                                                                                               |
+---------+-----------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------+
| 0       | pre-isel-intrinsic-lowering | 83           |                                                                                                                                     |
| 444     | riscv-isel                  | 173          |                                                                                                                                     |
| 445     | finalize-isel               | 174          | op:BLTU +1, op:PHI +1, op:Select_GPR_Using_CC_GPR -1                                                                                |
| 454     | machine-cse                 | 172          | op:SLLI -2                                                                                                                          |
| 455     | machine-sink                | 172          |                                                                                                                                     |
| 458     | machine-combiner            | 172          | op:ADD -1, op:SUB +1                                                                                                                |
| 468     | unreachable-mbb-elimination | 172          |                                                                                                                                     |
| 469     | livevars                    | 172          |                                                                                                                                     |
| 470     | phi-node-elimination        | 180          | op:COPY +12, op:PHI -4                                                                                                              |
| 471     | twoaddressinstruction       | 180          |                                                                                                                                     |
| 473     | liveintervals               | 180          |                                                                                                                                     |
| 474     | register-coalescer          | 166          | op:COPY -15, op:ADDI +1                                                                                                             |
| 476     | machine-scheduler           | 166          |                                                                                                                                     |
| 477     | livedebugvars               | 166          |                                                                                                                                     |
| 485     | greedy                      | 166          |                                                                                                                                     |
| 486     | virtregrewriter             | 156          | op:COPY -10                                                                                                                         |
| 489     | machine-cp                  | 156          |                                                                                                                                     |
| 496     | prologepilog                | 172          | op:CFI_INSTRUCTION +10, op:LW +9, op:SW +9, stackLoads +9, stackStores +9, op:ADJCALLSTACKDOWN -7, op:ADJCALLSTACKUP -7, op:ADDI +2 |
| 498     | branch-folder               | 166          | op:PseudoBR -6                                                                                                                      |
| 501     | postrapseudos               | 166          | op:ADDI +15, op:COPY -15                                                                                                            |
| 506     | block-placement             | 166          | op:BEQ -1, op:BNE +1                                                                                                                |
| 510     | branch-relaxation           | 166          |                                                                                                                                     |
| 517     | machine-outliner            | 83           |                                                                                                                                     |
| 542     | stack-frame-layout          | 166          |                                                                                                                                     |
+---------+-----------------------------+--------------+-------------------------------------------------------------------------------------------------------------------------------------+
