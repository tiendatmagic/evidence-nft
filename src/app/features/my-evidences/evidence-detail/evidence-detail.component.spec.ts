import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { EvidenceDetailComponent } from './evidence-detail.component';
import { EvidenceService } from '@core/services/evidence.service';

describe('EvidenceDetailComponent', () => {
  let component: EvidenceDetailComponent;
  let fixture: ComponentFixture<EvidenceDetailComponent>;
  let evidenceService: EvidenceService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EvidenceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ tokenId: '2' }))
          }
        }
      ]
    }).compileComponents();

    evidenceService = TestBed.inject(EvidenceService);
    vi.spyOn(evidenceService, 'lookupTokenOnChain').mockResolvedValue({
      found: true,
      tokenId: '2',
      issuer: '0x1111111111111111111111111111111111111111',
      owner: '0x1111111111111111111111111111111111111111',
      blockTimestamp: 1700000000,
      tokenURI: '',
      commitmentHash: '0xabc123',
      metadata: {
        name: 'Evidence SBT: Watch',
        description: 'On-chain detail description',
        image: ''
      }
    });

    fixture = TestBed.createComponent(EvidenceDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create and load evidence record by route tokenId', () => {
    expect(component).toBeTruthy();
    expect(component.tokenId()).toBe('2');
    expect(component.record()?.tokenId).toBe('2');
    expect(component.record()?.publicMetadata.assetName).toBe('Watch');
    expect(component.isLoading()).toBe(false);
  });

  it('should prefer local record when available in evidenceList', async () => {
    evidenceService.saveEvidenceRecord({
      id: 'local-2',
      tokenId: '2',
      issuer: '0x2222222222222222222222222222222222222222',
      owner: '0x2222222222222222222222222222222222222222',
      blockTimestamp: 1700000100,
      tokenURI: '',
      commitmentHash: '0xdef456',
      chainId: 97,
      publicMetadata: {
        assetName: 'Local Watch',
        category: 'hardware',
        description: 'Local desc',
        imageUrl: ''
      },
      isRevealed: false
    });

    await component.loadRecord('2');
    expect(component.record()?.id).toBe('local-2');
    expect(component.record()?.publicMetadata.assetName).toBe('Local Watch');
  });
});
