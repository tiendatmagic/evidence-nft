import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { provideRouter } from '@angular/router';
import { EvidenceComponent } from './evidence.component';
import { EvidenceService } from '@core/services/evidence.service';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';

describe('EvidenceComponent', () => {
  let fixture: ComponentFixture<EvidenceComponent>;
  let component: EvidenceComponent;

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
      imports: [EvidenceComponent],
      providers: [
        provideRouter([]),
        EvidenceService,
        StateService,
        TranslationService,
        ToastService
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(EvidenceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the component', () => {
    expect(component).toBeTruthy();
  });

  it('should initialize with default active tab "create"', () => {
    expect(component.activeTab()).toBe('create');
  });

  it('should switch tabs correctly', () => {
    component.onTabChange('verify');
    expect(component.activeTab()).toBe('verify');

    component.onTabChange('create');
    expect(component.activeTab()).toBe('create');
  });

  it('should compute live commitment hash without error', () => {
    const hash = component.liveCommitmentHash();
    expect(hash.startsWith('0x')).toBe(true);
    expect(hash.length).toBe(66);
  });

  it('should refresh salt when requested', () => {
    const oldSalt = component.salt();
    component.refreshSalt();
    const newSalt = component.salt();
    expect(newSalt.startsWith('0x')).toBe(true);
    expect(newSalt).not.toBe(oldSalt);
  });

  it('should add, update, and remove custom fields and update live commitment hash', () => {
    const initialHash = component.liveCommitmentHash();
    component.addCustomField('video');
    expect(component.customFields().length).toBe(1);

    const fieldId = component.customFields()[0].id;
    component.updateCustomFieldLabel(fieldId, 'Unboxing Video');
    component.updateCustomFieldType(fieldId, 'text');
    component.updateCustomFieldValue(fieldId, 'Sealed box intact');

    expect(component.customFields()[0].label).toBe('Unboxing Video');
    expect(component.customFields()[0].type).toBe('text');
    expect(component.customFields()[0].value).toBe('Sealed box intact');
    expect(component.liveCommitmentHash()).not.toBe(initialHash);

    component.removeCustomField(fieldId);
    expect(component.customFields().length).toBe(0);
    expect(component.liveCommitmentHash()).toBe(initialHash);
  });

  it('should switch to append process mode and bind parent commitment hash into liveCommitmentHash', () => {
    const rootHash = component.liveCommitmentHash();
    component.evidenceService.saveEvidenceRecord({
      id: 'evd-10',
      tokenId: '10',
      issuer: '0x123',
      blockTimestamp: 1700000000,
      tokenURI: 'ipfs://root',
      commitmentHash: '0x9999999999999999999999999999999999999999999999999999999999999999',
      publicMetadata: {
        assetName: 'MacBook M3',
        category: 'handover',
        description: 'Initial',
        imageUrl: ''
      }
    });

    component.selectParentFromVault('10');
    expect(component.processMode()).toBe('append');
    expect(component.selectedParentContext()?.tokenId).toBe('10');
    expect(component.selectedParentContext()?.nextStepIndex).toBe(1);
    expect(component.liveCommitmentHash()).not.toBe(rootHash);

    component.clearParentLink();
    expect(component.processMode()).toBe('root');
    expect(component.selectedParentContext()).toBeNull();
    expect(component.liveCommitmentHash()).toBe(rootHash);
  });

  it('should update liveCommitmentHash when creatorName changes', () => {
    const initialHash = component.liveCommitmentHash();
    component.creatorName.set('Nguyen Van A');
    expect(component.liveCommitmentHash()).not.toBe(initialHash);
  });

  it('should require creatorName before minting', async () => {
    component.stateService.isConnected.set(true);
    component.assetName.set('MacBook Pro M3');
    component.creatorName.set('   ');

    await component.onSubmitMint();

    expect(component.creatorNameTouched()).toBe(true);
    expect(component.isMinting()).toBe(false);
  });

  it('should toggle hardware category fields based on selected evidence category', () => {
    expect(component.isHardwareCategory()).toBe(false);

    component.category.set('hardware_damage');
    expect(component.isHardwareCategory()).toBe(true);

    component.category.set('handover');
    expect(component.isHardwareCategory()).toBe(true);

    component.category.set('damage');
    expect(component.isHardwareCategory()).toBe(false);

    component.category.set('incident');
    expect(component.isHardwareCategory()).toBe(false);
  });
});
