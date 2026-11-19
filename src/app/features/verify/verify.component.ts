import {
  Component,
  inject,
  signal,
  computed,
  OnInit,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { EvidenceService, EvidenceProofFile } from '@core/services/evidence.service';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import { TranslatePipe } from '@shared/pipes/translate.pipe';

import { IconComponent } from '@shared/components/icon/icon.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { TabGroupComponent } from '@shared/components/tab-group/tab-group.component';
import { CustomInputComponent } from '@shared/components/custom-input/custom-input.component';

@Component({
  selector: 'app-verify',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    TranslatePipe,
    IconComponent,
    BadgeComponent,
    ButtonComponent,
    TabGroupComponent,
    CustomInputComponent
  ],
  templateUrl: './verify.component.html',
  host: {
    class: 'block'
  }
})
export class VerifyComponent implements OnInit {
  public readonly evidenceService = inject(EvidenceService);
  public readonly stateService = inject(StateService);
  public readonly translationService = inject(TranslationService);
  private readonly toastService = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  public readonly activeTab = signal<'proof' | 'lookup' | 'guide'>('proof');

  public readonly tabOptions = computed(() => [
    {
      label: this.translationService.t('verify_page.tab_proof'),
      value: 'proof',
      icon: 'key'
    },
    {
      label: this.translationService.t('verify_page.tab_lookup'),
      value: 'lookup',
      icon: 'search'
    },
    {
      label: this.translationService.t('verify_page.tab_guide'),
      value: 'guide',
      icon: 'file-text'
    }
  ]);

  // Tab 1: Proof file verification state
  public readonly verifyProofFile = signal<EvidenceProofFile | null>(null);
  public readonly isVerifying = signal<boolean>(false);
  public readonly verifyResult = signal<{
    isValid: boolean;
    calculatedHash: string;
    expectedHash: string;
  } | null>(null);
  public readonly onChainVerifyResult = signal<{
    isOnChainAvailable: boolean;
    isVerifiedOnChain?: boolean;
    onChainIssuer?: string;
    onChainTimestamp?: number;
    onChainHash?: string;
    error?: string;
  } | null>(null);

  // Tab 2: On-chain token lookup state
  public readonly lookupTokenId = signal<string>('1');
  public readonly isLookingUp = signal<boolean>(false);
  public readonly lookupResult = signal<{
    found: boolean;
    tokenId: string;
    issuer?: string;
    blockTimestamp?: number;
    tokenURI?: string;
    commitmentHash?: string;
    metadata?: any;
    error?: string;
  } | null>(null);

  public ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      if (params['tokenId']) {
        this.lookupTokenId.set(String(params['tokenId']));
        this.activeTab.set('lookup');
        this.executeLookup(String(params['tokenId']));
      } else if (params['tab'] === 'lookup') {
        this.activeTab.set('lookup');
      }
    });
  }

  public onTabChange(tab: string): void {
    this.activeTab.set(tab as 'proof' | 'lookup' | 'guide');
  }

  public toGatewayUrl(uri: string): string {
    return this.evidenceService.toGatewayUrl(uri);
  }

  public getGoogleMapsUrl(lat?: number, lng?: number): string {
    if (lat === undefined || lng === undefined) return '#';
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }

  // --- Proof File Handler ---
  public onProofFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = JSON.parse(content) as EvidenceProofFile;

        if (parsed.standard !== 'ERC-5192-COMMIT-REVEAL' || !parsed.commitmentHash || !parsed.sensitivePayload) {
          this.toastService.error(this.translationService.t('evidence.verify.key_file_invalid'));
          this.verifyProofFile.set(null);
          return;
        }

        this.verifyProofFile.set(parsed);
        this.verifyResult.set(null);
        this.onChainVerifyResult.set(null);
        this.toastService.success(this.translationService.t('evidence.verify.key_file_loaded'));
      } catch {
        this.toastService.error(this.translationService.t('evidence.verify.key_file_read_error'));
        this.verifyProofFile.set(null);
      }
    };

    reader.readAsText(file);
  }

  public async executeVerification(): Promise<void> {
    const proof = this.verifyProofFile();
    if (!proof) {
      this.toastService.warning(this.translationService.t('evidence.verify.select_key_file'));
      return;
    }

    this.isVerifying.set(true);

    try {
      const localResult = this.evidenceService.verifyProofLocally(proof);
      this.verifyResult.set(localResult);

      const onChainResult = await this.evidenceService.verifyProofOnChain(proof);
      this.onChainVerifyResult.set(onChainResult);

      if (localResult.isValid) {
        this.toastService.success(this.translationService.t('evidence.verify.result_valid'));
      } else {
        this.toastService.error(this.translationService.t('evidence.verify.result_invalid'));
      }
    } finally {
      this.isVerifying.set(false);
    }
  }

  // --- On-Chain Lookup Handler ---
  public async executeLookup(customId?: string): Promise<void> {
    const id = (customId ?? this.lookupTokenId()).trim();
    if (!id) return;

    this.isLookingUp.set(true);
    this.lookupResult.set(null);

    try {
      const res = await this.evidenceService.lookupTokenOnChain(id, 97);
      this.lookupResult.set(res);
      if (res.found) {
        this.toastService.success(`Đã tìm thấy Token #${id} trên BSC Testnet!`);
      } else {
        this.toastService.warning(this.translationService.t('verify_page.token_not_found'));
      }
    } catch {
      this.toastService.error(this.translationService.t('verify_page.token_not_found'));
    } finally {
      this.isLookingUp.set(false);
    }
  }

  public setSampleToken(id: string): void {
    this.lookupTokenId.set(id);
    this.executeLookup(id);
  }
}
