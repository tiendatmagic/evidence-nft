import { Injectable, inject, computed } from '@angular/core';
import { Web3Service, ExecuteTxOptions } from './web3.service';
import { UiStateService } from './ui-state.service';
import { ThemeService } from './theme.service';
import { ToastService } from './toast.service';

export type ThemeMode = 'light' | 'dark' | 'auto';

@Injectable({
  providedIn: 'root'
})
export class StateService {
  public readonly web3Service = inject(Web3Service);
  private readonly uiStateService = inject(UiStateService);
  private readonly themeService = inject(ThemeService);
  private readonly toastService = inject(ToastService);

  public readonly showMobileMenu = this.uiStateService.showMobileMenu;
  public readonly showDropdown = this.uiStateService.showDropdown;
  public readonly showNetworkDropdown = this.uiStateService.showNetworkDropdown;
  public readonly isLoading = this.uiStateService.isLoading;
  public readonly isSidebarCollapsed = this.uiStateService.isSidebarCollapsed;
  public readonly isSidebarAnimationEnabled = this.uiStateService.isSidebarAnimationEnabled;

  public readonly isDarkMode = this.themeService.isDarkMode;
  public readonly themeMode = this.themeService.themeMode;

  public readonly isWeb3Enabled: boolean = this.web3Service.isEnabled;
  public readonly address = this.web3Service.address;
  public readonly chainId = this.web3Service.chainId;
  public readonly isConnected = this.web3Service.isConnected;
  public readonly balance = this.web3Service.balance;
  public readonly networkName = this.web3Service.networkName;
  public readonly isWrongChain = this.web3Service.isWrongChain;
  public readonly chainSymbol = this.web3Service.chainSymbol;
  public readonly txSpeed = this.web3Service.txSpeed;
  public readonly gasMultiplier = this.web3Service.gasMultiplier;
  public readonly showWrongChainModal = this.web3Service.showWrongChainModal;
  public readonly POPULAR_CHAINS = this.web3Service.POPULAR_CHAINS;
  public readonly configuredChainId = this.web3Service.configuredChainId;

  public readonly shortenedAddress = computed(() => {
    const addr = this.address();
    if (!addr) return '';
    return `${addr.substring(0, 6)}...${addr.substring(addr.length - 4)}`;
  });

  public toggleSidebarCollapse() {
    const nextState = !this.uiStateService.isSidebarCollapsed();
    this.uiStateService.isSidebarCollapsed.set(nextState);
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      localStorage.setItem('angular_web3_sidebar_collapsed', String(nextState));
    }
  }

  public toggleSidebarAnimation() {
    const nextState = !this.uiStateService.isSidebarAnimationEnabled();
    this.setSidebarAnimation(nextState);
  }

  public setSidebarAnimation(enabled: boolean) {
    this.uiStateService.isSidebarAnimationEnabled.set(enabled);
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      localStorage.setItem('angular_web3_sidebar_animation', String(enabled));
    }
  }

  public showToast(msg: string, type: 'success' | 'error' | 'warning' = 'success') {
    this.toastService.showToast(msg, type);
  }

  public toggleTheme() {
    this.themeService.toggleTheme();
  }

  public setThemeMode(mode: 'light' | 'dark' | 'auto') {
    this.themeService.setThemeMode(mode);
  }

  public async connectWallet() {
    await this.web3Service.connect();
  }

  public async openNetworkModal() {
    await this.web3Service.openNetworkModal();
  }

  public async openAccountModal() {
    await this.web3Service.openAccountModal();
  }

  public async disconnectWallet() {
    await this.web3Service.disconnect();
    this.showWrongChainModal.set(false);
  }

  public async switchNetwork(chainId: number) {
    await this.web3Service.switchNetwork(chainId);
  }

  public async getSigner(targetChainId?: number | string) {
    return await this.web3Service.getSigner(targetChainId);
  }

  public async signMessage(message: string): Promise<string> {
    return await this.web3Service.signMessage(message);
  }

  public getProvider() {
    return this.web3Service.getProvider();
  }

  public async getGasOverrides(signer?: any, targetChainId?: number | string) {
    return await this.web3Service.getGasOverrides(signer, targetChainId);
  }

  public formatWeb3Error(err: any, context: 'tx' | 'sign' = 'tx'): string {
    return this.web3Service.formatWeb3Error(err, context);
  }

  public async sendNativeTransaction(
    to: string,
    amountEth: string,
    targetChainId?: number,
    gasOverrides?: { gasPrice?: bigint | number | string; maxFeePerGas?: bigint | number | string; maxPriorityFeePerGas?: bigint | number | string }
  ): Promise<{ hash: string }> {
    return await this.web3Service.sendNativeTransaction(to, amountEth, targetChainId, gasOverrides);
  }

  public async executeContractTx(
    txPromiseOrFn: Promise<any> | ((overrides: any) => Promise<any>),
    options?: ExecuteTxOptions
  ): Promise<any> {
    return await this.web3Service.executeContractTx(txPromiseOrFn, options);
  }
}
