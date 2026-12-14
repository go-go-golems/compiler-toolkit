/// @use-src 0:"fixture.sol"
object "Counter_25" {
    code {
        /// @src 0:56:239  "contract Counter {..."
        mstore(64, memoryguard(128))
        if callvalue() { revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() }

        constructor_Counter_25()

        let _1 := allocate_unbounded()
        codecopy(_1, dataoffset("Counter_25_deployed"), datasize("Counter_25_deployed"))

        return(_1, datasize("Counter_25_deployed"))

        function allocate_unbounded() -> memPtr {
            memPtr := mload(64)
        }

        function revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() {
            revert(0, 0)
        }

        /// @src 0:56:239  "contract Counter {..."
        function constructor_Counter_25() {

            /// @src 0:56:239  "contract Counter {..."

        }
        /// @src 0:56:239  "contract Counter {..."

    }
    /// @use-src 0:"fixture.sol"
    object "Counter_25_deployed" {
        code {
            /// @src 0:56:239  "contract Counter {..."
            mstore(64, memoryguard(128))

            if gt(calldatasize(), 3)
            {
                let selector := shift_right_224_unsigned(calldataload(0))
                switch selector

                case 0xb20eb4c4
                {
                    // bump(uint256)

                    external_fun_bump_24()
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

            function cleanup_t_uint256(value) -> cleaned {
                cleaned := value
            }

            function validator_revert_t_uint256(value) {
                if iszero(eq(value, cleanup_t_uint256(value))) { revert(0, 0) }
            }

            function abi_decode_t_uint256(offset, end) -> value {
                value := calldataload(offset)
                validator_revert_t_uint256(value)
            }

            function abi_decode_tuple_t_uint256(headStart, dataEnd) -> value0 {
                if slt(sub(dataEnd, headStart), 32) { revert_error_dbdddcbe895c83990c08b3492a0e83918d802a52331272ac6fdb6a7c4aea3b1b() }

                {

                    let offset := 0

                    value0 := abi_decode_t_uint256(add(headStart, offset), dataEnd)
                }

            }

            function abi_encode_t_uint256_to_t_uint256_fromStack(value, pos) {
                mstore(pos, cleanup_t_uint256(value))
            }

            function abi_encode_tuple_t_uint256__to_t_uint256__fromStack(headStart , value0) -> tail {
                tail := add(headStart, 32)

                abi_encode_t_uint256_to_t_uint256_fromStack(value0,  add(headStart, 0))

            }

            function external_fun_bump_24() {

                if callvalue() { revert_error_ca66f745a3ce8ff40e2ccaf1ad45db7774001b90d25810abd9040049be7bf4bb() }
                let param_0 :=  abi_decode_tuple_t_uint256(4, calldatasize())
                let ret_0 :=  fun_bump_24(param_0)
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

            function cleanup_t_rational_0_by_1(value) -> cleaned {
                cleaned := value
            }

            function identity(value) -> ret {
                ret := value
            }

            function convert_t_rational_0_by_1_to_t_uint256(value) -> converted {
                converted := cleanup_t_uint256(identity(cleanup_t_rational_0_by_1(value)))
            }

            function shift_right_0_unsigned(value) -> newValue {
                newValue := shr(0, value)
            }

            function cleanup_from_storage_t_uint256(value) -> cleaned {
                cleaned := value
            }

            function extract_from_storage_value_offset_0_t_uint256(slot_value) -> value {
                value := cleanup_from_storage_t_uint256(shift_right_0_unsigned(slot_value))
            }

            function read_from_storage_split_offset_0_t_uint256(slot) -> value {
                value := extract_from_storage_value_offset_0_t_uint256(sload(slot))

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

            function shift_left_0(value) -> newValue {
                newValue := shl(0, value)
            }

            function update_byte_slice_32_shift_0(value, toInsert) -> result {
                let mask := 0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff
                toInsert := shift_left_0(toInsert)
                value := and(value, not(mask))
                result := or(value, and(toInsert, mask))
            }

            function convert_t_uint256_to_t_uint256(value) -> converted {
                converted := cleanup_t_uint256(identity(cleanup_t_uint256(value)))
            }

            function prepare_store_t_uint256(value) -> ret {
                ret := value
            }

            function update_storage_value_offset_0_t_uint256_to_t_uint256(slot, value_0) {
                let convertedValue_0 := convert_t_uint256_to_t_uint256(value_0)
                sstore(slot, update_byte_slice_32_shift_0(sload(slot), prepare_store_t_uint256(convertedValue_0)))
            }

            /// @ast-id 24
            /// @src 0:106:237  "function bump(uint256 n) external returns (uint256) {..."
            function fun_bump_24(var_n_5) -> var__8 {
                /// @src 0:149:156  "uint256"
                let zero_t_uint256_1 := zero_value_for_split_t_uint256()
                var__8 := zero_t_uint256_1

                /// @src 0:172:173  "n"
                let _2 := var_n_5
                let expr_10 := _2
                /// @src 0:177:178  "0"
                let expr_11 := 0x00
                /// @src 0:172:178  "n == 0"
                let expr_12 := eq(cleanup_t_uint256(expr_10), convert_t_rational_0_by_1_to_t_uint256(expr_11))
                /// @src 0:168:188  "if (n == 0) revert()"
                if expr_12 {
                    /// @src 0:180:188  "revert()"
                    revert(0, 0)
                    /// @src 0:168:188  "if (n == 0) revert()"
                }
                /// @src 0:207:208  "n"
                let _3 := var_n_5
                let expr_18 := _3
                /// @src 0:198:208  "count += n"
                let _4 := read_from_storage_split_offset_0_t_uint256(0x00)
                let expr_19 := checked_add_t_uint256(_4, expr_18)

                update_storage_value_offset_0_t_uint256_to_t_uint256(0x00, expr_19)
                /// @src 0:225:230  "count"
                let _5 := read_from_storage_split_offset_0_t_uint256(0x00)
                let expr_21 := _5
                /// @src 0:218:230  "return count"
                var__8 := expr_21
                leave

            }
            /// @src 0:56:239  "contract Counter {..."

        }

        data ".metadata" hex""
    }

}
