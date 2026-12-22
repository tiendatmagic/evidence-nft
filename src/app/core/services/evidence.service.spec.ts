import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { EvidenceService, SensitiveEvidencePayload, EvidenceProofFile } from './evidence.service';
import { Web3Service } from './web3.service';
import { ToastService } from './toast.service';

describe('EvidenceService', () => {
  let service: EvidenceService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        EvidenceService,
        {
          provide: Web3Service,
          useValue: {
            address: () => '0x1234567890123456789012345678901234567890',
            chainId: () => 97,
            networkName: () => 'BSC Testnet',
            getSigner: async () => null,
            isConnected: () => false
          }
        },
        {
          provide: ToastService,
          useValue: {
            success: () => {},
            error: () => {},
            info: () => {},
            warning: () => {}
          }
        }
      ]
    });
    service = TestBed.inject(EvidenceService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should generate a valid 32-byte hex salt', () => {
    const salt = service.generateRandomSalt();
    expect(salt.startsWith('0x')).toBe(true);
    expect(salt.length).toBe(66);
  });

  it('should sort keys deterministically in toCanonicalJson', () => {
    const obj1 = { b: 2, a: 1, c: { y: 20, x: 10 } };
    const obj2 = { c: { x: 10, y: 20 }, a: 1, b: 2 };
    expect(service.toCanonicalJson(obj1)).toBe(service.toCanonicalJson(obj2));
    expect(service.toCanonicalJson(obj1)).toBe('{"a":1,"b":2,"c":{"x":10,"y":20}}');
  });

  it('should calculate keccak256 commitment hash', () => {
    const payload: SensitiveEvidencePayload = {
      salt: '0x1111111111111111111111111111111111111111111111111111111111111111',
      deviceSerial: 'SERIAL123',
      privateNotes: 'Test notes',
      clientTimestamp: 1700000000000,
      gps: { lat: 10.7, lng: 106.6, accuracy: 5 }
    };
    const hash = service.calculateCommitmentHash(payload);
    expect(hash.startsWith('0x')).toBe(true);
    expect(hash.length).toBe(66);
  });

  it('should correctly verify untampered proof and detect tampered payload', () => {
    const payload: SensitiveEvidencePayload = {
      salt: '0x2222222222222222222222222222222222222222222222222222222222222222',
      deviceSerial: 'SERIAL-ABC',
      privateNotes: 'Authentic note',
      clientTimestamp: 1700000000000
    };
    const commitmentHash = service.calculateCommitmentHash(payload);

    const proofFile: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      commitmentHash,
      publicMetadata: {
        assetName: 'MacBook',
        category: 'damage',
        description: 'Broken screen',
        imageUrl: ''
      },
      sensitivePayload: payload,
      createdIso: new Date().toISOString()
    };

    // Valid check
    const validResult = service.verifyProofLocally(proofFile);
    expect(validResult.isValid).toBe(true);

    // Tampered check
    const tamperedProof: EvidenceProofFile = {
      ...proofFile,
      sensitivePayload: {
        ...payload,
        deviceSerial: 'SERIAL-TAMPERED'
      }
    };
    const invalidResult = service.verifyProofLocally(tamperedProof);
    expect(invalidResult.isValid).toBe(false);
  });

  it('should save and delete evidence record in memory/storage', () => {
    const initialCount = service.evidenceList().length;
    const testRecord = {
      id: 'test-id-123',
      issuer: '0x123',
      blockTimestamp: 1700000000,
      tokenURI: '',
      commitmentHash: '0xabc',
      publicMetadata: {
        assetName: 'Test Item',
        category: 'handover',
        description: 'Test desc',
        imageUrl: ''
      }
    };

    service.saveEvidenceRecord(testRecord);
    expect(service.evidenceList().some((r) => r.id === 'test-id-123')).toBe(true);

    service.deleteEvidenceRecord('test-id-123');
    expect(service.evidenceList().some((r) => r.id === 'test-id-123')).toBe(false);
  });

  it('should compute deterministic SHA-256 hash for files and include customFields in commitment', async () => {
    const blob = new Blob(['evidence-video-bytes'], { type: 'video/mp4' });
    const fileSha256 = await service.calculateFileSha256(blob);
    expect(fileSha256.startsWith('0x')).toBe(true);
    expect(fileSha256.length).toBe(66);

    const basePayload: SensitiveEvidencePayload = {
      salt: '0x3333333333333333333333333333333333333333333333333333333333333333',
      deviceSerial: 'SN-001',
      privateNotes: 'Base note',
      clientTimestamp: 1700000000000
    };

    const withCustomFields: SensitiveEvidencePayload = {
      ...basePayload,
      customFields: service.normalizeCustomFields([
        {
          id: 'cf_1',
          label: 'Unboxing Video',
          type: 'video',
          value: 'unboxing.mp4',
          fileMeta: {
            name: 'unboxing.mp4',
            size: blob.size,
            mimeType: 'video/mp4',
            sha256: fileSha256
          }
        }
      ])
    };

    const hashWithoutCustom = service.calculateCommitmentHash(basePayload);
    const hashWithCustom = service.calculateCommitmentHash(withCustomFields);
    expect(hashWithCustom).not.toBe(hashWithoutCustom);
  });

  it('should extract processLink from token metadata properties', () => {
    const metadata = {
      name: 'Evidence SBT: Laptop',
      properties: {
        processLink: {
          rootTokenId: '1',
          parentTokenId: '1',
          stepIndex: 1,
          stageType: 'incident',
          stageLabel: 'Screen cracked',
          prevCommitmentHash: '0xabc',
          prevBlockTimestamp: 1700000000
        }
      }
    };

    const link = service.extractProcessLink(metadata);
    expect(link).toBeTruthy();
    expect(link?.rootTokenId).toBe('1');
    expect(link?.parentTokenId).toBe('1');
    expect(link?.stepIndex).toBe(1);
    expect(link?.stageType).toBe('incident');
    expect(link?.prevCommitmentHash).toBe('0xabc');
  });

  it('should detect tampered publicMetadata against on-chain tokenURI metadata', () => {
    const onChainMeta = {
      name: 'Evidence SBT: Iphone 18',
      description: 'Damaged at handover',
      image: 'ipfs://bafkreicbypy7hxjxdgyheytyd2yqrcni543ou7ybd7vskkekho52u5vszy',
      attributes: [
        { trait_type: 'Category', value: 'damage' },
        { trait_type: 'Asset Name', value: 'Iphone 18' },
        { trait_type: 'IPFS Image CID', value: 'bafkreicbypy7hxjxdgyheytyd2yqrcni543ou7ybd7vskkekho52u5vszy' }
      ]
    };

    const realMeta = {
      assetName: 'Iphone 18',
      category: 'damage',
      description: 'Damaged at handover',
      imageUrl: 'https://gateway.pinata.cloud/ipfs/bafkreicbypy7hxjxdgyheytyd2yqrcni543ou7ybd7vskkekho52u5vszy',
      imageIpfsCid: 'bafkreicbypy7hxjxdgyheytyd2yqrcni543ou7ybd7vskkekho52u5vszy'
    };

    const fakeMeta = {
      ...realMeta,
      assetName: 'Iphone 18.5'
    };

    expect(service.comparePublicMetadataWithOnChain(realMeta, onChainMeta)).toEqual({
      matched: true,
      mismatches: []
    });

    const fakeCheck = service.comparePublicMetadataWithOnChain(fakeMeta, onChainMeta);
    expect(fakeCheck.matched).toBe(false);
    expect(fakeCheck.mismatches).toContain('assetName');

    const fakeImageUrlCheck = service.comparePublicMetadataWithOnChain(
      { ...realMeta, imageUrl: 'https://evil.example/fake.jpg' },
      onChainMeta
    );
    expect(fakeImageUrlCheck.matched).toBe(false);
    expect(fakeImageUrlCheck.mismatches).toContain('image');
  });

  it('should verify inline attachmentPreviews against sealed SHA-256', async () => {
    const rawContent = 'evidence-preview-bytes';
    const expectedSha256 = await service.calculateFileSha256(new Blob([rawContent]));
    const base64Valid = btoa(rawContent);
    const base64Fake = btoa('tampered-preview-bytes');

    const payload: SensitiveEvidencePayload = {
      salt: '0x4444444444444444444444444444444444444444444444444444444444444444',
      deviceSerial: 'SN-1',
      privateNotes: 'Notes',
      clientTimestamp: 1700000000000,
      customFields: [
        {
          id: 'cf_img',
          label: 'Photo',
          type: 'image',
          value: 'photo.jpg',
          fileMeta: {
            name: 'photo.jpg',
            size: rawContent.length,
            mimeType: 'image/jpeg',
            sha256: expectedSha256
          }
        }
      ]
    };

    const proofBase: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId: '3',
      commitmentHash: service.calculateCommitmentHash(payload),
      publicMetadata: {
        assetName: 'Iphone 18',
        category: 'damage',
        description: 'Test',
        imageUrl: ''
      },
      sensitivePayload: payload,
      attachmentPreviews: {
        cf_img: `data:image/jpeg;base64,${base64Valid}`
      },
      createdIso: new Date().toISOString()
    };

    expect(await service.verifyAttachmentPreviews(proofBase)).toEqual({
      valid: true,
      mismatchedIds: []
    });

    const tamperedPreviewProof: EvidenceProofFile = {
      ...proofBase,
      attachmentPreviews: {
        cf_img: `data:image/jpeg;base64,${base64Fake}`
      }
    };
    expect(await service.verifyAttachmentPreviews(tamperedPreviewProof)).toEqual({
      valid: false,
      mismatchedIds: ['cf_img']
    });
  });

  it('should evaluate overall verification status strictly for forged or unverified proofs', () => {
    const payload: SensitiveEvidencePayload = {
      salt: '0x5555555555555555555555555555555555555555555555555555555555555555',
      deviceSerial: 'SN-1',
      privateNotes: 'Notes',
      clientTimestamp: 1700000000000
    };
    const hash = service.calculateCommitmentHash(payload);
    const proof: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId: '3',
      commitmentHash: hash,
      publicMetadata: {
        assetName: 'Iphone 18.5',
        category: 'damage',
        description: 'Test',
        imageUrl: ''
      },
      sensitivePayload: payload,
      createdIso: new Date().toISOString()
    };

    const localValid = service.verifyProofLocally(proof);

    // Tampered publicMetadata even though local hash matches
    const metaMismatchSummary = service.evaluateProofVerification(proof, localValid, {
      isOnChainAvailable: true,
      isVerifiedOnChain: false,
      isCommitmentMatched: true,
      isPublicMetadataMatched: false,
      publicMetadataMismatches: ['assetName']
    });
    expect(metaMismatchSummary.status).toBe('invalid');
    expect(metaMismatchSummary.failureReasons).toContain('onchain_public_metadata_mismatch');

    // Forged JSON where attacker updated both payload and commitmentHash
    const chainMismatchSummary = service.evaluateProofVerification(proof, localValid, {
      isOnChainAvailable: true,
      isVerifiedOnChain: false,
      isCommitmentMatched: false,
      isPublicMetadataMatched: true
    });
    expect(chainMismatchSummary.status).toBe('invalid');
    expect(chainMismatchSummary.failureReasons).toContain('onchain_commitment_mismatch');

    // Unverified on-chain (e.g. token missing on blockchain)
    const unverifiedSummary = service.evaluateProofVerification(proof, localValid, {
      isOnChainAvailable: false
    });
    expect(unverifiedSummary.status).toBe('unverified_onchain');
    expect(unverifiedSummary.failureReasons).toContain('onchain_unavailable');
  });

  it('should resolve downloadable proof from proofFile or revealedData and filter records by wallet', () => {
    const walletA = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const walletB = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

    const payload: SensitiveEvidencePayload = {
      salt: '0x4444444444444444444444444444444444444444444444444444444444444444',
      deviceSerial: 'SN-LOCAL-1',
      privateNotes: 'Local proof retained',
      clientTimestamp: 1700000000000
    };
    const commitmentHash = service.calculateCommitmentHash(payload);

    const proofFile: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId: '101',
      chainId: 97,
      contractAddress: '0xaF57AEF1410a9B32de06A29125C99DfdD9831b15',
      commitmentHash,
      publicMetadata: {
        assetName: 'Wallet A Laptop',
        category: 'handover',
        description: 'Mint with local backup',
        imageUrl: ''
      },
      sensitivePayload: payload,
      createdIso: new Date().toISOString()
    };

    service.saveEvidenceRecord({
      id: 'evd-97-101',
      tokenId: '101',
      issuer: walletA,
      owner: walletA,
      chainId: 97,
      blockTimestamp: 1700000000,
      tokenURI: '',
      commitmentHash,
      publicMetadata: proofFile.publicMetadata,
      isRevealed: true,
      revealedData: payload,
      proofFile
    });

    service.saveEvidenceRecord({
      id: 'evd-97-102',
      tokenId: '102',
      issuer: walletA,
      owner: walletA,
      chainId: 97,
      blockTimestamp: 1700000100,
      tokenURI: '',
      commitmentHash: '0x1234',
      publicMetadata: {
        assetName: 'Wallet A Onchain Only',
        category: 'handover',
        description: 'Synced from chain',
        imageUrl: ''
      },
      isRevealed: false
    });

    service.saveEvidenceRecord({
      id: 'evd-97-103',
      tokenId: '103',
      issuer: walletB,
      owner: walletB,
      chainId: 97,
      blockTimestamp: 1700000200,
      tokenURI: '',
      commitmentHash: '0x5678',
      publicMetadata: {
        assetName: 'Wallet B Item',
        category: 'damage',
        description: 'Other wallet',
        imageUrl: ''
      },
      isRevealed: false
    });

    const walletARecords = service.getRecordsForWallet(walletA, 97);
    expect(walletARecords.length).toBe(2);
    expect(walletARecords.every((r) => r.owner?.toLowerCase() === walletA.toLowerCase())).toBe(true);

    const withProof = walletARecords.find((r) => r.tokenId === '101')!;
    const onchainOnly = walletARecords.find((r) => r.tokenId === '102')!;
    expect(service.hasLocalProof(withProof)).toBe(true);
    expect(service.getDownloadableProof(withProof)?.sensitivePayload.salt).toBe(payload.salt);
    expect(service.hasLocalProof(onchainOnly)).toBe(false);
    expect(service.getDownloadableProof(onchainOnly)).toBeNull();
  });

  it('should build explorer URL prioritizing mint txHash and falling back to contract address', () => {
    expect(
      service.getEvidenceExplorerUrl(97, '0xaF57AEF1410a9B32de06A29125C99DfdD9831b15', '0x1234abcd')
    ).toBe('https://testnet.bscscan.com/tx/0x1234abcd');
    expect(
      service.getEvidenceExplorerUrl(97, '0xaF57AEF1410a9B32de06A29125C99DfdD9831b15')
    ).toBe('https://testnet.bscscan.com/address/0xaF57AEF1410a9B32de06A29125C99DfdD9831b15');
  });

  it('should flag timeline node when issuer differs from parent token owner', async () => {
    const hash1 = '0x1111111111111111111111111111111111111111111111111111111111111111';
    const hash2 = '0x2222222222222222222222222222222222222222222222222222222222222222';
    const walletA = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const walletB = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

    vi.spyOn(service, 'lookupTokenOnChain').mockImplementation(async (id: string | number) => {
      if (String(id) === '2') {
        return {
          found: true,
          tokenId: '2',
          issuer: walletB,
          owner: walletB,
          blockTimestamp: 2000,
          tokenURI: '',
          commitmentHash: hash2,
          metadata: {
            name: 'Step 2',
            properties: {
              processLink: {
                rootTokenId: '1',
                parentTokenId: '1',
                stepIndex: 1,
                stageType: 'progress',
                prevCommitmentHash: hash1
              }
            }
          }
        };
      }
      return {
        found: true,
        tokenId: '1',
        issuer: walletA,
        owner: walletA,
        blockTimestamp: 1000,
        tokenURI: '',
        commitmentHash: hash1,
        metadata: { name: 'Step 1' }
      };
    });

    const timeline = await service.buildProcessTimeline('2', 97);
    expect(timeline).not.toBeNull();
    expect(timeline!.nodes.length).toBe(2);
    expect(timeline!.nodes[0].isDifferentIssuerFromPrevious).toBeUndefined();
    expect(timeline!.nodes[1].linkIntegrity).toBe('valid');
    expect(timeline!.nodes[1].isDifferentIssuerFromPrevious).toBe(true);
  });
});
