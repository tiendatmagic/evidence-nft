import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
  Optional,
  Inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '@shared/components/icon/icon.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';
import { MODAL_DATA, ModalRef } from '@core/services/modal-ref';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import {
  EvidenceService,
  EvidenceProofFile,
  EvidenceRecordItem
} from '@core/services/evidence.service';
import { getExplorerTxUrl, getExplorerName, POPULAR_CHAINS } from '@core/utils/blockchain.utils';

export interface MintSuccessModalData {
  record: EvidenceRecordItem;
  proofFile: EvidenceProofFile;
}

export type MintSuccessModalResult = 'view_vault' | 'append_next' | undefined;

@Component({
  selector: 'app-mint-success-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent, ButtonComponent, BadgeComponent, TranslatePipe],
  templateUrl: './mint-success-modal.component.html',
  host: {
    class: 'block'
  }
})
export class MintSuccessModalComponent implements OnInit {
  public readonly translationService = inject(TranslationService);
  private readonly toastService = inject(ToastService);
  private readonly evidenceService = inject(EvidenceService);

  public readonly record = signal<EvidenceRecordItem | null>(null);
  public readonly proofFile = signal<EvidenceProofFile | null>(null);
  public readonly isDownloaded = signal<boolean>(false);
  public readonly isCopiedHash = signal<boolean>(false);

  public readonly networkName = computed(() => {
    const rec = this.record();
    if (!rec) return this.translationService.t('showcase.unknown_network');
    if (rec.networkName) return rec.networkName;
    const match = POPULAR_CHAINS.find((c) => c.chainId === String(rec.chainId));
    return match ? match.name : this.translationService.t('showcase.unknown_network');
  });

  public readonly explorerUrl = computed(() => {
    const rec = this.record();
    if (!rec?.txHash) return '';
    return getExplorerTxUrl(rec.chainId ?? null, rec.txHash);
  });

  public readonly explorerName = computed(() => {
    const rec = this.record();
    return getExplorerName(rec?.chainId ?? null);
  });

  constructor(
    @Optional() @Inject(MODAL_DATA) private modalData: MintSuccessModalData,
    @Optional() private modalRef: ModalRef<MintSuccessModalResult>
  ) {}

  ngOnInit(): void {
    if (this.modalData) {
      this.record.set(this.modalData.record);
      this.proofFile.set(this.modalData.proofFile);
    }
  }

  public downloadProof(): void {
    const proof = this.proofFile();
    if (!proof) return;

    this.evidenceService.downloadProofFile(proof);
    this.isDownloaded.set(true);
    this.toastService.success(this.translationService.t('evidence.mint_modal.download_success'));
  }

  public copyCommitmentHash(): void {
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

  public toGatewayUrl(uriOrCid: string): string {
    return this.evidenceService.toGatewayUrl(uriOrCid);
  }

  public viewInVault(): void {
    this.modalRef?.close('view_vault');
  }

  public appendNext(): void {
    this.modalRef?.close('append_next');
  }

  public close(): void {
    this.modalRef?.close(undefined);
  }
}
