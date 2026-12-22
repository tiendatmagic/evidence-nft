import { Injectable, inject, signal } from '@angular/core';
import { keccak256, sha256, toUtf8Bytes, Contract, Interface, JsonRpcProvider } from 'ethers';
import { Web3Service } from './web3.service';
import { ToastService } from './toast.service';
import { IpfsService } from './ipfs.service';
import { EVIDENCE_SBT_ABI, DEFAULT_EVIDENCE_CONTRACTS } from '../constants/evidence-sbt.contract';
import { POPULAR_CHAINS } from '../utils/blockchain.utils';

export type CustomEvidenceFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'datetime'
  | 'image'
  | 'video'
  | 'file';

export interface CustomEvidenceFileMeta {
  name: string;
  size: number;
  mimeType: string;
  sha256: string;
}

export interface CustomEvidenceField {
  id: string;
  label: string;
  type: CustomEvidenceFieldType;
  value: string;
  fileMeta?: CustomEvidenceFileMeta;
}

export type ProcessStageType = 'initial' | 'progress' | 'handover' | 'incident' | 'resolution';

export interface ProcessLinkMetadata {
  rootTokenId: string;
  parentTokenId: string;
  stepIndex: number;
  stageType: ProcessStageType;
  stageLabel?: string;
  prevCommitmentHash: string;
  prevBlockTimestamp?: number;
}

export interface ProcessTimelineNode {
  tokenId: string;
  issuer: string;
  owner?: string;
  blockTimestamp: number;
  tokenURI: string;
  commitmentHash: string;
  metadata?: any;
  processLink?: ProcessLinkMetadata;
  deltaFromPreviousSeconds?: number;
  linkIntegrity: 'root' | 'valid' | 'mismatch' | 'standalone';
  isDifferentIssuerFromPrevious?: boolean;
}

export interface ProcessTimelineResult {
  targetTokenId: string;
  rootTokenId: string;
  nodes: ProcessTimelineNode[];
  totalDurationSeconds: number;
  isChainIntact: boolean;
}

export interface SensitiveEvidencePayload {
  salt: string;
  creatorName?: string;
  gps?: {
    lat: number;
    lng: number;
    accuracy?: number;
  } | null;
  deviceSerial?: string;
  deviceModel?: string;
  macAddress?: string;
  privateNotes: string;
  customFields?: CustomEvidenceField[];
  processLink?: ProcessLinkMetadata;
  clientTimestamp: number;
}

export interface PublicEvidenceMetadata {
  assetName: string;
  category: string;
  description: string;
  imageUrl: string;
  imageFileName?: string;
  imageIpfsCid?: string;
  metadataIpfsCid?: string;
  processLink?: ProcessLinkMetadata;
}

export interface EvidenceProofFile {
  version: '1.0';
  standard: 'ERC-5192-COMMIT-REVEAL';
  tokenId?: number | string;
  chainId?: number | string;
  contractAddress?: string;
  txHash?: string;
  commitmentHash: string;
  publicMetadata: PublicEvidenceMetadata;
  sensitivePayload: SensitiveEvidencePayload;
  attachmentPreviews?: Record<string, string>;
  createdIso: string;
  ipfsTokenUri?: string;
}

export interface EvidenceRecordItem {
  id: string;
  tokenId?: number | string;
  issuer: string;
  owner?: string;
  blockTimestamp: number;
  tokenURI: string;
  commitmentHash: string;
  publicMetadata: PublicEvidenceMetadata;
  txHash?: string;
  networkName?: string;
  chainId?: number | string;
  isRevealed?: boolean;
  revealedData?: SensitiveEvidencePayload;
  proofFile?: EvidenceProofFile;
  imageIpfsCid?: string;
  metadataIpfsCid?: string;
  processLink?: ProcessLinkMetadata;
}

export interface OnChainVerificationResult {
  isOnChainAvailable: boolean;
  isVerifiedOnChain?: boolean;
  isCommitmentMatched?: boolean;
  isPublicMetadataMatched?: boolean | null;
  publicMetadataMismatches?: string[];
  onChainIssuer?: string;
  onChainTimestamp?: number;
  onChainHash?: string;
  onChainTxHash?: string;
  onChainTokenUri?: string;
  onChainMetadata?: any;
  isParentLinkVerified?: boolean;
  parentBlockTimestamp?: number;
  error?: string;
}

export type ProofOverallStatus = 'valid' | 'invalid' | 'unverified_onchain';

export type ProofFailureReason =
  | 'local_hash_mismatch'
  | 'attachment_preview_mismatch'
  | 'token_id_mismatch'
  | 'onchain_commitment_mismatch'
  | 'onchain_public_metadata_mismatch'
  | 'onchain_unavailable';

export interface ProofVerificationSummary {
  status: ProofOverallStatus;
  failureReasons: ProofFailureReason[];
  isLocalHashValid: boolean;
  isAttachmentPreviewsValid: boolean;
  mismatchedAttachmentIds: string[];
  isTokenIdMatched: boolean;
  isOnChainAvailable: boolean;
  isCommitmentMatchedOnChain?: boolean;
  isPublicMetadataMatchedOnChain?: boolean | null;
  publicMetadataMismatches: string[];
}

const STORAGE_KEY = 'evidence_sbt_records_v1';

@Injectable({
  providedIn: 'root'
})
export class EvidenceService {
  private readonly web3Service = inject(Web3Service);
  private readonly toastService = inject(ToastService);
  public readonly ipfsService = inject(IpfsService);

  public readonly evidenceList = signal<EvidenceRecordItem[]>(this.loadFromStorage());

  /**
   * Helper to convert IPFS or standard image URIs into browser gateway URLs.
   */
  public toGatewayUrl(uriOrCid: string): string {
    return this.ipfsService.toGatewayUrl(uriOrCid);
  }

  /**
   * Generates a cryptographically secure 32-byte hex salt (0x...)
   */
  public generateRandomSalt(): string {
    const bytes = new Uint8Array(32);
    if (typeof window !== 'undefined' && window.crypto) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 32; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return (
      '0x' +
      Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    );
  }

  /**
   * Sorts object keys recursively to produce a strictly deterministic canonical JSON string.
   */
  public toCanonicalJson(obj: unknown): string {
    if (obj === null || typeof obj !== 'object') {
      return JSON.stringify(obj);
    }

    if (Array.isArray(obj)) {
      return '[' + obj.map((item) => this.toCanonicalJson(item)).join(',') + ']';
    }

    const record = obj as Record<string, unknown>;
    const sortedKeys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    const parts = sortedKeys.map(
      (key) => `${JSON.stringify(key)}:${this.toCanonicalJson(record[key])}`
    );
    return '{' + parts.join(',') + '}';
  }

  /**
   * Computes SHA-256 fingerprint (0x...) of raw bytes.
   */
  public async calculateBytesSha256(bytes: Uint8Array): Promise<string> {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      const digest = Array.from(new Uint8Array(hashBuffer));
      return '0x' + digest.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return sha256(bytes);
  }

  /**
   * Computes SHA-256 fingerprint (0x...) of a File or Blob for cryptographic sealing.
   */
  public async calculateFileSha256(file: File | Blob): Promise<string> {
    const buffer = await file.arrayBuffer();
    return this.calculateBytesSha256(new Uint8Array(buffer));
  }

  /**
   * Normalizes custom sealed fields for deterministic canonical hashing.
   */
  public normalizeCustomFields(fields: CustomEvidenceField[]): CustomEvidenceField[] {
    return fields.map((field) => {
      const normalized: CustomEvidenceField = {
        id: field.id,
        label: (field.label || '').trim(),
        type: field.type,
        value: (field.value || '').trim()
      };
      if (field.fileMeta) {
        normalized.fileMeta = {
          name: field.fileMeta.name,
          size: field.fileMeta.size,
          mimeType: field.fileMeta.mimeType,
          sha256: field.fileMeta.sha256
        };
      }
      return normalized;
    });
  }

  /**
   * Calculates keccak256 commitment hash of sensitive payload.
   */
  public calculateCommitmentHash(payload: SensitiveEvidencePayload): string {
    const canonical = this.toCanonicalJson(payload);
    return keccak256(toUtf8Bytes(canonical));
  }

  /**
   * Downloads proof JSON file to user machine.
   */
  public downloadProofFile(proof: EvidenceProofFile): void {
    if (typeof window === 'undefined') return;

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(proof, null, 2));
    const downloadAnchor = document.createElement('a');
    const tokenPart = proof.tokenId ? `token-${proof.tokenId}` : 'draft';
    const timestampPart = new Date().toISOString().replace(/[:.]/g, '-');

    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `evidence-proof-${tokenPart}-${timestampPart}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }

  /**
   * Resolves a complete downloadable EvidenceProofFile from a locally stored record, if available.
   */
  public getDownloadableProof(record: EvidenceRecordItem): EvidenceProofFile | null {
    if (record.proofFile) {
      return record.proofFile;
    }

    if (!record.revealedData) {
      return null;
    }

    const resolvedChainId = Number(record.chainId || 97);
    return {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId: record.tokenId,
      chainId: record.chainId ?? resolvedChainId,
      contractAddress:
        DEFAULT_EVIDENCE_CONTRACTS[resolvedChainId] ||
        '0x0000000000000000000000000000000000000000',
      commitmentHash: record.commitmentHash,
      publicMetadata: record.publicMetadata,
      sensitivePayload: record.revealedData,
      createdIso: new Date(
        (record.blockTimestamp || Math.floor(Date.now() / 1000)) * 1000
      ).toISOString(),
      ipfsTokenUri: record.tokenURI?.startsWith('ipfs://') ? record.tokenURI : undefined
    };
  }

  /**
   * Checks whether the full proof JSON payload is still stored locally for this record.
   */
  public hasLocalProof(record: EvidenceRecordItem): boolean {
    return this.getDownloadableProof(record) !== null;
  }

  /**
   * Downloads the locally stored proof JSON file for a given evidence record.
   */
  public downloadRecordProof(record: EvidenceRecordItem): boolean {
    const proof = this.getDownloadableProof(record);
    if (!proof) return false;
    this.downloadProofFile(proof);
    return true;
  }

  /**
   * Filters locally cached evidence records owned or issued by the given wallet address.
   */
  public getRecordsForWallet(
    walletAddress: string | null | undefined,
    chainId?: number | string | null
  ): EvidenceRecordItem[] {
    if (!walletAddress) return [];
    const normalizedWallet = walletAddress.toLowerCase();
    return this.evidenceList().filter((item) => {
      const ownerOrIssuer = (item.owner || item.issuer || '').toLowerCase();
      if (ownerOrIssuer !== normalizedWallet) return false;
      if (chainId != null && item.chainId != null && String(item.chainId) !== String(chainId)) {
        return false;
      }
      return true;
    });
  }

  /**
   * Returns human-readable chain name and ID label.
   */
  public getChainDisplayName(chainId?: number | string | null): string {
    const id = String(chainId || this.web3Service.chainId() || 97);
    const chain = POPULAR_CHAINS.find((c) => c.chainId === id);
    return chain ? `${chain.name} · Chain ${chain.chainId}` : `Chain ${id}`;
  }

  /**
   * Builds block explorer contract URL for a given chain ID.
   */
  public getContractExplorerUrl(chainId?: number | string | null, contractAddress?: string): string {
    if (!contractAddress) return '';
    const id = String(chainId || this.web3Service.chainId() || 97);
    const chain = POPULAR_CHAINS.find((c) => c.chainId === id);
    const base = chain?.explorerUrl || 'https://testnet.bscscan.com';
    return `${base}/address/${contractAddress}`;
  }

  /**
   * Builds explorer URL prioritizing the mint transaction hash when available.
   */
  public getEvidenceExplorerUrl(
    chainId?: number | string | null,
    contractAddress?: string,
    txHash?: string | null
  ): string {
    const id = String(chainId || this.web3Service.chainId() || 97);
    const chain = POPULAR_CHAINS.find((c) => c.chainId === id);
    const base = chain?.explorerUrl || 'https://testnet.bscscan.com';
    if (txHash) {
      return `${base}/tx/${txHash}`;
    }
    if (contractAddress) {
      return `${base}/address/${contractAddress}`;
    }
    return '';
  }

  /**
   * Verifies proof file locally by recalculating keccak256 of sensitivePayload.
   */
  public verifyProofLocally(proof: EvidenceProofFile): {
    isValid: boolean;
    calculatedHash: string;
    expectedHash: string;
  } {
    const calculatedHash = this.calculateCommitmentHash(proof.sensitivePayload);
    const isValid = calculatedHash.toLowerCase() === proof.commitmentHash.toLowerCase();
    return {
      isValid,
      calculatedHash,
      expectedHash: proof.commitmentHash
    };
  }

  /**
   * Verifies inline attachment preview images against their sealed SHA-256 digests.
   */
  public async verifyAttachmentPreviews(proof: EvidenceProofFile): Promise<{
    valid: boolean;
    mismatchedIds: string[];
  }> {
    const previews = proof.attachmentPreviews;
    const customFields = proof.sensitivePayload?.customFields || [];
    if (!previews || customFields.length === 0) {
      return { valid: true, mismatchedIds: [] };
    }

    const mismatchedIds: string[] = [];
    for (const field of customFields) {
      const preview = previews[field.id];
      if (!preview) continue;
      const expectedSha256 = field.fileMeta?.sha256;
      if (!expectedSha256) {
        mismatchedIds.push(field.id);
        continue;
      }

      try {
        const commaIndex = preview.indexOf(',');
        const base64Part = commaIndex >= 0 ? preview.slice(commaIndex + 1) : preview;
        const binary = atob(base64Part);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const actualSha256 = await this.calculateBytesSha256(bytes);
        if (actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
          mismatchedIds.push(field.id);
        }
      } catch {
        mismatchedIds.push(field.id);
      }
    }

    return {
      valid: mismatchedIds.length === 0,
      mismatchedIds
    };
  }

  /**
   * Compares proof file publicMetadata against metadata decoded from on-chain tokenURI.
   */
  public comparePublicMetadataWithOnChain(
    proofPublic: PublicEvidenceMetadata | undefined,
    onChainMetadata: any,
    expectedCommitmentHash?: string
  ): { matched: boolean; mismatches: string[] } {
    if (!proofPublic || !onChainMetadata || typeof onChainMetadata !== 'object') {
      return { matched: false, mismatches: ['metadata'] };
    }

    const mismatches: string[] = [];
    const attributes: Array<{ trait_type?: string; value?: unknown }> = Array.isArray(onChainMetadata.attributes)
      ? onChainMetadata.attributes
      : [];
    const findTrait = (name: string) =>
      attributes.find((a) => String(a?.trait_type || '').toLowerCase() === name.toLowerCase());

    const assetTrait = findTrait('Asset Name');
    const onChainAssetName =
      assetTrait?.value !== undefined
        ? String(assetTrait.value).trim()
        : String(onChainMetadata.name || '')
            .replace(/^Evidence SBT:\s*/i, '')
            .trim();
    if (onChainAssetName && (proofPublic.assetName || '').trim() !== onChainAssetName) {
      mismatches.push('assetName');
    }

    const categoryTrait = findTrait('Category');
    if (
      categoryTrait?.value !== undefined &&
      (proofPublic.category || '').trim() !== String(categoryTrait.value).trim()
    ) {
      mismatches.push('category');
    }

    if (
      onChainMetadata.description !== undefined &&
      (proofPublic.description || '').trim() !== String(onChainMetadata.description || '').trim()
    ) {
      mismatches.push('description');
    }

    const cidTrait = findTrait('IPFS Image CID');
    const onChainImage = String(onChainMetadata.image || '').trim();
    const onChainCid =
      (cidTrait?.value ? String(cidTrait.value).trim() : '') || this.extractIpfsCid(onChainImage);
    const proofCid = (proofPublic.imageIpfsCid || '').trim();
    const proofUrl = (proofPublic.imageUrl || '').trim();
    const proofUrlCid = this.extractIpfsCid(proofUrl);

    if (onChainCid) {
      const cidMismatch = proofCid ? proofCid !== onChainCid : proofUrlCid !== onChainCid;
      const urlMismatch = Boolean(proofUrl) && proofUrlCid !== onChainCid;
      if (cidMismatch || urlMismatch) {
        mismatches.push('image');
      }
    } else if (onChainImage && proofUrl !== onChainImage) {
      mismatches.push('image');
    }

    const commitTrait = findTrait('Commitment Hash');
    if (
      expectedCommitmentHash &&
      commitTrait?.value &&
      String(commitTrait.value).toLowerCase() !== expectedCommitmentHash.toLowerCase()
    ) {
      mismatches.push('commitmentHash');
    }

    return {
      matched: mismatches.length === 0,
      mismatches
    };
  }

  /**
   * Evaluates combined local, attachment, URL tokenId, and on-chain verification results.
   */
  public evaluateProofVerification(
    proof: EvidenceProofFile,
    localResult: { isValid: boolean; calculatedHash: string; expectedHash: string },
    onChainResult: OnChainVerificationResult | null,
    expectedTokenId?: string | null,
    attachmentCheck: { valid: boolean; mismatchedIds: string[] } = { valid: true, mismatchedIds: [] }
  ): ProofVerificationSummary {
    const isTokenIdMatched =
      !expectedTokenId || String(proof.tokenId ?? '').trim() === String(expectedTokenId).trim();

    const failureReasons: ProofFailureReason[] = [];
    if (!localResult.isValid) {
      failureReasons.push('local_hash_mismatch');
    }
    if (!attachmentCheck.valid) {
      failureReasons.push('attachment_preview_mismatch');
    }
    if (!isTokenIdMatched) {
      failureReasons.push('token_id_mismatch');
    }

    const isOnChainAvailable = Boolean(onChainResult?.isOnChainAvailable);
    const isCommitmentMatchedOnChain =
      onChainResult?.isCommitmentMatched ??
      (isOnChainAvailable ? onChainResult?.isVerifiedOnChain : undefined);
    const isPublicMetadataMatchedOnChain = onChainResult?.isPublicMetadataMatched;
    const publicMetadataMismatches = onChainResult?.publicMetadataMismatches || [];

    if (!isOnChainAvailable) {
      failureReasons.push('onchain_unavailable');
    } else {
      if (isCommitmentMatchedOnChain === false) {
        failureReasons.push('onchain_commitment_mismatch');
      }
      if (isPublicMetadataMatchedOnChain === false) {
        failureReasons.push('onchain_public_metadata_mismatch');
      }
    }

    const hasTamperFailure =
      !localResult.isValid ||
      !attachmentCheck.valid ||
      !isTokenIdMatched ||
      isCommitmentMatchedOnChain === false ||
      isPublicMetadataMatchedOnChain === false;

    let status: ProofOverallStatus;
    if (hasTamperFailure) {
      status = 'invalid';
    } else if (!isOnChainAvailable) {
      status = 'unverified_onchain';
    } else {
      status = 'valid';
    }

    return {
      status,
      failureReasons,
      isLocalHashValid: localResult.isValid,
      isAttachmentPreviewsValid: attachmentCheck.valid,
      mismatchedAttachmentIds: attachmentCheck.mismatchedIds,
      isTokenIdMatched,
      isOnChainAvailable,
      isCommitmentMatchedOnChain,
      isPublicMetadataMatchedOnChain,
      publicMetadataMismatches
    };
  }

  /**
   * Verifies proof file against on-chain smart contract data and tokenURI metadata.
   */
  public async verifyProofOnChain(proof: EvidenceProofFile): Promise<OnChainVerificationResult> {
    const chainId = Number(proof.chainId || this.web3Service.chainId() || 97);
    const contractAddress = proof.contractAddress || DEFAULT_EVIDENCE_CONTRACTS[chainId];

    if (!contractAddress || !proof.tokenId) {
      return { isOnChainAvailable: false };
    }

    try {
      const chainInfo = POPULAR_CHAINS.find((c) => c.chainId === String(chainId));
      const rpcUrl = chainInfo?.rpcUrl || 'https://bsc-testnet-rpc.publicnode.com';
      const provider = new JsonRpcProvider(rpcUrl);
      const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, provider);

      const record = await (contract as any)['getEvidence'](proof.tokenId);
      const onChainHash: string = record.commitmentHash;
      const onChainIssuer: string = record.issuer;
      const onChainTimestamp: number = Number(record.blockTimestamp);
      const onChainTokenUri: string = record.tokenURI || '';

      const localHash = this.calculateCommitmentHash(proof.sensitivePayload);
      const isCommitmentMatched = onChainHash.toLowerCase() === localHash.toLowerCase();

      let onChainMetadata: any = null;
      let isPublicMetadataMatched: boolean | null = null;
      let publicMetadataMismatches: string[] = [];

      if (onChainTokenUri) {
        onChainMetadata = await this.parseTokenUriMetadata(onChainTokenUri);
        if (onChainMetadata) {
          const metaCheck = this.comparePublicMetadataWithOnChain(
            proof.publicMetadata,
            onChainMetadata,
            onChainHash
          );
          isPublicMetadataMatched = metaCheck.matched;
          publicMetadataMismatches = metaCheck.mismatches;
        }
      }

      const isVerifiedOnChain = isCommitmentMatched && isPublicMetadataMatched !== false;

      let isParentLinkVerified: boolean | undefined;
      let parentBlockTimestamp: number | undefined;
      const link = proof.sensitivePayload.processLink;
      if (link?.parentTokenId && link.prevCommitmentHash) {
        try {
          const parentRecord = await (contract as any)['getEvidence'](link.parentTokenId);
          parentBlockTimestamp = Number(parentRecord.blockTimestamp);
          isParentLinkVerified =
            String(parentRecord.commitmentHash).toLowerCase() === link.prevCommitmentHash.toLowerCase() &&
            onChainTimestamp >= parentBlockTimestamp;
        } catch {
          isParentLinkVerified = false;
        }
      }

      const onChainTxHash = await this.resolveMintTxHash(
        provider,
        contract,
        proof.tokenId,
        chainId,
        onChainTimestamp,
        proof.txHash
      );

      return {
        isOnChainAvailable: true,
        isVerifiedOnChain,
        isCommitmentMatched,
        isPublicMetadataMatched,
        publicMetadataMismatches,
        onChainIssuer,
        onChainTimestamp,
        onChainHash,
        onChainTxHash,
        onChainTokenUri,
        onChainMetadata,
        isParentLinkVerified,
        parentBlockTimestamp
      };
    } catch (err: any) {
      return {
        isOnChainAvailable: false,
        error: err?.message || 'Failed to query on-chain evidence record'
      };
    }
  }

  private async resolveMintTxHash(
    provider: JsonRpcProvider,
    contract: Contract,
    tokenId: number | string,
    chainId: number,
    onChainTimestamp: number,
    proofTxHash?: string
  ): Promise<string | undefined> {
    if (proofTxHash) {
      return proofTxHash;
    }

    const localMatch = this.evidenceList().find(
      (item) =>
        String(item.tokenId) === String(tokenId) &&
        (!item.chainId || Number(item.chainId) === chainId) &&
        Boolean(item.txHash)
    );
    if (localMatch?.txHash) {
      return localMatch.txHash;
    }

    try {
      const latestBlock = await provider.getBlock('latest');
      if (!latestBlock) return undefined;

      const sampleFrom = Math.max(0, latestBlock.number - 5000);
      const sampleBlock = sampleFrom < latestBlock.number ? await provider.getBlock(sampleFrom) : null;
      const blockSpan = sampleBlock ? latestBlock.number - sampleBlock.number : 0;
      const timeSpan = sampleBlock ? Math.max(1, latestBlock.timestamp - sampleBlock.timestamp) : 0;
      const avgBlockTime = blockSpan > 0 && timeSpan > 0 ? timeSpan / blockSpan : 0.75;

      const secondsAgo = Math.max(0, latestBlock.timestamp - onChainTimestamp);
      const estimatedBlock = Math.max(0, Math.round(latestBlock.number - secondsAgo / avgBlockTime));
      const fromBlock = Math.max(0, estimatedBlock - 4000);
      const toBlock = Math.min(latestBlock.number, estimatedBlock + 4000);

      const filter = contract.filters['EvidenceMinted'](tokenId);
      const logs = await contract.queryFilter(filter, fromBlock, toBlock);
      return logs[0]?.transactionHash;
    } catch {
      return undefined;
    }
  }

  private extractIpfsCid(uri: string): string {
    const trimmed = (uri || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('ipfs://')) {
      return trimmed.slice(7).split(/[/?#]/)[0];
    }
    const match = trimmed.match(/\/ipfs\/([a-zA-Z0-9]+)/);
    return match ? match[1] : '';
  }

  /**
   * Looks up an Evidence SBT record directly from the smart contract on-chain by Token ID.
   */
  public async lookupTokenOnChain(
    tokenId: number | string,
    chainId = 97
  ): Promise<{
    found: boolean;
    tokenId: string;
    issuer?: string;
    owner?: string;
    blockTimestamp?: number;
    tokenURI?: string;
    commitmentHash?: string;
    metadata?: any;
    error?: string;
  }> {
    const targetChainId = Number(chainId || this.web3Service.chainId() || 97);
    const contractAddress = DEFAULT_EVIDENCE_CONTRACTS[targetChainId];

    if (!contractAddress) {
      return {
        found: false,
        tokenId: String(tokenId),
        error: `No contract deployed on chain ID ${targetChainId}`
      };
    }

    try {
      const chainInfo = POPULAR_CHAINS.find((c) => c.chainId === String(targetChainId));
      const rpcUrl = chainInfo?.rpcUrl || 'https://bsc-testnet-rpc.publicnode.com';
      const provider = new JsonRpcProvider(rpcUrl);
      const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, provider);

      const [record, ownerAddr] = await Promise.all([
        (contract as any)['getEvidence'](tokenId),
        (contract as any)['ownerOf'](tokenId).catch(() => null)
      ]);
      const issuer: string = record.issuer;
      const owner: string = ownerAddr ? String(ownerAddr) : issuer;
      const blockTimestamp: number = Number(record.blockTimestamp);
      const tokenURI: string = record.tokenURI;
      const commitmentHash: string = record.commitmentHash;

      let metadata: any = null;
      if (tokenURI) {
        metadata = await this.parseTokenUriMetadata(tokenURI);
      }

      return {
        found: true,
        tokenId: String(tokenId),
        issuer,
        owner,
        blockTimestamp,
        tokenURI,
        commitmentHash,
        metadata
      };
    } catch (err: any) {
      return {
        found: false,
        tokenId: String(tokenId),
        error: err?.reason || err?.message || 'Token not found on-chain'
      };
    }
  }

  /**
   * Parses tokenURI JSON metadata from Base64 data URI or IPFS/HTTP gateway.
   */
  public async parseTokenUriMetadata(tokenURI: string): Promise<any> {
    if (!tokenURI) return null;
    try {
      if (tokenURI.startsWith('data:application/json;base64,')) {
        const base64Data = tokenURI.replace('data:application/json;base64,', '');
        return JSON.parse(decodeURIComponent(escape(atob(base64Data))));
      }
      if (tokenURI.startsWith('ipfs://') || tokenURI.startsWith('http')) {
        const gatewayUrl = this.toGatewayUrl(tokenURI);
        const res = await fetch(gatewayUrl);
        if (res.ok) {
          return await res.json();
        }
      }
    } catch (parseErr) {
      console.warn('Could not parse tokenURI metadata:', parseErr);
    }
    return null;
  }

  /**
   * Extracts structured ProcessLinkMetadata from token metadata properties or attributes.
   */
  public extractProcessLink(metadata: any): ProcessLinkMetadata | undefined {
    if (!metadata) return undefined;
    const direct = metadata?.properties?.processLink;
    if (direct && (direct.rootTokenId || direct.parentTokenId)) {
      return {
        rootTokenId: String(direct.rootTokenId || direct.parentTokenId),
        parentTokenId: String(direct.parentTokenId || ''),
        stepIndex: Number(direct.stepIndex ?? 0),
        stageType: direct.stageType || 'progress',
        stageLabel: direct.stageLabel || undefined,
        prevCommitmentHash: String(direct.prevCommitmentHash || ''),
        prevBlockTimestamp: direct.prevBlockTimestamp ? Number(direct.prevBlockTimestamp) : undefined
      };
    }
    return undefined;
  }

  /**
   * Reconstructs a full multi-token Process & Timeline chain from on-chain records.
   */
  public async buildProcessTimeline(
    tokenId: number | string,
    chainId = 97
  ): Promise<ProcessTimelineResult | null> {
    const targetId = String(tokenId).trim();
    if (!targetId) return null;

    const targetChainId = Number(chainId || this.web3Service.chainId() || 97);
    const contractAddress = DEFAULT_EVIDENCE_CONTRACTS[targetChainId];
    if (!contractAddress) return null;

    const targetLookup = await this.lookupTokenOnChain(targetId, targetChainId);
    if (!targetLookup.found) return null;

    const nodesMap = new Map<string, ProcessTimelineNode>();
    const addNode = (item: {
      tokenId: string;
      issuer?: string;
      owner?: string;
      blockTimestamp?: number;
      tokenURI?: string;
      commitmentHash?: string;
      metadata?: any;
    }) => {
      const processLink = this.extractProcessLink(item.metadata);
      nodesMap.set(String(item.tokenId), {
        tokenId: String(item.tokenId),
        issuer: item.issuer || '',
        owner: item.owner || item.issuer || '',
        blockTimestamp: Number(item.blockTimestamp || 0),
        tokenURI: item.tokenURI || '',
        commitmentHash: item.commitmentHash || '',
        metadata: item.metadata,
        processLink,
        linkIntegrity: processLink ? 'valid' : 'standalone'
      });
    };

    addNode(targetLookup);

    // 1. Walk backward through parentTokenId chain
    const visited = new Set<string>([targetId]);
    let cursorLink = this.extractProcessLink(targetLookup.metadata);
    let rootTokenId = cursorLink?.rootTokenId || targetId;

    while (cursorLink?.parentTokenId && !visited.has(cursorLink.parentTokenId) && visited.size < 50) {
      const parentId = String(cursorLink.parentTokenId);
      visited.add(parentId);
      const parentLookup = await this.lookupTokenOnChain(parentId, targetChainId);
      if (!parentLookup.found) break;
      addNode(parentLookup);
      const parentLink = this.extractProcessLink(parentLookup.metadata);
      if (parentLink?.rootTokenId) {
        rootTokenId = parentLink.rootTokenId;
      } else {
        rootTokenId = parentId;
      }
      cursorLink = parentLink;
    }

    // 2. Scan on-chain tokens to discover forward/descendant tokens in the same root chain
    try {
      const chainInfo = POPULAR_CHAINS.find((c) => c.chainId === String(targetChainId));
      const rpcUrl = chainInfo?.rpcUrl || 'https://bsc-testnet-rpc.publicnode.com';
      const provider = new JsonRpcProvider(rpcUrl);
      const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, provider);
      const total = Number(await (contract as any)['totalEvidences']());
      const maxScan = Math.min(total, 100);
      const idsToCheck: number[] = [];
      for (let i = 1; i <= maxScan; i++) {
        if (!nodesMap.has(String(i))) {
          idsToCheck.push(i);
        }
      }

      const batchSize = 8;
      for (let i = 0; i < idsToCheck.length; i += batchSize) {
        const batch = idsToCheck.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((id) => this.lookupTokenOnChain(id, targetChainId).catch(() => null))
        );
        for (const res of results) {
          if (!res || !res.found) continue;
          const link = this.extractProcessLink(res.metadata);
          if (
            link &&
            (String(link.rootTokenId) === String(rootTokenId) ||
              String(link.parentTokenId) === String(rootTokenId) ||
              nodesMap.has(String(link.parentTokenId)))
          ) {
            addNode(res);
          }
        }
      }
    } catch (err) {
      console.warn('Could not scan forward process nodes:', err);
    }

    // 3. Sort chronologically and verify hash-chain links + calculate delta time
    const sorted = Array.from(nodesMap.values()).sort((a, b) => {
      const stepA = a.processLink?.stepIndex ?? 0;
      const stepB = b.processLink?.stepIndex ?? 0;
      if (stepA !== stepB) return stepA - stepB;
      return a.blockTimestamp - b.blockTimestamp;
    });

    let isChainIntact = true;
    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];
      if (i === 0) {
        current.linkIntegrity = sorted.length > 1 || current.processLink ? 'root' : 'standalone';
        current.deltaFromPreviousSeconds = undefined;
      } else {
        const prev = sorted[i - 1];
        current.deltaFromPreviousSeconds = Math.max(0, current.blockTimestamp - prev.blockTimestamp);
        const parentNode = current.processLink?.parentTokenId
          ? nodesMap.get(String(current.processLink.parentTokenId))
          : prev;
        if (
          parentNode &&
          current.processLink?.prevCommitmentHash &&
          parentNode.commitmentHash.toLowerCase() ===
            current.processLink.prevCommitmentHash.toLowerCase() &&
          current.blockTimestamp >= parentNode.blockTimestamp
        ) {
          current.linkIntegrity = 'valid';
        } else {
          current.linkIntegrity = 'mismatch';
          isChainIntact = false;
        }

        const currentAddress = (current.owner || current.issuer || '').toLowerCase();
        const parentAddress = parentNode
          ? (parentNode.owner || parentNode.issuer || '').toLowerCase()
          : '';
        current.isDifferentIssuerFromPrevious =
          Boolean(currentAddress && parentAddress && currentAddress !== parentAddress);
      }
    }

    const totalDurationSeconds =
      sorted.length > 1
        ? Math.max(0, sorted[sorted.length - 1].blockTimestamp - sorted[0].blockTimestamp)
        : 0;

    return {
      targetTokenId: targetId,
      rootTokenId: String(rootTokenId),
      nodes: sorted,
      totalDurationSeconds,
      isChainIntact
    };
  }

  /**
   * Syncs Evidence SBT tokens owned/issued by the connected wallet directly from on-chain storage.
   */
  public async syncWalletEvidencesFromChain(chainId = 97): Promise<number> {
    const walletAddress = this.web3Service.address();
    if (!walletAddress) return 0;

    const targetChainId = Number(chainId || this.web3Service.chainId() || 97);
    const contractAddress = DEFAULT_EVIDENCE_CONTRACTS[targetChainId];
    if (!contractAddress) return 0;

    const chainInfo = POPULAR_CHAINS.find((c) => c.chainId === String(targetChainId));
    const rpcUrl = chainInfo?.rpcUrl || 'https://bsc-testnet-rpc.publicnode.com';
    const provider = new JsonRpcProvider(rpcUrl);
    const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, provider);

    const total = Number(await (contract as any)['totalEvidences']());
    const startId = Math.max(1, total - 99);
    const existingByToken = new Map<string, EvidenceRecordItem>();
    for (const item of this.evidenceList()) {
      if (item.tokenId != null && (!item.chainId || String(item.chainId) === String(targetChainId))) {
        existingByToken.set(String(item.tokenId), item);
      }
    }

    let addedCount = 0;
    const normalizedWallet = walletAddress.toLowerCase();

    const batchSize = 8;
    for (let i = total; i >= startId; i -= batchSize) {
      const batch: number[] = [];
      for (let j = i; j > i - batchSize && j >= startId; j--) {
        const existing = existingByToken.get(String(j));
        if (!existing || !existing.owner) {
          batch.push(j);
        }
      }
      if (batch.length === 0) continue;

      const records = await Promise.all(
        batch.map(async (id) => {
          try {
            const [rec, ownerAddr] = await Promise.all([
              (contract as any)['getEvidence'](id),
              (contract as any)['ownerOf'](id).catch(() => null)
            ]);
            return { id, rec, ownerAddr: ownerAddr ? String(ownerAddr) : undefined };
          } catch {
            return null;
          }
        })
      );

      for (const item of records) {
        if (!item) continue;
        const issuer: string = item.rec.issuer;
        const owner: string = item.ownerAddr || issuer;
        const isOwnedByWallet =
          owner.toLowerCase() === normalizedWallet || issuer.toLowerCase() === normalizedWallet;
        if (!isOwnedByWallet) continue;

        const existing = existingByToken.get(String(item.id));
        if (existing) {
          this.saveEvidenceRecord({
            ...existing,
            owner,
            issuer: existing.issuer || issuer,
            chainId: existing.chainId ?? targetChainId,
            networkName: existing.networkName || chainInfo?.name || 'BSC Testnet',
            blockTimestamp: existing.blockTimestamp || Number(item.rec.blockTimestamp),
            tokenURI: existing.tokenURI || String(item.rec.tokenURI || '')
          });
          continue;
        }

        const tokenURI: string = item.rec.tokenURI;
        const metadata = await this.parseTokenUriMetadata(tokenURI);
        const processLink = this.extractProcessLink(metadata);
        const categoryAttr = Array.isArray(metadata?.attributes)
          ? metadata.attributes.find((a: any) => a?.trait_type === 'Category')?.value
          : undefined;
        const assetNameAttr = Array.isArray(metadata?.attributes)
          ? metadata.attributes.find((a: any) => a?.trait_type === 'Asset Name')?.value
          : undefined;

        const recordItem: EvidenceRecordItem = {
          id: `evd-${targetChainId}-${item.id}`,
          tokenId: String(item.id),
          issuer,
          owner,
          blockTimestamp: Number(item.rec.blockTimestamp),
          tokenURI,
          commitmentHash: String(item.rec.commitmentHash),
          publicMetadata: {
            assetName:
              assetNameAttr ||
              String(metadata?.name || `Evidence SBT #${item.id}`).replace(/^Evidence SBT:\s*/i, ''),
            category: categoryAttr || 'handover',
            description: metadata?.description || '',
            imageUrl: metadata?.image || '',
            processLink
          },
          networkName: chainInfo?.name || 'BSC Testnet',
          chainId: targetChainId,
          isRevealed: false,
          processLink
        };

        this.saveEvidenceRecord(recordItem);
        addedCount++;
      }
    }

    return addedCount;
  }

  /**
   * Requests geolocation from browser.
   */
  public async getCurrentLocation(): Promise<{ lat: number; lng: number; accuracy: number }> {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('Geolocation is not supported by this browser.'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            accuracy: Math.round(pos.coords.accuracy)
          });
        },
        (err) => reject(err),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }

  /**
   * Mints an Evidence SBT on-chain with IPFS pinning for image and metadata.
   */
  public async mintEvidence(
    publicMetadata: PublicEvidenceMetadata,
    sensitivePayload: SensitiveEvidencePayload,
    imageFile?: File | Blob,
    attachmentPreviews?: Record<string, string>
  ): Promise<{ record: EvidenceRecordItem; proofFile: EvidenceProofFile }> {
    const commitmentHash = this.calculateCommitmentHash(sensitivePayload);
    const userAddress = this.web3Service.address() || '0xLocalPreview' + Math.floor(Math.random() * 10000);
    const configuredId =
      typeof this.web3Service.configuredChainId === 'function' ? this.web3Service.configuredChainId() : null;
    const chainId = Number(configuredId || this.web3Service.chainId() || 97);
    const networkName = this.web3Service.networkName();

    // 1. Upload photo to IPFS if imageFile is provided
    let imageIpfsUri = publicMetadata.imageUrl;
    let imageIpfsCid: string | undefined = publicMetadata.imageIpfsCid;

    if (imageFile) {
      try {
        const pinRes = await this.ipfsService.uploadFile(imageFile, publicMetadata.imageFileName || 'evidence.jpg');
        imageIpfsCid = pinRes.cid;
        imageIpfsUri = pinRes.ipfsUri;
        publicMetadata.imageUrl = pinRes.gatewayUrl;
        publicMetadata.imageIpfsCid = pinRes.cid;
      } catch (err) {
        console.warn('IPFS image upload failed, continuing with fallback:', err);
      }
    }

    // 2. Build NFT Metadata conforming to OpenSea / ERC-721 metadata standard
    const processLink = publicMetadata.processLink || sensitivePayload.processLink;
    const tokenMetadata: Record<string, any> = {
      name: `Evidence Token: ${publicMetadata.assetName}`,
      description: publicMetadata.description,
      image: imageIpfsUri || publicMetadata.imageUrl,
      attributes: [
        { trait_type: 'Category', value: publicMetadata.category },
        { trait_type: 'Asset Name', value: publicMetadata.assetName },
        { trait_type: 'Commitment Hash', value: commitmentHash },
        { trait_type: 'Standard', value: 'ERC-5192 (Non-Transferable)' },
        { trait_type: 'Timestamp', value: Math.floor(Date.now() / 1000) },
        ...(imageIpfsCid ? [{ trait_type: 'IPFS Image CID', value: imageIpfsCid }] : []),
        ...(processLink
          ? [
              { trait_type: 'Root Token ID', value: String(processLink.rootTokenId) },
              { trait_type: 'Parent Token ID', value: String(processLink.parentTokenId) },
              { trait_type: 'Step Index', value: Number(processLink.stepIndex) },
              { trait_type: 'Process Stage', value: processLink.stageType },
              { trait_type: 'Previous Commitment Hash', value: processLink.prevCommitmentHash }
            ]
          : [])
      ],
      ...(processLink ? { properties: { processLink } } : {})
    };

    // 3. Upload Metadata JSON to IPFS
    let tokenURI =
      'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(tokenMetadata))));
    let metadataIpfsCid: string | undefined = publicMetadata.metadataIpfsCid;

    try {
      const metaRes = await this.ipfsService.uploadJson(tokenMetadata, `${publicMetadata.assetName}.json`);
      if (metaRes.cid && !metaRes.cid.startsWith('bafkrei')) {
        tokenURI = metaRes.ipfsUri;
        metadataIpfsCid = metaRes.cid;
        publicMetadata.metadataIpfsCid = metaRes.cid;
      }
    } catch (err) {
      console.warn('IPFS metadata upload failed, falling back to data URI:', err);
    }

    let tokenId: number | string = Date.now();
    let txHash: string | undefined;

    // Check if live contract interaction is possible
    const contractAddress = DEFAULT_EVIDENCE_CONTRACTS[chainId];

    if (!this.web3Service.isConnected()) {
      throw new Error('Wallet is not connected. Please connect your Web3 wallet first.');
    }

    if (!contractAddress) {
      throw new Error(`Evidence contract is currently deployed on BSC Testnet (Chain ID 97). Please switch network.`);
    }

    try {
      const tx = await this.web3Service.executeContractTx(
        async (overrides) => {
          const signer = await this.web3Service.getSigner(chainId);
          if (!signer) {
            throw new Error('Signer is not available from wallet provider.');
          }
          const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, signer);
          return await (contract as any)['mintEvidence'](tokenURI, commitmentHash, overrides);
        },
        {
          chainId,
          networkName,
          toAddress: contractAddress,
          skipSuccessModal: true,
          skipErrorToast: true
        }
      );
      txHash = tx.hash;
      const receipt = await tx.wait();

      // Extract tokenId from event if available
      if (receipt?.logs) {
        const contractInterface = new Interface(EVIDENCE_SBT_ABI);
        for (const log of receipt.logs) {
          try {
            const parsed = contractInterface.parseLog(log);
            if (parsed?.name === 'EvidenceMinted' && (parsed.args as any)?.['tokenId']) {
              tokenId = (parsed.args as any)['tokenId'].toString();
              break;
            }
          } catch {
            // Ignore non-contract logs
          }
        }
      }
    } catch (err: any) {
      console.error('Smart contract transaction failed:', err);
      const friendlyMessage =
        typeof this.web3Service.formatWeb3Error === 'function'
          ? this.web3Service.formatWeb3Error(err)
          : err?.shortMessage || err?.reason || err?.message || 'Smart contract transaction failed';
      throw new Error(friendlyMessage);
    }

    const proofFile: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId,
      chainId,
      contractAddress: contractAddress || '0x0000000000000000000000000000000000000000',
      ...(txHash ? { txHash } : {}),
      commitmentHash,
      publicMetadata,
      sensitivePayload,
      ...(attachmentPreviews && Object.keys(attachmentPreviews).length > 0
        ? { attachmentPreviews }
        : {}),
      createdIso: new Date().toISOString(),
      ipfsTokenUri: tokenURI.startsWith('ipfs://') ? tokenURI : undefined
    };

    const record: EvidenceRecordItem = {
      id: `evd-${chainId}-${tokenId}`,
      tokenId,
      issuer: userAddress,
      owner: userAddress,
      blockTimestamp: Math.floor(Date.now() / 1000),
      tokenURI,
      commitmentHash,
      publicMetadata,
      txHash,
      networkName,
      chainId,
      isRevealed: true,
      revealedData: sensitivePayload,
      proofFile,
      imageIpfsCid,
      metadataIpfsCid,
      ...(processLink ? { processLink } : {})
    };

    this.saveEvidenceRecord(record);

    return { record, proofFile };
  }

  /**
   * Saves record to storage and updates signal.
   */
  public saveEvidenceRecord(record: EvidenceRecordItem): void {
    const current = this.evidenceList();
    const updated = [record, ...current.filter((item) => item.id !== record.id)];
    this.evidenceList.set(updated);
    this.saveToStorage(updated);
  }

  /**
   * Deletes a local evidence record.
   */
  public deleteEvidenceRecord(id: string): void {
    const updated = this.evidenceList().filter((item) => item.id !== id);
    this.evidenceList.set(updated);
    this.saveToStorage(updated);
  }

  private loadFromStorage(): EvidenceRecordItem[] {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private saveToStorage(items: EvidenceRecordItem[]): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      try {
        const compacted = items.map((item) => ({
          ...item,
          publicMetadata: item.publicMetadata.imageUrl?.startsWith('data:')
            ? { ...item.publicMetadata, imageUrl: '' }
            : item.publicMetadata,
          proofFile: item.proofFile
            ? { ...item.proofFile, attachmentPreviews: undefined }
            : undefined
        }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(compacted));
      } catch {
        // LocalStorage full or private browsing
      }
    }
  }
}
