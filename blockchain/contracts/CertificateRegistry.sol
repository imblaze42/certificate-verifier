// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract CertificateRegistry {
    enum Status { Unregistered, Active, Revoked }

    address public immutable issuer;
    mapping(bytes32 => Status) public statusOf;

    event CertificateIssued(bytes32 indexed certificateHash);
    event CertificateRevoked(bytes32 indexed certificateHash);

    // Deployment ke waqt issuer ka address ek baar set hota hai.
    constructor() {
        issuer = msg.sender;
    }

    modifier onlyIssuer() {
        require(msg.sender == issuer, "Only the issuer can do this");
        _;
    }

    function issue(bytes32 certificateHash) external onlyIssuer {
        require(certificateHash != bytes32(0), "Empty hash");
        require(statusOf[certificateHash] == Status.Unregistered, "Already registered");

        statusOf[certificateHash] = Status.Active;
        emit CertificateIssued(certificateHash);
    }

    function revoke(bytes32 certificateHash) external onlyIssuer {
        require(statusOf[certificateHash] == Status.Active, "Certificate must be active");

        statusOf[certificateHash] = Status.Revoked;
        emit CertificateRevoked(certificateHash);
    }
}
