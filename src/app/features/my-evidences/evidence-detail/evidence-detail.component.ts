import {
  Component,
  OnInit,
  DestroyRef,
  signal,
  computed,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import {
  EvidenceService,
  EvidenceRecordItem,
  CustomEvidenceFieldType
} from '@core/services/evidence.service';
import { IconComponent } from '@shared/components/icon/icon.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { EmptyStateComponent } from '@shared/components/empty-state/empty-state.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';
import { getExplorerName } from '@core/utils/blockchain.utils';

@Component({
  selector: 'app-evidence-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    RouterModule,
    IconComponent,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    TranslatePipe
  ],
  templateUrl: './evidence-detail.component.html',
  host: {
    class: 'block w-full min-h-screen'
  }
})
export class EvidenceDetailComponent implements OnInit {
  public readonly stateService = inject(StateService);
  public readonly translationService = inject(TranslationService);
  private readonly toastService = inject(ToastService);
  public readonly evidenceService = inject(EvidenceService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  public readonly tokenId = signal<string>('');
  public readonly isLoading = signal<boolean>(true);
  public readonly record = signal<EvidenceRecordItem | null>(null);
  public readonly isCopiedHash = signal<boolean>(false);

  public readonly hasLocalProof = computed(() => {
    const rec = this.record();
    return rec ? this.evidenceService.hasLocalProof(rec) : false;
  });

  public readonly revealedPayload = computed(() => {
    const rec = this.record();
    if (!rec) return null;
    return rec.revealedData || rec.proofFile?.sensitivePayload || null;
  });

  public readonly chainDisplayName = computed(() => {
    const rec = this.record();
    return this.evidenceService.getChainDisplayName(rec?.chainId || this.stateService.chainId());
  });

  public readonly explorerName = computed(() => {
    const rec = this.record();
    return getExplorerName(rec?.chainId ?? this.stateService.chainId() ?? null);
  });

  public readonly explorerUrl = computed(() => {
    const rec = this.record();
    if (!rec) return '';
    return this.evidenceService.getEvidenceExplorerUrl(
      rec.chainId || this.stateService.chainId(),
      rec.proofFile?.contractAddress,
      rec.txHash
    );
  });

  public ngOnInit(): void {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = (params.get('tokenId') || '').trim();
        this.tokenId.set(id);
        void this.loadRecord(id);
      });
  }

  public async loadRecord(tokenId: string): Promise<void> {
    if (!tokenId) {
      this.record.set(null);
      this.isLoading.set(false);
      return;
    }

    this.isLoading.set(true);
    const activeChainId = Number(this.stateService.chainId() || 97);
    const localList = this.evidenceService.evidenceList();
    const localMatch =
      localList.find(
        (e) =>
          String(e.tokenId) === String(tokenId) &&
          (!e.chainId || Number(e.chainId) === activeChainId)
      ) || localList.find((e) => String(e.tokenId) === String(tokenId));

    if (localMatch) {
      this.record.set(localMatch);
      this.isLoading.set(false);
      return;
    }

    try {
      const lookup = await this.evidenceService.lookupTokenOnChain(tokenId, activeChainId);
      if (!lookup.found || !lookup.commitmentHash) {
        this.record.set(null);
        return;
      }

      const metadata = lookup.metadata || {};
      const attributes = Array.isArray(metadata.attributes) ? metadata.attributes : [];
      const getAttr = (traitType: string) =>
        attributes.find((a: any) => a?.trait_type === traitType)?.value;

      const assetName = String(
        getAttr('Asset Name') ||
          String(metadata.name || `Token #${tokenId}`).replace(/^Evidence SBT:\s*/i, '')
      );
      const category = String(getAttr('Category') || 'incident');
      const processLink = this.evidenceService.extractProcessLink(metadata);

      this.record.set({
        id: `onchain-${activeChainId}-${tokenId}`,
        tokenId: String(lookup.tokenId),
        issuer: lookup.issuer || '',
        owner: lookup.owner || lookup.issuer || '',
        blockTimestamp: Number(lookup.blockTimestamp || 0),
        tokenURI: lookup.tokenURI || '',
        commitmentHash: lookup.commitmentHash,
        chainId: activeChainId,
        publicMetadata: {
          assetName,
          category,
          description: String(metadata.description || ''),
          imageUrl: String(metadata.image || ''),
          ...(processLink ? { processLink } : {})
        },
        processLink,
        isRevealed: false
      });
    } finally {
      this.isLoading.set(false);
    }
  }

  public toGatewayUrl(uriOrCid: string): string {
    return this.evidenceService.toGatewayUrl(uriOrCid);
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

  public downloadProof(): void {
    const rec = this.record();
    if (!rec) return;
    if (this.evidenceService.downloadRecordProof(rec)) {
      this.toastService.success(this.translationService.t('evidence.form.download_again_success'));
    } else {
      this.toastService.warning(this.translationService.t('my_evidences.no_local_proof_toast'));
    }
  }

  public copyHash(): void {
    const hash = this.record()?.commitmentHash;
    if (!hash) return;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(hash).then(() => {
        this.isCopiedHash.set(true);
        setTimeout(() => this.isCopiedHash.set(false), 2000);
      });
    } else {
      this.isCopiedHash.set(true);
      setTimeout(() => this.isCopiedHash.set(false), 2000);
    }
  }

  public appendNext(): void {
    const tokenId = this.record()?.tokenId;
    if (!tokenId) return;
    void this.router.navigate(['/evidence'], {
      queryParams: { parentTokenId: String(tokenId) }
    });
  }

  public goToVerify(): void {
    const tokenId = this.record()?.tokenId;
    if (tokenId != null) {
      void this.router.navigate(['/verify'], { queryParams: { tokenId: String(tokenId) } });
    } else {
      void this.router.navigate(['/verify']);
    }
  }
}
