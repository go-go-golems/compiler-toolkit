// SPDX-License-Identifier: MIT
pragma solidity ^0.9.0;
contract Counter {
    uint256 private count;
    function bump(uint256 n) external returns (uint256) {
        if (n == 0) revert();
        count += n;
        return count;
    }
}
