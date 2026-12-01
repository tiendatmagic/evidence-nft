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
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  EvidenceService,
  EvidenceProofFile,
  CustomEvidenceFieldType,
  ProcessTimelineResult,
  ProcessStageType,
  OnChainVerificationResult,
  ProofVerificationSummary,
  ProofFailureReason
} from '@core/services/evidence.service';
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
  private readonly router = inject(Router);

  public readonly activeTab = signal<'proof' | 'lookup' | 'guide'>('proof');
  public readonly routeTokenId = signal<string | null>(null);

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
  public readonly onChainVerifyResult = signal<OnChainVerificationResult | null>(null);
  public readonly verificationSummary = signal<ProofVerificationSummary | null>(null);
  public readonly fileVerificationStates = signal<
    Record<string, { matched: boolean; actualSha256: string; fileName: string }>
  >({});

  public readonly activeChainDisplay = computed(() =>
    this.evidenceService.getChainDisplayName(
      this.verifyProofFile()?.chainId || this.stateService.chainId()
    )
  );

  public readonly explorerContractUrl = computed(() =>
    this.evidenceService.getContractExplorerUrl(
      this.verifyProofFile()?.chainId || this.stateService.chainId(),
      this.verifyProofFile()?.contractAddress
    )
  );

  // Tab 2: On-chain token lookup state
  public readonly lookupTokenId = signal<string>('1');
  public readonly isLookingUp = signal<boolean>(false);
  public readonly isLoadingTimeline = signal<boolean>(false);
  public readonly processTimeline = signal<ProcessTimelineResult | null>(null);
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
        const tokenId = String(params['tokenId']);
        this.routeTokenId.set(tokenId);
        this.lookupTokenId.set(tokenId);
        this.activeTab.set('lookup');
        this.executeLookup(tokenId);
      } else {
        this.routeTokenId.set(null);
        if (params['tab'] === 'lookup') {
          this.activeTab.set('lookup');
        }
      }
    });
  }

  public onTabChange(tab: string): void {
    this.activeTab.set(tab as 'proof' | 'lookup' | 'guide');
  }

  public clearRouteTokenId(): void {
    this.routeTokenId.set(null);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tokenId: null },
      queryParamsHandling: 'merge'
    });
    if (this.verifyProofFile() && this.verifyResult()) {
      void this.executeVerification();
    }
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
        this.verificationSummary.set(null);
        this.fileVerificationStates.set({});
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

      const [onChainResult, attachmentCheck] = await Promise.all([
        this.evidenceService.verifyProofOnChain(proof),
        this.evidenceService.verifyAttachmentPreviews(proof)
      ]);
      this.onChainVerifyResult.set(onChainResult);

      const summary = this.evidenceService.evaluateProofVerification(
        proof,
        localResult,
        onChainResult,
        this.routeTokenId(),
        attachmentCheck
      );
      this.verificationSummary.set(summary);

      if (summary.status === 'valid') {
        this.toastService.success(this.translationService.t('evidence.verify.result_valid'));
      } else if (summary.status === 'unverified_onchain') {
        this.toastService.warning(this.translationService.t('evidence.verify.result_unverified_onchain'));
      } else {
        this.toastService.error(this.translationService.t('evidence.verify.result_invalid'));
      }
    } finally {
      this.isVerifying.set(false);
    }
  }

  public getFailureReasonText(reason: ProofFailureReason): string {
    return this.translationService.t(`evidence.verify.reason_${reason}`);
  }

  public formatMismatchedFields(fields?: string[]): string {
    if (!fields || fields.length === 0) return '';
    return fields
      .map((f) => this.translationService.t(`evidence.verify.meta_field_${f}`))
      .join(', ');
  }

  // --- On-Chain Lookup Handler ---
  public async executeLookup(customId?: string): Promise<void> {
    const id = (customId ?? this.lookupTokenId()).trim();
    if (!id) return;

    this.isLookingUp.set(true);
    this.lookupResult.set(null);
    this.processTimeline.set(null);

    try {
      const targetChainId = Number(this.stateService.chainId() || 97);
      const res = await this.evidenceService.lookupTokenOnChain(id, targetChainId);
      this.lookupResult.set(res);
      if (res.found) {
        this.toastService.success(this.translationService.t('verify_page.lookup_found_toast'));
        this.loadTimelineForToken(id, targetChainId);
      } else {
        this.toastService.warning(this.translationService.t('verify_page.token_not_found'));
      }
    } catch {
      this.toastService.error(this.translationService.t('verify_page.token_not_found'));
    } finally {
      this.isLookingUp.set(false);
    }
  }

  private async loadTimelineForToken(tokenId: string, chainId: number): Promise<void> {
    this.isLoadingTimeline.set(true);
    try {
      const timeline = await this.evidenceService.buildProcessTimeline(tokenId, chainId);
      this.processTimeline.set(timeline);
    } catch {
      this.processTimeline.set(null);
    } finally {
      this.isLoadingTimeline.set(false);
    }
  }

  public inspectTimelineToken(tokenId: string): void {
    this.lookupTokenId.set(tokenId);
    this.executeLookup(tokenId);
  }

  public getStageLabel(stage?: ProcessStageType): string {
    if (!stage) return '';
    return this.translationService.t(`evidence.form.process_stage_${stage}`);
  }

  public formatDuration(totalSeconds?: number): string {
    if (totalSeconds === undefined || totalSeconds === null) return '0s';
    const isVi = this.translationService.currentLang() === 'vi';
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const parts: string[] = [];
    if (days > 0) parts.push(isVi ? `${days} ngày` : `${days}d`);
    if (hours > 0) parts.push(isVi ? `${hours} giờ` : `${hours}h`);
    if (minutes > 0 && days === 0) parts.push(isVi ? `${minutes} phút` : `${minutes}m`);
    if (parts.length === 0) parts.push(isVi ? `${seconds} giây` : `${seconds}s`);
    return parts.join(' ');
  }

  public setSampleToken(id: string): void {
    this.lookupTokenId.set(id);
    this.executeLookup(id);
  }

  public getFieldTypeLabel(type: CustomEvidenceFieldType): string {
    return this.translationService.t(`evidence.form.field_type_${type}`);
  }

  public formatFileSize(bytes: number): string {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  public async verifyCustomFieldFile(fieldId: string, expectedSha256: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    const actualSha256 = await this.evidenceService.calculateFileSha256(file);
    const matched = actualSha256.toLowerCase() === expectedSha256.toLowerCase();
    this.fileVerificationStates.update((prev) => ({
      ...prev,
      [fieldId]: { matched, actualSha256, fileName: file.name }
    }));
  }
}
