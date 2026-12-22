import {
  Component,
  signal,
  computed,
  inject,
  DestroyRef,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import { ModalService } from '@core/services/modal.service';
import {
  EvidenceService,
  EvidenceProofFile,
  EvidenceRecordItem,
  PublicEvidenceMetadata,
  SensitiveEvidencePayload,
  CustomEvidenceField,
  CustomEvidenceFieldType,
  ProcessLinkMetadata,
  ProcessStageType,
  OnChainVerificationResult,
  ProofVerificationSummary
} from '@core/services/evidence.service';
import { IconComponent } from '@shared/components/icon/icon.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { CustomInputComponent } from '@shared/components/custom-input/custom-input.component';
import { CustomSelectComponent } from '@shared/components/custom-select/custom-select.component';
import { CustomDatePickerComponent } from '@shared/components/custom-date-picker/custom-date-picker.component';
import { FileUploadComponent, UploadFileItem } from '@shared/components/file-upload/file-upload.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';

export interface CustomFieldDraft extends CustomEvidenceField {
  previewUrl?: string;
  previewDataUrl?: string;
  isHashing?: boolean;
}

const MAX_INLINE_PREVIEW_BYTES = 512 * 1024;

@Component({
  selector: 'app-evidence',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    BadgeComponent,
    ButtonComponent,
    CustomInputComponent,
    CustomSelectComponent,
    CustomDatePickerComponent,
    FileUploadComponent,
    TranslatePipe
  ],
  templateUrl: './evidence.component.html',
  host: {
    class: 'block w-full min-h-screen'
  }
})
export class EvidenceComponent implements OnInit, OnDestroy {
  public readonly stateService = inject(StateService);
  public readonly translationService = inject(TranslationService);
  public readonly toastService = inject(ToastService);
  public readonly evidenceService = inject(EvidenceService);
  private readonly modalService = inject(ModalService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  public readonly activeTab = signal<'create' | 'verify'>('create');

  // Form Fields - Process Timeline Linking (Multi-NFT Chain)
  public readonly processMode = signal<'root' | 'append'>('root');
  public readonly parentTokenIdInput = signal<string>('');
  public readonly stageType = signal<ProcessStageType>('progress');
  public readonly stageLabel = signal<string>('');
  public readonly isLoadingParent = signal<boolean>(false);
  public readonly selectedParentContext = signal<{
    tokenId: string;
    rootTokenId: string;
    nextStepIndex: number;
    commitmentHash: string;
    blockTimestamp: number;
    assetName: string;
    owner?: string;
    issuer?: string;
  } | null>(null);

  public readonly parentOwnershipStatus = computed<{
    status: 'owned' | 'other' | 'unconnected';
    ownerAddress: string;
    connectedWallet?: string;
  } | null>(() => {
    const parent = this.selectedParentContext();
    if (!parent) return null;

    const ownerAddress = (parent.owner || parent.issuer || '').trim();
    const connectedWallet = (this.stateService.address() || '').trim();

    if (!connectedWallet) {
      return {
        status: 'unconnected',
        ownerAddress
      };
    }

    if (ownerAddress && connectedWallet.toLowerCase() === ownerAddress.toLowerCase()) {
      return {
        status: 'owned',
        ownerAddress,
        connectedWallet
      };
    }

    return {
      status: 'other',
      ownerAddress,
      connectedWallet
    };
  });

  // Form Fields - Public Layer
  public readonly assetName = signal<string>('');
  public readonly assetNameTouched = signal<boolean>(false);
  public readonly category = signal<string>('incident');
  public readonly description = signal<string>('');
  public readonly imageUrl = signal<string>('');
  public readonly imageFileName = signal<string>('');
  public readonly rawImageFile = signal<File | null>(null);

  // Form Fields - Private Layer (Sealed via Commit-Reveal)
  public readonly creatorName = signal<string>('');
  public readonly creatorNameTouched = signal<boolean>(false);
  public readonly deviceSerial = signal<string>('');
  public readonly deviceModel = signal<string>('');
  public readonly privateNotes = signal<string>('');
  public readonly customFields = signal<CustomFieldDraft[]>([]);
  public readonly salt = signal<string>(this.evidenceService.generateRandomSalt());
  public readonly gps = signal<{ lat: number; lng: number; accuracy?: number } | null>(null);
  public readonly fileVerificationStates = signal<
    Record<string, { matched: boolean; actualSha256: string; fileName: string }>
  >({});

  private readonly objectUrls = new Set<string>();

  // States
  public readonly isFetchingGps = signal<boolean>(false);
  public readonly isMinting = signal<boolean>(false);
  public readonly lastMintResult = signal<{
    record: EvidenceRecordItem;
    proofFile: EvidenceProofFile;
  } | null>(null);

  // Verification Tab States
  public readonly verifyTokenId = signal<string>('');
  public readonly verifyProofFile = signal<EvidenceProofFile | null>(null);
  public readonly verifyResult = signal<{
    isValid: boolean;
    calculatedHash: string;
    expectedHash: string;
  } | null>(null);
  public readonly onChainVerifyResult = signal<OnChainVerificationResult | null>(null);
  public readonly verificationSummary = signal<ProofVerificationSummary | null>(null);
  public readonly isVerifying = signal<boolean>(false);

  public readonly explorerContractUrl = computed(() =>
    this.evidenceService.getEvidenceExplorerUrl(
      this.verifyProofFile()?.chainId || this.stateService.chainId(),
      this.verifyProofFile()?.contractAddress,
      this.onChainVerifyResult()?.onChainTxHash || this.verifyProofFile()?.txHash
    )
  );

  public readonly categoryOptions = computed(() => [
    {
      value: 'hardware_damage',
      label: this.translationService.t('evidence.form.category_hardware')
    },
    {
      value: 'handover',
      label: this.translationService.t('evidence.form.category_handover')
    },
    {
      value: 'damage',
      label: this.translationService.t('evidence.form.category_damage')
    },
    {
      value: 'incident',
      label: this.translationService.t('evidence.form.category_incident')
    }
  ]);

  public readonly customFieldTypeOptions = computed(() => [
    { value: 'text', label: this.translationService.t('evidence.form.field_type_text') },
    { value: 'textarea', label: this.translationService.t('evidence.form.field_type_textarea') },
    { value: 'number', label: this.translationService.t('evidence.form.field_type_number') },
    { value: 'datetime', label: this.translationService.t('evidence.form.field_type_datetime') },
    { value: 'image', label: this.translationService.t('evidence.form.field_type_image') },
    { value: 'video', label: this.translationService.t('evidence.form.field_type_video') },
    { value: 'file', label: this.translationService.t('evidence.form.field_type_file') }
  ]);

  public readonly stageOptions = computed(() => [
    { value: 'progress', label: this.translationService.t('evidence.form.process_stage_progress') },
    { value: 'handover', label: this.translationService.t('evidence.form.process_stage_handover') },
    { value: 'incident', label: this.translationService.t('evidence.form.process_stage_incident') },
    { value: 'resolution', label: this.translationService.t('evidence.form.process_stage_resolution') }
  ]);

  public readonly parentVaultOptions = computed(() => {
    const addr = this.stateService.address();
    const list = addr
      ? this.evidenceService.getRecordsForWallet(addr, this.stateService.chainId())
      : this.evidenceService.evidenceList();
    return list.map((item) => ({
      value: String(item.tokenId || item.id),
      label: `#${item.tokenId} · ${item.publicMetadata.assetName}`
    }));
  });

  private readonly activeProcessLink = computed<ProcessLinkMetadata | undefined>(() => {
    if (this.processMode() !== 'append') return undefined;
    const parent = this.selectedParentContext();
    if (!parent) return undefined;
    return {
      rootTokenId: parent.rootTokenId,
      parentTokenId: parent.tokenId,
      stepIndex: parent.nextStepIndex,
      stageType: this.stageType(),
      ...(this.stageLabel().trim() ? { stageLabel: this.stageLabel().trim() } : {}),
      prevCommitmentHash: parent.commitmentHash,
      prevBlockTimestamp: parent.blockTimestamp
    };
  });

  public readonly isHardwareCategory = computed<boolean>(() => {
    const cat = this.category();
    return cat === 'hardware_damage' || cat === 'handover';
  });

  public readonly liveCommitmentHash = computed<string>(() => {
    const normalizedCustomFields = this.evidenceService.normalizeCustomFields(this.customFields());
    const processLink = this.activeProcessLink();
    const payload: SensitiveEvidencePayload = {
      salt: this.salt(),
      creatorName: this.creatorName().trim(),
      gps: this.gps(),
      ...(this.isHardwareCategory()
        ? {
            deviceSerial: this.deviceSerial().trim(),
            deviceModel: this.deviceModel().trim()
          }
        : {}),
      privateNotes: this.privateNotes().trim(),
      ...(normalizedCustomFields.length > 0 ? { customFields: normalizedCustomFields } : {}),
      ...(processLink ? { processLink } : {}),
      clientTimestamp: 0
    };
    return this.evidenceService.calculateCommitmentHash(payload);
  });

  public ngOnInit(): void {
    this.route.queryParams
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const parentTokenId = params['parentTokenId'];
        if (!parentTokenId) return;

        const activeChainId = this.stateService.chainId();
        const existsLocally = this.evidenceService
          .evidenceList()
          .some(
            (e) =>
              String(e.tokenId) === String(parentTokenId) &&
              (!activeChainId || !e.chainId || String(e.chainId) === String(activeChainId))
          );

        this.activeTab.set('create');
        if (existsLocally) {
          this.selectParentFromVault(String(parentTokenId));
        } else {
          void this.loadParentFromChain(String(parentTokenId));
        }
      });
  }

  public ngOnDestroy(): void {
    this.objectUrls.forEach((url) => URL.revokeObjectURL(url));
    this.objectUrls.clear();
  }

  public addCustomField(type: CustomEvidenceFieldType = 'text'): void {
    const count = this.customFields().length + 1;
    const defaultLabel = `${this.translationService.t('evidence.form.custom_field_default_label')} #${count}`;
    const newField: CustomFieldDraft = {
      id: `cf_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      label: defaultLabel,
      type,
      value: ''
    };
    this.customFields.update((list) => [...list, newField]);
  }

  public removeCustomField(id: string): void {
    const target = this.customFields().find((f) => f.id === id);
    if (target?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(target.previewUrl);
      this.objectUrls.delete(target.previewUrl);
    }
    this.customFields.update((list) => list.filter((f) => f.id !== id));
  }

  public updateCustomFieldLabel(id: string, label: string): void {
    this.customFields.update((list) =>
      list.map((f) => (f.id === id ? { ...f, label } : f))
    );
  }

  public updateCustomFieldType(id: string, type: CustomEvidenceFieldType): void {
    this.customFields.update((list) =>
      list.map((f) => {
        if (f.id !== id) return f;
        if (f.previewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(f.previewUrl);
          this.objectUrls.delete(f.previewUrl);
        }
        return {
          id: f.id,
          label: f.label,
          type,
          value: ''
        };
      })
    );
  }

  public updateCustomFieldValue(id: string, value: string): void {
    this.customFields.update((list) =>
      list.map((f) => (f.id === id ? { ...f, value } : f))
    );
  }

  public async onCustomFieldFilesChange(id: string, files: UploadFileItem[]): Promise<void> {
    if (!files || files.length === 0 || !files[0].file) {
      this.customFields.update((list) =>
        list.map((f) => {
          if (f.id !== id) return f;
          if (f.previewUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(f.previewUrl);
            this.objectUrls.delete(f.previewUrl);
          }
          return {
            id: f.id,
            label: f.label,
            type: f.type,
            value: ''
          };
        })
      );
      return;
    }

    const file = files[0].file;
    this.customFields.update((list) =>
      list.map((f) => (f.id === id ? { ...f, isHashing: true } : f))
    );

    try {
      const sha256Hash = await this.evidenceService.calculateFileSha256(file);
      let previewUrl: string | undefined;
      let previewDataUrl: string | undefined;

      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(file);
        this.objectUrls.add(previewUrl);
      }

      if (file.type.startsWith('image/') && file.size <= MAX_INLINE_PREVIEW_BYTES) {
        previewDataUrl = await this.readFileAsDataUrl(file);
      }

      this.customFields.update((list) =>
        list.map((f) => {
          if (f.id !== id) return f;
          if (f.previewUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(f.previewUrl);
            this.objectUrls.delete(f.previewUrl);
          }
          return {
            ...f,
            value: file.name,
            isHashing: false,
            previewUrl,
            previewDataUrl,
            fileMeta: {
              name: file.name,
              size: file.size,
              mimeType: file.type || 'application/octet-stream',
              sha256: sha256Hash
            }
          };
        })
      );
    } catch {
      this.customFields.update((list) =>
        list.map((f) => (f.id === id ? { ...f, isHashing: false } : f))
      );
    }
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

  private readFileAsDataUrl(file: File): Promise<string | undefined> {
    return new Promise((resolve) => {
      if (typeof FileReader === 'undefined') {
        resolve(undefined);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(file);
    });
  }

  public onTabChange(tab: 'create' | 'verify'): void {
    this.activeTab.set(tab);
  }

  public setProcessMode(mode: 'root' | 'append'): void {
    this.processMode.set(mode);
    if (mode === 'root') {
      this.selectedParentContext.set(null);
      this.parentTokenIdInput.set('');
      this.stageLabel.set('');
    }
  }

  public selectParentFromVault(tokenId: string): void {
    if (!tokenId) return;
    const activeChainId = this.stateService.chainId();
    const list = this.evidenceService.evidenceList();
    const item =
      list.find(
        (e) =>
          String(e.tokenId) === String(tokenId) &&
          (!activeChainId || !e.chainId || String(e.chainId) === String(activeChainId))
      ) || list.find((e) => String(e.tokenId) === String(tokenId));
    if (!item) return;

    const existingLink = item.processLink || item.publicMetadata.processLink;
    const rootTokenId = existingLink?.rootTokenId ? String(existingLink.rootTokenId) : String(item.tokenId);
    const nextStepIndex = existingLink ? Number(existingLink.stepIndex) + 1 : 1;

    this.processMode.set('append');
    this.parentTokenIdInput.set(String(item.tokenId));
    this.selectedParentContext.set({
      tokenId: String(item.tokenId),
      rootTokenId,
      nextStepIndex,
      commitmentHash: item.commitmentHash,
      blockTimestamp: item.blockTimestamp,
      assetName: item.publicMetadata.assetName,
      owner: item.owner || item.issuer,
      issuer: item.issuer
    });

    if (!this.assetName().trim()) {
      this.assetName.set(item.publicMetadata.assetName);
    }
    this.toastService.success(
      this.translationService.t('evidence.form.process_parent_loaded', { id: String(item.tokenId) })
    );
  }

  public async loadParentFromChain(customId?: string): Promise<void> {
    const id = (customId ?? this.parentTokenIdInput()).trim();
    if (!id) return;

    this.isLoadingParent.set(true);
    try {
      const targetChainId = Number(this.stateService.chainId() || 97);
      const res = await this.evidenceService.lookupTokenOnChain(id, targetChainId);
      if (!res.found || !res.commitmentHash) {
        this.toastService.warning(
          this.translationService.t('evidence.form.process_parent_not_found', { id })
        );
        return;
      }

      const existingLink = this.evidenceService.extractProcessLink(res.metadata);
      const rootTokenId = existingLink?.rootTokenId ? String(existingLink.rootTokenId) : String(res.tokenId);
      const nextStepIndex = existingLink ? Number(existingLink.stepIndex) + 1 : 1;
      const assetAttr = Array.isArray(res.metadata?.attributes)
        ? res.metadata.attributes.find((a: any) => a?.trait_type === 'Asset Name')?.value
        : undefined;
      const resolvedName =
        assetAttr || String(res.metadata?.name || `Token #${res.tokenId}`).replace(/^Evidence SBT:\s*/i, '');

      this.processMode.set('append');
      this.parentTokenIdInput.set(String(res.tokenId));
      this.selectedParentContext.set({
        tokenId: String(res.tokenId),
        rootTokenId,
        nextStepIndex,
        commitmentHash: res.commitmentHash,
        blockTimestamp: Number(res.blockTimestamp || 0),
        assetName: resolvedName,
        owner: res.owner || res.issuer,
        issuer: res.issuer
      });

      if (!this.assetName().trim()) {
        this.assetName.set(resolvedName);
      }
      this.toastService.success(
        this.translationService.t('evidence.form.process_parent_loaded', { id: String(res.tokenId) })
      );
    } finally {
      this.isLoadingParent.set(false);
    }
  }

  public clearParentLink(): void {
    this.setProcessMode('root');
    if (this.route.snapshot.queryParamMap.has('parentTokenId')) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { parentTokenId: null },
        queryParamsHandling: 'merge'
      });
    }
  }

  public appendNextFromMintResult(): void {
    const mintRes = this.lastMintResult();
    if (!mintRes) return;

    this.rawImageFile.set(null);
    this.imageUrl.set('');
    this.imageFileName.set('');
    this.privateNotes.set('');
    this.customFields.set([]);
    this.stageLabel.set('');
    this.salt.set(this.evidenceService.generateRandomSalt());
    this.selectParentFromVault(String(mintRes.record.tokenId));
  }

  public getStageLabel(stage?: ProcessStageType): string {
    if (!stage) return '';
    return this.translationService.t(`evidence.form.process_stage_${stage}`);
  }

  public refreshSalt(): void {
    this.salt.set(this.evidenceService.generateRandomSalt());
    this.toastService.success(this.translationService.t('evidence.form.salt_refreshed'));
  }

  public async fetchGpsLocation(): Promise<void> {
    this.isFetchingGps.set(true);
    try {
      const loc = await this.evidenceService.getCurrentLocation();
      this.gps.set(loc);
      this.toastService.success(this.translationService.t('evidence.form.gps_success'));
    } catch (err: any) {
      this.toastService.error(
        err?.message || this.translationService.t('evidence.form.gps_error')
      );
    } finally {
      this.isFetchingGps.set(false);
    }
  }

  public onPhotoFilesChange(files: UploadFileItem[]): void {
    if (files.length > 0 && files[0].file) {
      const file = files[0].file;
      this.rawImageFile.set(file);
      this.imageFileName.set(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        this.imageUrl.set(reader.result as string);
      };
      reader.readAsDataURL(file);
    } else {
      this.rawImageFile.set(null);
      this.imageUrl.set('');
      this.imageFileName.set('');
    }
  }

  public async onSubmitMint(): Promise<void> {
    if (!this.stateService.isConnected()) {
      this.toastService.warning(this.translationService.t('evidence.form.wallet_required'));
      this.stateService.connectWallet();
      return;
    }

    if (!this.assetName().trim()) {
      this.assetNameTouched.set(true);
      this.toastService.warning(this.translationService.t('evidence.form.asset_name_required'));
      return;
    }

    if (!this.creatorName().trim()) {
      this.creatorNameTouched.set(true);
      this.toastService.warning(this.translationService.t('evidence.form.creator_name_required'));
      return;
    }

    this.isMinting.set(true);

    const processLink = this.activeProcessLink();
    const publicMetadata: PublicEvidenceMetadata = {
      assetName: this.assetName().trim(),
      category: this.category(),
      description: this.description().trim(),
      imageUrl:
        this.imageUrl() ||
        'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80',
      imageFileName: this.imageFileName() || 'macbook-evidence.jpg',
      ...(processLink ? { processLink } : {})
    };

    const normalizedCustomFields = this.evidenceService.normalizeCustomFields(this.customFields());
    const attachmentPreviews: Record<string, string> = {};
    for (const field of this.customFields()) {
      if (field.previewDataUrl) {
        attachmentPreviews[field.id] = field.previewDataUrl;
      }
    }

    const sensitivePayload: SensitiveEvidencePayload = {
      salt: this.salt(),
      creatorName: this.creatorName().trim(),
      gps: this.gps(),
      ...(this.isHardwareCategory()
        ? {
            deviceSerial: this.deviceSerial().trim(),
            deviceModel: this.deviceModel().trim()
          }
        : {}),
      privateNotes: this.privateNotes().trim(),
      ...(normalizedCustomFields.length > 0 ? { customFields: normalizedCustomFields } : {}),
      ...(processLink ? { processLink } : {}),
      clientTimestamp: Date.now()
    };

    try {
      const result = await this.evidenceService.mintEvidence(
        publicMetadata,
        sensitivePayload,
        this.rawImageFile() || undefined,
        attachmentPreviews
      );
      this.lastMintResult.set(result);
      this.toastService.success(this.translationService.t('evidence.form.success_title'));
      this.openMintSuccessModal(result);
    } catch (err: any) {
      this.toastService.error(err?.message || this.translationService.t('evidence.form.mint_error'));
    } finally {
      this.isMinting.set(false);
    }
  }

  public openMintSuccessModal(result = this.lastMintResult()): void {
    if (!result) return;
    const modalRef = this.modalService.showMintSuccess({
      record: result.record,
      proofFile: result.proofFile
    });
    modalRef.afterClosed$.subscribe((action) => {
      if (action === 'view_vault') {
        void this.router.navigate(['/my-evidences']);
      } else if (action === 'append_next') {
        this.appendNextFromMintResult();
      }
    });
  }

  public toGatewayUrl(uriOrCid: string): string {
    return this.evidenceService.toGatewayUrl(uriOrCid);
  }

  public downloadProofAgain(): void {
    const mintRes = this.lastMintResult();
    if (mintRes) {
      this.evidenceService.downloadProofFile(mintRes.proofFile);
      this.toastService.success(this.translationService.t('evidence.form.download_again_success'));
    }
  }

  // Verification Methods
  public onProofFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result as string) as EvidenceProofFile;
          if (!parsed.commitmentHash || !parsed.sensitivePayload) {
            this.toastService.error(this.translationService.t('evidence.verify.key_file_invalid'));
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
        }
      };
      reader.readAsText(file);
    }
  }

  public async executeVerification(): Promise<void> {
    const proof = this.verifyProofFile();
    if (!proof) {
      this.toastService.warning(this.translationService.t('evidence.verify.select_key_file'));
      return;
    }

    this.isVerifying.set(true);
    try {
      const res = this.evidenceService.verifyProofLocally(proof);
      this.verifyResult.set(res);

      const [onChainRes, attachmentCheck] = await Promise.all([
        this.evidenceService.verifyProofOnChain(proof),
        this.evidenceService.verifyAttachmentPreviews(proof)
      ]);
      this.onChainVerifyResult.set(onChainRes);

      const summary = this.evidenceService.evaluateProofVerification(
        proof,
        res,
        onChainRes,
        null,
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
}
