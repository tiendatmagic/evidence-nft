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
import { Router } from '@angular/router';
import { IconComponent } from '@shared/components/icon/icon.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';
import { MODAL_DATA, ModalRef } from '@core/services/modal-ref';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import {
  EvidenceService,
  EvidenceRecordItem,
  CustomEvidenceFieldType
} from '@core/services/evidence.service';
import { getExplorerTxUrl, getExplorerName } from '@core/utils/blockchain.utils';

export interface EvidenceDetailModalData {
  record: EvidenceRecordItem;
}

export type EvidenceDetailModalResult = 'append_next' | undefined;

@Component({
  selector: 'app-evidence-detail-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent, ButtonComponent, BadgeComponent, TranslatePipe],
  templateUrl: './evidence-detail-modal.component.html',
  host: {
    class: 'block'
  }
})
export class EvidenceDetailModalComponent implements OnInit {
  public readonly translationService = inject(TranslationService);
  private readonly toastService = inject(ToastService);
  private readonly evidenceService = inject(EvidenceService);
  private readonly router = inject(Router);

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
    @Optional() @Inject(MODAL_DATA) private modalData: EvidenceDetailModalData,
    @Optional() private modalRef: ModalRef<EvidenceDetailModalResult>
  ) {}

  ngOnInit(): void {
    if (this.modalData?.record) {
      this.record.set(this.modalData.record);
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
    this.modalRef?.close('append_next');
  }

  public goToVerify(): void {
    const tokenId = this.record()?.tokenId;
    this.modalRef?.close(undefined);
    if (tokenId != null) {
      void this.router.navigate(['/verify'], { queryParams: { tokenId: String(tokenId) } });
    } else {
      void this.router.navigate(['/verify']);
    }
  }

  public close(): void {
    this.modalRef?.close(undefined);
  }
}
