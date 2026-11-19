import { Injectable, inject, signal } from '@angular/core';
import { keccak256, toUtf8Bytes, Contract, JsonRpcProvider } from 'ethers';
import { Web3Service } from './web3.service';
import { ToastService } from './toast.service';
import { IpfsService } from './ipfs.service';
import { EVIDENCE_SBT_ABI, DEFAULT_EVIDENCE_CONTRACTS } from '../constants/evidence-sbt.contract';
import { POPULAR_CHAINS } from '../utils/blockchain.utils';

export interface SensitiveEvidencePayload {
  salt: string;
  gps?: {
    lat: number;
    lng: number;
    accuracy?: number;
  } | null;
  deviceSerial: string;
  deviceModel?: string;
  macAddress?: string;
  privateNotes: string;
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
}

export interface EvidenceProofFile {
  version: '1.0';
  standard: 'ERC-5192-COMMIT-REVEAL';
  tokenId?: number | string;
  chainId?: number | string;
  contractAddress?: string;
  commitmentHash: string;
  publicMetadata: PublicEvidenceMetadata;
  sensitivePayload: SensitiveEvidencePayload;
  createdIso: string;
  ipfsTokenUri?: string;
}

export interface EvidenceRecordItem {
  id: string;
  tokenId?: number | string;
  issuer: string;
  blockTimestamp: number;
  tokenURI: string;
  commitmentHash: string;
  publicMetadata: PublicEvidenceMetadata;
  txHash?: string;
  networkName?: string;
  chainId?: number | string;
  isRevealed?: boolean;
  revealedData?: SensitiveEvidencePayload;
  imageIpfsCid?: string;
  metadataIpfsCid?: string;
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
    const sortedKeys = Object.keys(record).sort();
    const parts = sortedKeys.map(
      (key) => `${JSON.stringify(key)}:${this.toCanonicalJson(record[key])}`
    );
    return '{' + parts.join(',') + '}';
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
   * Verifies proof file against on-chain smart contract data if contract is deployed.
   */
  public async verifyProofOnChain(proof: EvidenceProofFile): Promise<{
    isOnChainAvailable: boolean;
    isVerifiedOnChain?: boolean;
    onChainIssuer?: string;
    onChainTimestamp?: number;
    onChainHash?: string;
    error?: string;
  }> {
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

      const localHash = this.calculateCommitmentHash(proof.sensitivePayload);
      const isVerifiedOnChain = onChainHash.toLowerCase() === localHash.toLowerCase();

      return {
        isOnChainAvailable: true,
        isVerifiedOnChain,
        onChainIssuer,
        onChainTimestamp,
        onChainHash
      };
    } catch (err: any) {
      return {
        isOnChainAvailable: false,
        error: err?.message || 'Failed to query on-chain evidence record'
      };
    }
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

      const record = await (contract as any)['getEvidence'](tokenId);
      const issuer: string = record.issuer;
      const blockTimestamp: number = Number(record.blockTimestamp);
      const tokenURI: string = record.tokenURI;
      const commitmentHash: string = record.commitmentHash;

      let metadata: any = null;
      if (tokenURI) {
        try {
          if (tokenURI.startsWith('data:application/json;base64,')) {
            const base64Data = tokenURI.replace('data:application/json;base64,', '');
            metadata = JSON.parse(decodeURIComponent(escape(atob(base64Data))));
          } else if (tokenURI.startsWith('ipfs://') || tokenURI.startsWith('http')) {
            const gatewayUrl = this.toGatewayUrl(tokenURI);
            const res = await fetch(gatewayUrl);
            if (res.ok) {
              metadata = await res.json();
            }
          }
        } catch (parseErr) {
          console.warn('Could not parse tokenURI metadata:', parseErr);
        }
      }

      return {
        found: true,
        tokenId: String(tokenId),
        issuer,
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
    imageFile?: File | Blob
  ): Promise<{ record: EvidenceRecordItem; proofFile: EvidenceProofFile }> {
    const commitmentHash = this.calculateCommitmentHash(sensitivePayload);
    const userAddress = this.web3Service.address() || '0xLocalPreview' + Math.floor(Math.random() * 10000);
    const chainId = Number(this.web3Service.chainId() || 97);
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
    const tokenMetadata = {
      name: `Evidence SBT: ${publicMetadata.assetName}`,
      description: publicMetadata.description,
      image: imageIpfsUri || publicMetadata.imageUrl,
      attributes: [
        { trait_type: 'Category', value: publicMetadata.category },
        { trait_type: 'Asset Name', value: publicMetadata.assetName },
        { trait_type: 'Commitment Hash', value: commitmentHash },
        { trait_type: 'Standard', value: 'ERC-5192 Soulbound' },
        { trait_type: 'Timestamp', value: Math.floor(Date.now() / 1000) },
        ...(imageIpfsCid ? [{ trait_type: 'IPFS Image CID', value: imageIpfsCid }] : [])
      ]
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
      const signer = await this.web3Service.getSigner(chainId);
      if (!signer) {
        throw new Error('Signer is not available from wallet provider.');
      }
      const contract = new Contract(contractAddress, EVIDENCE_SBT_ABI, signer);
      const tx = await (contract as any)['mintEvidence'](tokenURI, commitmentHash);
      txHash = tx.hash;
      const receipt = await tx.wait();

      // Extract tokenId from event if available
      if (receipt?.logs) {
        for (const log of receipt.logs) {
          try {
            const parsed = contract.interface.parseLog(log);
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
      throw new Error(err?.shortMessage || err?.reason || err?.message || 'Smart contract transaction failed');
    }

    const proofFile: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId,
      chainId,
      contractAddress: contractAddress || '0x0000000000000000000000000000000000000000',
      commitmentHash,
      publicMetadata,
      sensitivePayload,
      createdIso: new Date().toISOString(),
      ipfsTokenUri: tokenURI.startsWith('ipfs://') ? tokenURI : undefined
    };

    const record: EvidenceRecordItem = {
      id: `evd-${tokenId}`,
      tokenId,
      issuer: userAddress,
      blockTimestamp: Math.floor(Date.now() / 1000),
      tokenURI,
      commitmentHash,
      publicMetadata,
      txHash,
      networkName,
      chainId,
      isRevealed: true,
      revealedData: sensitivePayload,
      imageIpfsCid,
      metadataIpfsCid
    };

    this.saveEvidenceRecord(record);
    this.downloadProofFile(proofFile);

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
      // LocalStorage full or private browsing
    }
  }
}
