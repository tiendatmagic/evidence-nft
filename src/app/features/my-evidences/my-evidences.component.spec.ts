import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { MyEvidencesComponent } from './my-evidences.component';
import { EvidenceService, EvidenceRecordItem } from '@core/services/evidence.service';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import { ModalService } from '@core/services/modal.service';

describe('MyEvidencesComponent', () => {
  let fixture: ComponentFixture<MyEvidencesComponent>;
  let component: MyEvidencesComponent;
  let isConnectedSig: ReturnType<typeof signal<boolean>>;
  let addressSig: ReturnType<typeof signal<string | null>>;
  let chainIdSig: ReturnType<typeof signal<number | null>>;
  let evidenceServiceMock: any;
  let toastServiceMock: any;

  const walletAddr = '0x1111111111111111111111111111111111111111';

  const localRecord: EvidenceRecordItem = {
    id: 'evd-97-1',
    tokenId: '1',
    issuer: walletAddr,
    owner: walletAddr,
    chainId: 97,
    blockTimestamp: 1700000000,
    tokenURI: 'ipfs://meta1',
    commitmentHash: '0xaaaa',
    publicMetadata: {
      assetName: 'MacBook Pro M3',
      category: 'handover',
      description: 'Mint with local proof',
      imageUrl: ''
    },
    isRevealed: true,
    revealedData: {
      salt: '0x9999',
      deviceSerial: 'SN-001',
      privateNotes: 'Secret',
      clientTimestamp: 1700000000000
    }
  };

  const onchainOnlyRecord: EvidenceRecordItem = {
    id: 'evd-97-2',
    tokenId: '2',
    issuer: walletAddr,
    owner: walletAddr,
    chainId: 97,
    blockTimestamp: 1700000100,
    tokenURI: 'ipfs://meta2',
    commitmentHash: '0xbbbb',
    publicMetadata: {
      assetName: 'iPhone 16 Pro',
      category: 'damage',
      description: 'Synced onchain',
      imageUrl: ''
    },
    isRevealed: false
  };

  beforeEach(async () => {
    isConnectedSig = signal(false);
    addressSig = signal<string | null>(null);
    chainIdSig = signal<number | null>(97);

    const recordsSig = signal<EvidenceRecordItem[]>([localRecord, onchainOnlyRecord]);

    evidenceServiceMock = {
      evidenceList: recordsSig,
      getRecordsForWallet: vi.fn((addr: string | null) =>
        addr && addr.toLowerCase() === walletAddr.toLowerCase() ? recordsSig() : []
      ),
      hasLocalProof: vi.fn((item: EvidenceRecordItem) => Boolean(item.proofFile || item.revealedData)),
      downloadRecordProof: vi.fn(() => true),
      syncWalletEvidencesFromChain: vi.fn(async () => 0),
      deleteEvidenceRecord: vi.fn(),
      toGatewayUrl: vi.fn((u: string) => u)
    };

    toastServiceMock = {
      success: vi.fn(),
      warning: vi.fn(),
      error: vi.fn()
    };

    await TestBed.configureTestingModule({
      imports: [MyEvidencesComponent],
      providers: [
        provideRouter([]),
        TranslationService,
        {
          provide: StateService,
          useValue: {
            isConnected: isConnectedSig,
            address: addressSig,
            chainId: chainIdSig,
            connectWallet: vi.fn()
          }
        },
        { provide: EvidenceService, useValue: evidenceServiceMock },
        { provide: ToastService, useValue: toastServiceMock },
        {
          provide: ModalService,
          useValue: {
            showEvidenceDetail: vi.fn(() => ({ afterClosed$: { subscribe: vi.fn() } })),
            deleteConfirm: vi.fn(() => ({ afterClosed$: { subscribe: vi.fn() } }))
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(MyEvidencesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should show connect wallet state when disconnected', () => {
    expect(component.walletRecords().length).toBe(0);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Kết nối ví để xem bằng chứng của bạn');
  });

  it('should display owned NFTs and allow filtering by local JSON availability when connected', () => {
    isConnectedSig.set(true);
    addressSig.set(walletAddr);
    fixture.detectChanges();

    expect(component.walletRecords().length).toBe(2);
    expect(component.withJsonCount()).toBe(1);
    expect(component.onchainOnlyCount()).toBe(1);

    component.onFilterChange('with_json');
    expect(component.filteredRecords().length).toBe(1);
    expect(component.filteredRecords()[0].tokenId).toBe('1');

    component.onFilterChange('onchain_only');
    expect(component.filteredRecords().length).toBe(1);
    expect(component.filteredRecords()[0].tokenId).toBe('2');
  });

  it('should filter by search query and download proof JSON', () => {
    isConnectedSig.set(true);
    addressSig.set(walletAddr);
    fixture.detectChanges();

    component.searchQuery.set('MacBook');
    expect(component.filteredRecords().length).toBe(1);
    expect(component.filteredRecords()[0].tokenId).toBe('1');

    component.downloadProof(localRecord);
    expect(evidenceServiceMock.downloadRecordProof).toHaveBeenCalledWith(localRecord);
    expect(toastServiceMock.success).toHaveBeenCalled();
  });
});
