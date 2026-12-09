// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {CertificateRegistry} from "../contracts/CertificateRegistry.sol";

contract CertificateRegistryTest {
    function testIssueAndRevoke() public {
        CertificateRegistry registry = new CertificateRegistry();
        bytes32 hash = sha256("sample certificate");

        require(
            registry.statusOf(hash) == CertificateRegistry.Status.Unregistered,
            "Expected unregistered status"
        );

        registry.issue(hash);
        require(
            registry.statusOf(hash) == CertificateRegistry.Status.Active,
            "Expected active status after issue"
        );

        registry.revoke(hash);
        require(
            registry.statusOf(hash) == CertificateRegistry.Status.Revoked,
            "Expected revoked status after revoke"
        );
    }
        function testDuplicateIssueIsRejected() public {
        CertificateRegistry registry = new CertificateRegistry();
        bytes32 hash = sha256("sample certificate");

        registry.issue(hash);

        try registry.issue(hash) {
            revert("Duplicate issuance was accepted");
        } catch Error(string memory reason) {
            require(
                keccak256(bytes(reason)) == keccak256(bytes("Already registered")),
                "Unexpected rejection reason"
            );
        }
    }
}