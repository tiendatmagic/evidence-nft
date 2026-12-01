import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MintSuccessModalComponent } from './mint-success-modal.component';
import { MODAL_DATA, ModalRef } from '@core/services/modal-ref';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import { EvidenceService, EvidenceProofFile, EvidenceRecordItem } from '@core/services/evidence.service';

describe('MintSuccessModalComponent', () => {
  let fixture: ComponentFixture<MintSuccessModalComponent>;
  let component: MintSuccessModalComponent;
  let modalRefMock: { close: ReturnType<typeof vi.fn> };
  let evidenceServiceMock: any;
  let toastServiceMock: any;

  const mockProof: EvidenceProofFile = {
    version: '1.0',
    standard: 'ERC-5192-COMMIT-REVEAL',
    tokenId: '42',
    chainId: 97,
    contractAddress: '0xaF57AEF1410a9B32de06A29125C99DfdD9831b15',
    commitmentHash: '0x1234567890abcdef',
    publicMetadata: {
      assetName: 'Dell XPS 15',
      category: 'handover',
      description: 'Mint test',
      imageUrl: ''
    },
    sensitivePayload: {
      salt: '0xabcd',
      deviceSerial: 'XPS-99',
      privateNotes: 'Note',
      clientTimestamp: 1700000000000
    },
    createdIso: '2026-12-02T00:00:00.000Z'
  };

  const mockRecord: EvidenceRecordItem = {
    id: 'evd-97-42',
    tokenId: '42',
    issuer: '0x1111111111111111111111111111111111111111',
    owner: '0x1111111111111111111111111111111111111111',
    chainId: 97,
    networkName: 'BSC Testnet',
    blockTimestamp: 1700000000,
    tokenURI: 'ipfs://meta42',
    commitmentHash: '0x1234567890abcdef',
    publicMetadata: mockProof.publicMetadata,
    proofFile: mockProof
  };

  beforeEach(async () => {
    modalRefMock = { close: vi.fn() };
    evidenceServiceMock = {
      downloadProofFile: vi.fn(),
      toGatewayUrl: vi.fn((u: string) => u)
    };
    toastServiceMock = {
      success: vi.fn()
    };

    await TestBed.configureTestingModule({
      imports: [MintSuccessModalComponent],
      providers: [
        TranslationService,
        { provide: MODAL_DATA, useValue: { record: mockRecord, proofFile: mockProof } },
        { provide: ModalRef, useValue: modalRefMock },
        { provide: EvidenceService, useValue: evidenceServiceMock },
        { provide: ToastService, useValue: toastServiceMock }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(MintSuccessModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should display minted token info and download JSON proof on click', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('SBT #42');
    expect(el.textContent).toContain('Dell XPS 15');

    component.downloadProof();
    expect(evidenceServiceMock.downloadProofFile).toHaveBeenCalledWith(mockProof);
    expect(component.isDownloaded()).toBe(true);
    expect(toastServiceMock.success).toHaveBeenCalled();
  });

  it('should close with view_vault or append_next actions', () => {
    component.viewInVault();
    expect(modalRefMock.close).toHaveBeenCalledWith('view_vault');

    component.appendNext();
    expect(modalRefMock.close).toHaveBeenCalledWith('append_next');
  });
});
