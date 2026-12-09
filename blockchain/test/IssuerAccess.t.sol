// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {CertificateRegistry} from "../contracts/CertificateRegistry.sol";

contract TestInstitution {
    function createRegistry() external returns (CertificateRegistry) {
        return new CertificateRegistry();
    }

    function createRegistryWithCertificate(bytes32 hash)
        external
        returns (CertificateRegistry)
    {
        // TestInstitution deployer hai, isliye ye certificate issue kar sakta hai.
        CertificateRegistry registry = new CertificateRegistry();
        registry.issue(hash);
        return registry;
    }
}

contract IssuerAccessTest {
    function testOnlyIssuerCanIssue() public {
        TestInstitution institution = new TestInstitution();
        CertificateRegistry registry = institution.createRegistry();
        bytes32 hash = sha256("access test certificate");

        // Yahan caller IssuerAccessTest hai. Registry ka issuer TestInstitution hai.
        try registry.issue(hash) {
            revert("Another address issued a certificate");
        } catch Error(string memory reason) {
            require(
                keccak256(bytes(reason)) == keccak256(bytes("Only the issuer can do this")),
                "Unexpected rejection reason"
            );
        }

        require(
            registry.statusOf(hash) == CertificateRegistry.Status.Unregistered,
            "Certificate should still be unregistered"
        );
    }

    function testOnlyIssuerCanRevoke() public {
        TestInstitution institution = new TestInstitution();
        bytes32 hash = sha256("revocation test certificate");
        CertificateRegistry registry = institution.createRegistryWithCertificate(hash);

        try registry.revoke(hash) {
            revert("Another address revoked a certificate");
        } catch Error(string memory reason) {
            require(
                keccak256(bytes(reason)) == keccak256(bytes("Only the issuer can do this")),
                "Unexpected rejection reason"
            );
        }

        require(
            registry.statusOf(hash) == CertificateRegistry.Status.Active,
            "Certificate should still be active"
        );
    }
}