/// @use-src 0:"fixture.sol"
object "Sum_36" {
    code {
        /// @src 0:56:280  "contract Sum {..."
        mstore(64, memoryguard(128))
        if callvalue() { revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() }
        constructor_Sum_36()
        let _1 := allocate_unbounded()
        codecopy(_1, dataoffset("Sum_36_deployed"), datasize("Sum_36_deployed"))
        return(_1, datasize("Sum_36_deployed"))
        function allocate_unbounded() -> memPtr {
            memPtr := mload(64)
        }
        function revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() {
            revert(0, 0)
        }
        /// @src 0:56:280  "contract Sum {..."
        function constructor_Sum_36() {
            /// @src 0:56:280  "contract Sum {..."
        }
        /// @src 0:56:280  "contract Sum {..."
    }
    /// @use-src 0:"fixture.sol"
    object "Sum_36_deployed" {
        code {
            /// @src 0:56:280  "contract Sum {..."
            mstore(64, memoryguard(128))
            if gt(calldatasize(), 3)
            {
                let selector := shift_right_224_unsigned(calldataload(0))
                switch selector
                case 0x0194db8e
                {
                    // sum(uint256[])
                    external_fun_sum_35()
                }
                default {}
            }
            revert_error_42b3090547df1d2001c96683413b8cf91c1b902ef5e3cb8d9f6f304cf7446f74()
            function shift_right_224_unsigned(value) -> newValue {
                newValue := shr(224, value)
            }
            function allocate_unbounded() -> memPtr {
                memPtr := mload(64)
            }
            function revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() {
                revert(0, 0)
            }
            function revert_error_dbdddcbe895c83990c08b3492a0e83918d802a52331272ac6fdb6a7c4aea3b1b() {
                revert(0, 0)
            }
            function revert_error_c1322bf8034eace5e0b5c7295db60986aa89aae5e0ea0873e4689e076861a5db() {
                revert(0, 0)
            }
            function revert_error_1b9f4a0a5773e33b91aa01db23bf8c55fce1411167c872835e7fa00a4f17d46d() {
                revert(0, 0)
            }
            function revert_error_15abf5612cd996bc235ba1e55a4a30ac60e6bb601ff7ba4ad3f179b6be8d0490() {
                revert(0, 0)
            }
            function revert_error_81385d8c0b31fffe14be1da910c8bd3a80be4cfa248e04f42ec0faea3132a8ef() {
                revert(0, 0)
            }
            // uint256[]
            function abi_decode_t_array$_t_uint256_$dyn_calldata_ptr(offset, end) -> arrayPos, length {
                if iszero(slt(add(offset, 0x1f), end)) { revert_error_1b9f4a0a5773e33b91aa01db23bf8c55fce1411167c872835e7fa00a4f17d46d() }
                length := calldataload(offset)
                if gt(length, 0xffffffffffffffff) { revert_error_15abf5612cd996bc235ba1e55a4a30ac60e6bb601ff7ba4ad3f179b6be8d0490() }
                arrayPos := add(offset, 0x20)
                if gt(add(arrayPos, mul(length, 0x20)), end) { revert_error_81385d8c0b31fffe14be1da910c8bd3a80be4cfa248e04f42ec0faea3132a8ef() }
            }
            function abi_decode_tuple_t_array$_t_uint256_$dyn_calldata_ptr(headStart, dataEnd) -> value0, value1 {
                if slt(sub(dataEnd, headStart), 32) { revert_error_dbdddcbe895c83990c08b3492a0e83918d802a52331272ac6fdb6a7c4aea3b1b() }
                {
                    let offset := calldataload(add(headStart, 0))
                    if gt(offset, 0xffffffffffffffff) { revert_error_c1322bf8034eace5e0b5c7295db60986aa89aae5e0ea0873e4689e076861a5db() }
                    value0, value1 := abi_decode_t_array$_t_uint256_$dyn_calldata_ptr(add(headStart, offset), dataEnd)
                }
            }
            function cleanup_t_uint256(value) -> cleaned {
                cleaned := value
            }
            function abi_encode_t_uint256_to_t_uint256_fromStack(value, pos) {
                mstore(pos, cleanup_t_uint256(value))
            }
            function abi_encode_tuple_t_uint256__to_t_uint256__fromStack(headStart , value0) -> tail {
                tail := add(headStart, 32)
                abi_encode_t_uint256_to_t_uint256_fromStack(value0,  add(headStart, 0))
            }
            function external_fun_sum_35() {
                if callvalue() { revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() }
                let param_0, param_1 :=  abi_decode_tuple_t_array$_t_uint256_$dyn_calldata_ptr(4, calldatasize())
                let ret_0 :=  fun_sum_35(param_0, param_1)
                let memPos := allocate_unbounded()
                let memEnd := abi_encode_tuple_t_uint256__to_t_uint256__fromStack(memPos , ret_0)
                return(memPos, sub(memEnd, memPos))
            }
            function revert_error_42b3090547df1d2001c96683413b8cf91c1b902ef5e3cb8d9f6f304cf7446f74() {
                revert(0, 0)
            }
            function zero_value_for_split_t_uint256() -> ret {
                ret := 0
            }
            function increment_wrapping_t_uint256(value) -> ret {
                ret := cleanup_t_uint256(add(value, 1))
            }
            function array_length_t_array$_t_uint256_$dyn_calldata_ptr(value, len) -> length {
                length := len
            }
            function panic_error_0x32() {
                mstore(0, 35408467139433450592217433187231851964531694900788300625387963629091585785856)
                mstore(4, 0x32)
                revert(0, 0x24)
            }
            function calldata_array_index_access_t_array$_t_uint256_$dyn_calldata_ptr(base_ref, length, index) -> addr {
                if iszero(lt(index, length)) { panic_error_0x32() }
                addr := add(base_ref, mul(index, 32))
            }
            function validator_revert_t_uint256(value) {
                if iszero(eq(value, cleanup_t_uint256(value))) { revert(0, 0) }
            }
            function read_from_calldatat_uint256(ptr) -> returnValue {
                let value := calldataload(ptr)
                validator_revert_t_uint256(value)
                returnValue :=
                value
            }
            function cleanup_t_rational_0_by_1(value) -> cleaned {
                cleaned := value
            }
            function identity(value) -> ret {
                ret := value
            }
            function convert_t_rational_0_by_1_to_t_uint256(value) -> converted {
                converted := cleanup_t_uint256(identity(cleanup_t_rational_0_by_1(value)))
            }
            function panic_error_0x11() {
                mstore(0, 35408467139433450592217433187231851964531694900788300625387963629091585785856)
                mstore(4, 0x11)
                revert(0, 0x24)
            }
            function checked_add_t_uint256(x, y) -> sum {
                x := cleanup_t_uint256(x)
                y := cleanup_t_uint256(y)
                sum := add(x, y)
                if gt(x, sum) { panic_error_0x11() }
            }
            /// @ast-id 35
            /// @src 0:75:278  "function sum(uint256[] calldata xs) external pure returns (uint256 total) {..."
            function fun_sum_35(var_xs_4_offset, var_xs_4_length) -> var_total_7 {
                /// @src 0:134:147  "uint256 total"
                let zero_t_uint256_1 := zero_value_for_split_t_uint256()
                var_total_7 := zero_t_uint256_1
                /// @src 0:159:272  "for (uint256 i; i < xs.length; ++i) {..."
                for {
                    /// @src 0:164:173  "uint256 i"
                    let var_i_10
                    let zero_t_uint256_2 := zero_value_for_split_t_uint256()
                    var_i_10 := zero_t_uint256_2
                    } 1 {
                    /// @src 0:190:193  "++i"
                    let _4 := var_i_10
                    let _3 := increment_wrapping_t_uint256(_4)
                    var_i_10 := _3
                    let expr_17 := _3
                }
                {
                    /// @src 0:175:176  "i"
                    let _5 := var_i_10
                    let expr_12 := _5
                    /// @src 0:179:181  "xs"
                    let _6_offset := var_xs_4_offset
                    let _6_length := var_xs_4_length
                    let expr_13_offset := _6_offset
                    let expr_13_length := _6_length
                    /// @src 0:179:188  "xs.length"
                    let expr_14 := array_length_t_array$_t_uint256_$dyn_calldata_ptr(expr_13_offset, expr_13_length)
                    /// @src 0:175:188  "i < xs.length"
                    let expr_15 := lt(cleanup_t_uint256(expr_12), cleanup_t_uint256(expr_14))
                    if iszero(expr_15) { break }
                    /// @src 0:213:215  "xs"
                    let _7_offset := var_xs_4_offset
                    let _7_length := var_xs_4_length
                    let expr_19_offset := _7_offset
                    let expr_19_length := _7_length
                    /// @src 0:216:217  "i"
                    let _8 := var_i_10
                    let expr_20 := _8
                    /// @src 0:213:218  "xs[i]"
                    let expr_21 := read_from_calldatat_uint256(calldata_array_index_access_t_array$_t_uint256_$dyn_calldata_ptr(expr_19_offset, expr_19_length, expr_20))
                    /// @src 0:222:223  "0"
                    let expr_22 := 0x00
                    /// @src 0:213:223  "xs[i] == 0"
                    let expr_23 := eq(cleanup_t_uint256(expr_21), convert_t_rational_0_by_1_to_t_uint256(expr_22))
                    /// @src 0:209:233  "if (xs[i] == 0) continue"
                    if expr_23 {
                        /// @src 0:225:233  "continue"
                        continue
                        /// @src 0:209:233  "if (xs[i] == 0) continue"
                    }
                    /// @src 0:256:258  "xs"
                    let _9_offset := var_xs_4_offset
                    let _9_length := var_xs_4_length
                    let expr_27_offset := _9_offset
                    let expr_27_length := _9_length
                    /// @src 0:259:260  "i"
                    let _10 := var_i_10
                    let expr_28 := _10
                    /// @src 0:256:261  "xs[i]"
                    let expr_29 := read_from_calldatat_uint256(calldata_array_index_access_t_array$_t_uint256_$dyn_calldata_ptr(expr_27_offset, expr_27_length, expr_28))
                    /// @src 0:247:261  "total += xs[i]"
                    let _11 := var_total_7
                    let expr_30 := checked_add_t_uint256(_11, expr_29)
                    var_total_7 := expr_30
                }
            }
            /// @src 0:56:280  "contract Sum {..."
        }
        data ".metadata" hex""
    }
}
