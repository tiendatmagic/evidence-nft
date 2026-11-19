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

  it('should handle on-chain token lookup call', async () => {
    const lookupSpy = vi.spyOn(evidenceService, 'lookupTokenOnChain').mockResolvedValue({
      found: true,
      tokenId: '1',
      issuer: '0x123',
      blockTimestamp: 1700000000,
      tokenURI: 'ipfs://test',
      commitmentHash: '0xabc'
    });

    await component.executeLookup('1');

    expect(lookupSpy).toHaveBeenCalledWith('1', 97);
    expect(component.lookupResult()?.found).toBe(true);
    expect(component.lookupResult()?.tokenId).toBe('1');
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
  });
});
