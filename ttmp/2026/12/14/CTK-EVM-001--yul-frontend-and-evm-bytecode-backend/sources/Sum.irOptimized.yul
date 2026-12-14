/// @use-src 0:"fixture.sol"
object "Sum_36" {
    code {
        {
            /// @src 0:56:280  "contract Sum {..."
            let _1 := memoryguard(128)
            mstore(64, _1)
            if callvalue() { revert(0, 0) }
            let _2 := datasize("Sum_36_deployed")
            codecopy(_1, dataoffset("Sum_36_deployed"), _2)
            return(_1, _2)
        }
    }
    /// @use-src 0:"fixture.sol"
    object "Sum_36_deployed" {
        code {
            {
                /// @src 0:56:280  "contract Sum {..."
                mstore(64, memoryguard(128))
                if gt(calldatasize(), 3)
                {
                    if eq(0x0194db8e, shr(224, calldataload(0)))
                    {
                        if callvalue() { revert(0, 0) }
                        if slt(add(calldatasize(), not(3)), 32) { revert(0, 0) }
                        let offset := calldataload(4)
                        if gt(offset, 0xffffffffffffffff) { revert(0, 0) }
                        if iszero(slt(add(offset, 35), calldatasize())) { revert(0, 0) }
                        let length := calldataload(add(4, offset))
                        if gt(length, 0xffffffffffffffff) { revert(0, 0) }
                        let arrayPos := add(offset, 36)
                        if gt(add(add(offset, shl(5, length)), 36), calldatasize()) { revert(0, 0) }
                        let var_total := 0
                        /// @src 0:134:147  "uint256 total"
                        var_total := /** @src 0:56:280  "contract Sum {..." */ 0
                        /// @src 0:164:173  "uint256 i"
                        let var_i := /** @src 0:56:280  "contract Sum {..." */ 0
                        /// @src 0:164:173  "uint256 i"
                        var_i := /** @src 0:56:280  "contract Sum {..." */ 0
                        /// @src 0:159:272  "for (uint256 i; i < xs.length; ++i) {..."
                        for { }
                        /** @src 0:175:188  "i < xs.length" */ lt(var_i, length)
                        /// @src 0:164:173  "uint256 i"
                        {
                            /// @src 0:190:193  "++i"
                            var_i := /** @src 0:56:280  "contract Sum {..." */ add(/** @src 0:190:193  "++i" */ var_i, /** @src 0:56:280  "contract Sum {..." */ 1)
                        }
                        /// @src 0:190:193  "++i"
                        {
                            /// @src 0:209:233  "if (xs[i] == 0) continue"
                            if /** @src 0:213:223  "xs[i] == 0" */ iszero(/** @src 0:56:280  "contract Sum {..." */ calldataload(/** @src 0:213:218  "xs[i]" */ calldata_array_index_access_uint256_dyn_calldata(arrayPos, length, var_i)))
                            /// @src 0:209:233  "if (xs[i] == 0) continue"
                            {
                                /// @src 0:225:233  "continue"
                                continue
                            }
                            /// @src 0:56:280  "contract Sum {..."
                            let sum := add(var_total, calldataload(/** @src 0:256:261  "xs[i]" */ calldata_array_index_access_uint256_dyn_calldata(arrayPos, length, var_i)))
                            /// @src 0:56:280  "contract Sum {..."
                            if gt(var_total, sum)
                            {
                                mstore(0, shl(224, 0x4e487b71))
                                mstore(4, 0x11)
                                revert(0, 36)
                            }
                            /// @src 0:247:261  "total += xs[i]"
                            var_total := sum
                        }
                        /// @src 0:56:280  "contract Sum {..."
                        let memPos := mload(64)
                        mstore(memPos, var_total)
                        return(memPos, 32)
                    }
                }
                revert(0, 0)
            }
            function calldata_array_index_access_uint256_dyn_calldata(base_ref, length, index) -> addr
            {
                if iszero(lt(index, length))
                {
                    mstore(0, shl(224, 0x4e487b71))
                    mstore(4, 0x32)
                    revert(0, 0x24)
                }
                addr := add(base_ref, shl(5, index))
            }
        }
        data ".metadata" hex""
    }
}
