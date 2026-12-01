import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { provideRouter } from '@angular/router';
import { VerifyComponent } from './verify.component';
import { EvidenceService, EvidenceProofFile } from '@core/services/evidence.service';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';

describe('VerifyComponent', () => {
  let fixture: ComponentFixture<VerifyComponent>;
  let component: VerifyComponent;
  let evidenceService: EvidenceService;

  beforeEach(async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false
      })
    });

    await TestBed.configureTestingModule({
      imports: [VerifyComponent],
      providers: [
        provideRouter([]),
        EvidenceService,
        StateService,
        TranslationService,
        ToastService
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(VerifyComponent);
    component = fixture.componentInstance;
    evidenceService = TestBed.inject(EvidenceService);
    fixture.detectChanges();
  });

  it('should create the component', () => {
    expect(component).toBeTruthy();
  });

  it('should initialize with default active tab "proof"', () => {
    expect(component.activeTab()).toBe('proof');
  });

  it('should switch tabs correctly', () => {
    component.onTabChange('lookup');
    expect(component.activeTab()).toBe('lookup');

    component.onTabChange('guide');
    expect(component.activeTab()).toBe('guide');
  });

  it('should generate Google Maps link correctly', () => {
    const url = component.getGoogleMapsUrl(10.75, 106.65);
    expect(url).toBe('https://www.google.com/maps?q=10.75,106.65');
  });

  it('should handle on-chain token lookup call and load process timeline', async () => {
    const lookupSpy = vi.spyOn(evidenceService, 'lookupTokenOnChain').mockResolvedValue({
      found: true,
      tokenId: '1',
      issuer: '0x123',
      blockTimestamp: 1700000000,
      tokenURI: 'ipfs://test',
      commitmentHash: '0xabc'
    });
    const timelineSpy = vi.spyOn(evidenceService, 'buildProcessTimeline').mockResolvedValue({
      targetTokenId: '1',
      rootTokenId: '1',
      nodes: [
        {
          tokenId: '1',
          issuer: '0x123',
          blockTimestamp: 1700000000,
          tokenURI: 'ipfs://test',
          commitmentHash: '0xabc',
          linkIntegrity: 'standalone'
        }
      ],
      totalDurationSeconds: 0,
      isChainIntact: true
    });

    await component.executeLookup('1');
    await Promise.resolve();

    expect(lookupSpy).toHaveBeenCalledWith('1', 97);
    expect(timelineSpy).toHaveBeenCalledWith('1', 97);
    expect(component.lookupResult()?.found).toBe(true);
    expect(component.lookupResult()?.tokenId).toBe('1');
    expect(component.processTimeline()?.nodes.length).toBe(1);
  });

  it('should format elapsed timeline durations cleanly', () => {
    expect(component.formatDuration(45)).toContain('45');
    expect(component.formatDuration(90061)).toContain('1');
  });

  it('should verify proof file when file is loaded', async () => {
    const dummyProof: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      commitmentHash: '0x111',
      publicMetadata: {
        assetName: 'MacBook',
        category: 'damage',
        description: 'Test',
        imageUrl: ''
      },
      sensitivePayload: {
        salt: '0x222',
        deviceSerial: 'SERIAL1',
        privateNotes: 'Notes',
        clientTimestamp: 1700000000
      },
      createdIso: new Date().toISOString()
    };

    component.verifyProofFile.set(dummyProof);

    const verifyLocalSpy = vi.spyOn(evidenceService, 'verifyProofLocally').mockReturnValue({
      isValid: true,
      calculatedHash: '0x111',
      expectedHash: '0x111'
    });

    const verifyOnChainSpy = vi.spyOn(evidenceService, 'verifyProofOnChain').mockResolvedValue({
      isOnChainAvailable: true,
      isVerifiedOnChain: true
    });

    await component.executeVerification();

    expect(verifyLocalSpy).toHaveBeenCalled();
    expect(verifyOnChainSpy).toHaveBeenCalled();
    expect(component.verifyResult()?.isValid).toBe(true);
    expect(component.verificationSummary()?.status).toBe('valid');
  });

  it('should mark verification summary invalid when on-chain publicMetadata mismatches', async () => {
    const dummyProof: EvidenceProofFile = {
      version: '1.0',
      standard: 'ERC-5192-COMMIT-REVEAL',
      tokenId: '3',
      commitmentHash: '0x111',
      publicMetadata: {
        assetName: 'Iphone 18.5',
        category: 'damage',
        description: 'Test',
        imageUrl: ''
      },
      sensitivePayload: {
        salt: '0x222',
        deviceSerial: 'SERIAL1',
        privateNotes: 'Notes',
        clientTimestamp: 1700000000
      },
      createdIso: new Date().toISOString()
    };

    component.verifyProofFile.set(dummyProof);

    vi.spyOn(evidenceService, 'verifyProofLocally').mockReturnValue({
      isValid: true,
      calculatedHash: '0x111',
      expectedHash: '0x111'
    });

    vi.spyOn(evidenceService, 'verifyProofOnChain').mockResolvedValue({
      isOnChainAvailable: true,
      isVerifiedOnChain: false,
      isCommitmentMatched: true,
      isPublicMetadataMatched: false,
      publicMetadataMismatches: ['assetName'],
      onChainHash: '0x111',
      onChainMetadata: { name: 'Evidence SBT: Iphone 18' }
    });

    await component.executeVerification();

    expect(component.verificationSummary()?.status).toBe('invalid');
    expect(component.verificationSummary()?.failureReasons).toContain('onchain_public_metadata_mismatch');
    expect(component.verificationSummary()?.publicMetadataMismatches).toEqual(['assetName']);
  });

  it('should format elapsed duration and load process timeline on lookup', async () => {
    expect(component.formatDuration(90061)).toBeTruthy();

    vi.spyOn(evidenceService, 'lookupTokenOnChain').mockResolvedValue({
      found: true,
      tokenId: '2',
      issuer: '0x123',
      blockTimestamp: 1700003600,
      tokenURI: 'ipfs://step2',
      commitmentHash: '0xdef'
    });

    const timelineSpy = vi.spyOn(evidenceService, 'buildProcessTimeline').mockResolvedValue({
      targetTokenId: '2',
      rootTokenId: '1',
      totalDurationSeconds: 3600,
      isChainIntact: true,
      nodes: [
        {
          tokenId: '1',
          issuer: '0x123',
          blockTimestamp: 1700000000,
          tokenURI: 'ipfs://root',
          commitmentHash: '0xabc',
          linkIntegrity: 'root'
        },
        {
          tokenId: '2',
          issuer: '0x123',
          blockTimestamp: 1700003600,
          tokenURI: 'ipfs://step2',
          commitmentHash: '0xdef',
          deltaFromPreviousSeconds: 3600,
          linkIntegrity: 'valid',
          processLink: {
            rootTokenId: '1',
            parentTokenId: '1',
            stepIndex: 1,
            stageType: 'progress',
            prevCommitmentHash: '0xabc'
          }
        }
      ]
    });

    await component.executeLookup('2');
    await Promise.resolve();

    expect(timelineSpy).toHaveBeenCalledWith('2', 97);
    expect(component.processTimeline()?.nodes.length).toBe(2);
    expect(component.processTimeline()?.isChainIntact).toBe(true);
  });
});
