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
});
