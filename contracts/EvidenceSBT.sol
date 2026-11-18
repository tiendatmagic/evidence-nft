// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";

interface IERC5192 {
    event Locked(uint256 tokenId);
    event Unlocked(uint256 tokenId);

    function locked(uint256 tokenId) external view returns (bool);
}

contract EvidenceSBT is ERC721, IERC5192 {
    uint256 private _nextTokenId;

    struct EvidenceRecord {
        address issuer;
        uint256 blockTimestamp;
        string tokenURI;
        bytes32 commitmentHash;
    }

    mapping(uint256 => EvidenceRecord) public evidences;

    error SoulboundTokenCannotBeTransferred();
    error EvidenceNotFound();
    error EmptyCommitmentHash();

    event EvidenceMinted(
        uint256 indexed tokenId,
        address indexed issuer,
        bytes32 indexed commitmentHash,
        uint256 blockTimestamp,
        string tokenURI
    );

    constructor() ERC721("Evidence Soulbound Token", "EVD") {}

    function mintEvidence(
        string calldata uri,
        bytes32 commitmentHash
    ) external returns (uint256) {
        if (commitmentHash == bytes32(0)) {
            revert EmptyCommitmentHash();
        }

        uint256 tokenId = ++_nextTokenId;
        _safeMint(msg.sender, tokenId);

        evidences[tokenId] = EvidenceRecord({
            issuer: msg.sender,
            blockTimestamp: block.timestamp,
            tokenURI: uri,
            commitmentHash: commitmentHash
        });

        emit Locked(tokenId);

        emit EvidenceMinted(
            tokenId,
            msg.sender,
            commitmentHash,
            block.timestamp,
            uri
        );

        return tokenId;
    }

    function locked(uint256 tokenId) external view override returns (bool) {
        if (_ownerOf(tokenId) == address(0)) {
            revert EvidenceNotFound();
        }
        return true;
    }

    function getEvidence(uint256 tokenId) external view returns (EvidenceRecord memory) {
        EvidenceRecord memory record = evidences[tokenId];
        if (record.issuer == address(0)) {
            revert EvidenceNotFound();
        }
        return record;
    }

    function verifyEvidence(
        uint256 tokenId,
        string calldata rawSensitivePayload
    ) external view returns (bool) {
        EvidenceRecord memory record = evidences[tokenId];
        if (record.issuer == address(0)) {
            revert EvidenceNotFound();
        }

        bytes32 calculatedHash = keccak256(bytes(rawSensitivePayload));
        return calculatedHash == record.commitmentHash;
    }

    function totalEvidences() external view returns (uint256) {
        return _nextTokenId;
    }

    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert SoulboundTokenCannotBeTransferred();
        }
        return super._update(to, tokenId, auth);
    }

    function approve(address, uint256) public virtual override {
        revert SoulboundTokenCannotBeTransferred();
    }

    function setApprovalForAll(address, bool) public virtual override {
        revert SoulboundTokenCannotBeTransferred();
    }
}
