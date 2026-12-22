import {
  Component,
  signal,
  computed,
  inject,
  effect,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import { ModalService } from '@core/services/modal.service';
import { EvidenceService, EvidenceRecordItem } from '@core/services/evidence.service';
import { IconComponent } from '@shared/components/icon/icon.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { CustomSearchInputComponent } from '@shared/components/custom-search-input/custom-search-input.component';
import { TabGroupComponent, TabOption } from '@shared/components/tab-group/tab-group.component';
import { EmptyStateComponent } from '@shared/components/empty-state/empty-state.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';
import { ShortAddressPipe } from '@shared/pipes/short-address.pipe';

export type MyEvidencesFilter = 'all' | 'with_json' | 'onchain_only';

@Component({
  selector: 'app-my-evidences',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    ButtonComponent,
    CustomSearchInputComponent,
    TabGroupComponent,
    EmptyStateComponent,
    TranslatePipe,
    ShortAddressPipe
  ],
  templateUrl: './my-evidences.component.html',
  host: {
    class: 'block w-full min-h-screen'
  }
})
export class MyEvidencesComponent {
  public readonly stateService = inject(StateService);
  public readonly translationService = inject(TranslationService);
  private readonly toastService = inject(ToastService);
  private readonly modalService = inject(ModalService);
  public readonly evidenceService = inject(EvidenceService);
  private readonly router = inject(Router);

  public readonly filterMode = signal<MyEvidencesFilter>('all');
  public readonly searchQuery = signal<string>('');
  public readonly isSyncingChain = signal<boolean>(false);

  private lastSyncedKey = '';

  public readonly walletRecords = computed<EvidenceRecordItem[]>(() =>
    this.evidenceService.getRecordsForWallet(
      this.stateService.address(),
      this.stateService.chainId()
    )
  );

  public readonly withJsonCount = computed(
    () => this.walletRecords().filter((item) => this.evidenceService.hasLocalProof(item)).length
  );

  public readonly onchainOnlyCount = computed(
    () => this.walletRecords().filter((item) => !this.evidenceService.hasLocalProof(item)).length
  );

  public readonly filterOptions = computed<TabOption[]>(() => [
    {
      value: 'all',
      label: this.translationService.t('my_evidences.filter_all'),
      icon: 'layers',
      badge: this.walletRecords().length
    },
    {
      value: 'with_json',
      label: this.translationService.t('my_evidences.filter_with_json'),
      icon: 'download',
      badge: this.withJsonCount()
    },
    {
      value: 'onchain_only',
      label: this.translationService.t('my_evidences.filter_onchain'),
      icon: 'blockchain',
      badge: this.onchainOnlyCount()
    }
  ]);

  public readonly filteredRecords = computed<EvidenceRecordItem[]>(() => {
    const mode = this.filterMode();
    const query = this.searchQuery().trim().toLowerCase();

    return this.walletRecords().filter((item) => {
      const hasJson = this.evidenceService.hasLocalProof(item);
      if (mode === 'with_json' && !hasJson) return false;
      if (mode === 'onchain_only' && hasJson) return false;

      if (!query) return true;
      const haystack = [
        String(item.tokenId || ''),
        item.publicMetadata.assetName || '',
        item.publicMetadata.description || '',
        item.commitmentHash || ''
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  });

  constructor() {
    effect(() => {
      const connected = this.stateService.isConnected();
      const address = this.stateService.address();
      const chainId = this.stateService.chainId();

      if (!connected || !address || !chainId) {
        this.lastSyncedKey = '';
        return;
      }

      const syncKey = `${address.toLowerCase()}:${chainId}`;
      if (this.lastSyncedKey === syncKey) return;
      this.lastSyncedKey = syncKey;

      untracked(() => {
        void this.syncFromBlockchain(true);
      });
    });
  }

  public onFilterChange(value: string): void {
    if (value === 'all' || value === 'with_json' || value === 'onchain_only') {
      this.filterMode.set(value);
    }
  }

  public async syncFromBlockchain(silent = false): Promise<void> {
    if (!this.stateService.isConnected()) {
      if (!silent) {
        this.toastService.warning(this.translationService.t('evidence.form.wallet_required'));
        this.stateService.connectWallet();
      }
      return;
    }

    if (this.isSyncingChain()) return;

    this.isSyncingChain.set(true);
    try {
      const targetChainId = Number(this.stateService.chainId() || 97);
      const count = await this.evidenceService.syncWalletEvidencesFromChain(targetChainId);
      if (!silent) {
        if (count > 0) {
          this.toastService.success(
            this.translationService.t('evidence.history.sync_onchain_done', { count })
          );
        } else {
          this.toastService.warning(this.translationService.t('evidence.history.sync_onchain_none'));
        }
      }
    } catch {
      if (!silent) {
        this.toastService.error(this.translationService.t('my_evidences.sync_error'));
      }
    } finally {
      this.isSyncingChain.set(false);
    }
  }

  public hasLocalProof(record: EvidenceRecordItem): boolean {
    return this.evidenceService.hasLocalProof(record);
  }

  public downloadProof(record: EvidenceRecordItem): void {
    const ok = this.evidenceService.downloadRecordProof(record);
    if (ok) {
      this.toastService.success(this.translationService.t('evidence.form.download_again_success'));
    } else {
      this.toastService.warning(this.translationService.t('my_evidences.no_local_proof_toast'));
    }
  }

  public openRecordDetails(record: EvidenceRecordItem): void {
    if (record.tokenId != null) {
      void this.router.navigate(['/my-evidences', String(record.tokenId)]);
      return;
    }
    const ref = this.modalService.showEvidenceDetail({ record });
    ref.afterClosed$.subscribe((result) => {
      if (result === 'append_next') {
        this.appendNextFromRecord(record);
      }
    });
  }

  public appendNextFromRecord(record: EvidenceRecordItem): void {
    if (!record.tokenId) return;
    void this.router.navigate(['/evidence'], {
      queryParams: { parentTokenId: String(record.tokenId) }
    });
  }

  public goToCreateEvidence(): void {
    void this.router.navigate(['/evidence']);
  }

  public confirmDeleteLocal(record: EvidenceRecordItem): void {
    const hasJson = this.hasLocalProof(record);
    const ref = this.modalService.deleteConfirm({
      title: this.translationService.t('evidence.history.delete_title'),
      subtitle: this.translationService.t('my_evidences.delete_confirm_subtitle'),
      itemName: `#${record.tokenId} · ${record.publicMetadata.assetName}`,
      itemType: 'ERC-5192 SBT',
      warningMessage: hasJson
        ? this.translationService.t('my_evidences.delete_warning_has_json')
        : this.translationService.t('my_evidences.delete_warning_onchain'),
      confirmButtonText: this.translationService.t('evidence.history.delete_btn'),
      cancelButtonText: this.translationService.t('common.cancel')
    });

    ref.afterClosed$.subscribe((res) => {
      if (res?.confirmed) {
        this.evidenceService.deleteEvidenceRecord(record.id);
        this.toastService.warning(this.translationService.t('evidence.history.delete_success'));
      }
    });
  }

  public toGatewayUrl(uriOrCid: string): string {
    return this.evidenceService.toGatewayUrl(uriOrCid);
  }
}
