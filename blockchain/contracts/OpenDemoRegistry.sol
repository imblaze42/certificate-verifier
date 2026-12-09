// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Public demo registry. Each issuer controls its own certificate records.
contract OpenDemoRegistry {
    enum Status { Unregistered, Active, Revoked }

    mapping(address issuer => mapping(bytes32 certificateHash => Status)) public statusOf;

    event CertificateIssued(address indexed issuer, bytes32 indexed certificateHash);
    event CertificateRevoked(address indexed issuer, bytes32 indexed certificateHash);

    function issue(bytes32 certificateHash) external {
        require(certificateHash != bytes32(0), "Empty hash");
        require(statusOf[msg.sender][certificateHash] == Status.Unregistered, "Already registered");

        statusOf[msg.sender][certificateHash] = Status.Active;
        emit CertificateIssued(msg.sender, certificateHash);
    }

    function revoke(bytes32 certificateHash) external {
        require(statusOf[msg.sender][certificateHash] == Status.Active, "Certificate must be active");

        statusOf[msg.sender][certificateHash] = Status.Revoked;
        emit CertificateRevoked(msg.sender, certificateHash);
    }
}
