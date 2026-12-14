// SPDX-License-Identifier: MIT
pragma solidity ^0.9.0;
contract Sum {
    function sum(uint256[] calldata xs) external pure returns (uint256 total) {
        for (uint256 i; i < xs.length; ++i) {
            if (xs[i] == 0) continue;
            total += xs[i];
        }
    }
}
