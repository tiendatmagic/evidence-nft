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

    component.onTabChange('history');
    expect(component.activeTab()).toBe('history');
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
});
