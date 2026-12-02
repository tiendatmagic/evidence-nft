// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface IERC5192 {
    event Locked(uint256 tokenId);
    event Unlocked(uint256 tokenId);

    function locked(uint256 tokenId) external view returns (bool);
}

contract EvidenceNFT is ERC721, IERC5192, Ownable {
    using SafeERC20 for IERC20;

    uint256 private _nextTokenId;

    struct EvidenceRecord {
        address issuer;
        uint256 blockTimestamp;
        string tokenURI;
        bytes32 commitmentHash;
    }

    mapping(uint256 => EvidenceRecord) public evidences;

    error TokenCannotBeTransferred();
    error EvidenceNotFound();
    error EmptyCommitmentHash();
    error InvalidRecipient();
    error InvalidTokenAddress();
    error ZeroAmount();
    error InsufficientBalance();
    error CannotRescueSelfToken();
    error NativeTransferFailed();

    event EvidenceMinted(
        uint256 indexed tokenId,
        address indexed issuer,
        bytes32 indexed commitmentHash,
        uint256 blockTimestamp,
        string tokenURI
    );
    event ERC20Rescued(address indexed token, address indexed to, uint256 amount);
    event NativeRescued(address indexed to, uint256 amount);
    event ERC721Rescued(address indexed token, address indexed to, uint256 indexed tokenId);

    constructor() ERC721("Evidence Token", "EVD") Ownable(msg.sender) {}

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

    function rescueERC20(
        address token,
        address to,
        uint256 amount
    ) external onlyOwner {
        if (token == address(0)) {
            revert InvalidTokenAddress();
        }
        if (to == address(0)) {
            revert InvalidRecipient();
        }
        if (amount == 0) {
            revert ZeroAmount();
        }
        if (IERC20(token).balanceOf(address(this)) < amount) {
            revert InsufficientBalance();
        }

        IERC20(token).safeTransfer(to, amount);
        emit ERC20Rescued(token, to, amount);
    }

    function rescueNative(
        address payable to,
        uint256 amount
    ) external onlyOwner {
        if (to == address(0)) {
            revert InvalidRecipient();
        }
        if (amount == 0) {
            revert ZeroAmount();
        }
        if (address(this).balance < amount) {
            revert InsufficientBalance();
        }

        (bool success, ) = to.call{value: amount}("");
        if (!success) {
            revert NativeTransferFailed();
        }
        emit NativeRescued(to, amount);
    }

    function rescueERC721(
        address token,
        address to,
        uint256 tokenId
    ) external onlyOwner {
        if (token == address(0)) {
            revert InvalidTokenAddress();
        }
        if (token == address(this)) {
            revert CannotRescueSelfToken();
        }
        if (to == address(0)) {
            revert InvalidRecipient();
        }

        IERC721(token).safeTransferFrom(address(this), to, tokenId);
        emit ERC721Rescued(token, to, tokenId);
    }

    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert TokenCannotBeTransferred();
        }
        return super._update(to, tokenId, auth);
    }

    function approve(address, uint256) public virtual override {
        revert TokenCannotBeTransferred();
    }

    function setApprovalForAll(address, bool) public virtual override {
        revert TokenCannotBeTransferred();
    }
}
