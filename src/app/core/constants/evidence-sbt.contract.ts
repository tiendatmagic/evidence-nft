export const EVIDENCE_SBT_ABI = [
  'event Locked(uint256 tokenId)',
  'event Unlocked(uint256 tokenId)',
  'event EvidenceMinted(uint256 indexed tokenId, address indexed issuer, bytes32 indexed commitmentHash, uint256 blockTimestamp, string tokenURI)',
  'event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)',
  'event ERC20Rescued(address indexed token, address indexed to, uint256 amount)',
  'event NativeRescued(address indexed to, uint256 amount)',
  'event ERC721Rescued(address indexed token, address indexed to, uint256 indexed tokenId)',
  'function owner() external view returns (address)',
  'function transferOwnership(address newOwner) external',
  'function mintEvidence(string calldata uri, bytes32 commitmentHash) external returns (uint256)',
  'function locked(uint256 tokenId) external view returns (bool)',
  'function getEvidence(uint256 tokenId) external view returns (tuple(address issuer, uint256 blockTimestamp, string tokenURI, bytes32 commitmentHash))',
  'function verifyEvidence(uint256 tokenId, string calldata rawSensitivePayload) external view returns (bool)',
  'function totalEvidences() external view returns (uint256)',
  'function ownerOf(uint256 tokenId) external view returns (address)',
  'function tokenURI(uint256 tokenId) external view returns (string)',
  'function rescueERC20(address token, address to, uint256 amount) external',
  'function rescueNative(address payable to, uint256 amount) external',
  'function rescueERC721(address token, address to, uint256 tokenId) external'
] as const;

export const DEFAULT_EVIDENCE_CONTRACTS: Record<number, string> = {
  // BSC Testnet (Verified on BscScan & Sourcify)
  97: '0x11c2322074Dda9aC251E8Ab3235fFAEB56Ad0B0a',
  // Arbitrum Sepolia
  421614: '0x7A94D5B2A0F5B4B15Ce3A1b8697d8e6E87823B33',
  // Sepolia
  11155111: '0x8158A542289c09c25f187aE98b48fF67d848777B'
};
