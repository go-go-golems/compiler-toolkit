/// @use-src 0:"fixture.sol"
object "Counter_25" {
    code {
        {
            /// @src 0:56:239  "contract Counter {..."
            let _1 := memoryguard(128)
            mstore(64, _1)
            if callvalue() { revert(0, 0) }
            let _2 := datasize("Counter_25_deployed")
            codecopy(_1, dataoffset("Counter_25_deployed"), _2)
            return(_1, _2)
        }
    }
    /// @use-src 0:"fixture.sol"
    object "Counter_25_deployed" {
        code {
            {
                /// @src 0:56:239  "contract Counter {..."
                let _1 := memoryguard(128)
                mstore(64, _1)
                if gt(calldatasize(), 3)
                {
                    if eq(0xb20eb4c4, shr(224, calldataload(0)))
                    {
                        if callvalue() { revert(0, 0) }
                        if slt(add(calldatasize(), not(3)), 32) { revert(0, 0) }
                        let value := calldataload(4)
                        /// @src 0:168:188  "if (n == 0) revert()"
                        if /** @src 0:172:178  "n == 0" */ iszero(value)
                        /// @src 0:168:188  "if (n == 0) revert()"
                        {
                            /// @src 0:180:188  "revert()"
                            revert(/** @src 0:56:239  "contract Counter {..." */ 0, 0)
                        }
                        let _2 := sload(0)
                        let sum := add(_2, value)
                        if gt(_2, sum)
                        {
                            mstore(0, shl(224, 0x4e487b71))
                            mstore(4, 0x11)
                            revert(0, 0x24)
                        }
                        sstore(0, sum)
                        mstore(_1, sum)
                        return(_1, 32)
                    }
                }
                revert(0, 0)
            }
        }
        data ".metadata" hex""
    }
}
