import { Injectable, signal, inject, effect } from '@angular/core';
import { createAppKit, type AppKit } from '@reown/appkit';
import { EthersAdapter } from '@reown/appkit-adapter-ethers';
import { mainnet, arbitrum, arbitrumSepolia, bsc, bscTestnet, avalanche, avalancheFuji } from '@reown/appkit/networks';
import { ApiController, ModalController, RouterController } from '@reown/appkit-controllers';
import { BrowserProvider, JsonRpcProvider, formatEther, parseEther } from 'ethers';
import { environment } from '@environments/environment';
import { ThemeService } from './theme.service';
import { ToastService } from './toast.service';
import { ModalService } from './modal.service';

export interface ExecuteTxOptions {
  title?: string;
  subtitle?: string;
  amount?: string;
  symbol?: string;
  toAddress?: string | null;
  confirmText?: string;
  chainId?: number | string;
  networkName?: string;
  onSuccess?: (receipt: any) => void;
  onError?: (error: any) => void;
}
import { POPULAR_CHAINS, getAllRpcUrls } from '../utils/blockchain.utils';
import { TranslationService } from './translation.service';

class CustomEthersAdapter extends EthersAdapter {
  constructor(private readonly service: Web3Service) {
    super();
  }

  override async connect(params: any): Promise<any> {
    if (params?.provider) {
      this.service.wrapProviderAutoAdd(params.provider);
    }
    const connectors = (this as any).connectors as any[] | undefined;
    const connector = connectors?.find((c: any) => c.id === params?.id);
    if (connector?.provider) {
      this.service.wrapProviderAutoAdd(connector.provider);
    }
    if (typeof window !== 'undefined' && (window as any).ethereum) {
      this.service.wrapProviderAutoAdd((window as any).ethereum);
    }

    try {
      return await super.connect(params);
    } catch (err: any) {
      const errStr = (err?.message || err?.reason || '').toLowerCase();
      if (
        errStr.includes('switch network failed') ||
        errStr.includes('4902') ||
        errStr.includes('unrecognized')
      ) {
        const targetId = params?.chainId;
        const prov =
          params?.provider ||
          connector?.provider ||
          (typeof window !== 'undefined' ? (window as any).ethereum : null);
        if (targetId && prov) {
          const added = await this.service.addNetworkToWallet(targetId, prov);
          if (added) {
            return await super.connect(params);
          }
        }
      }
      throw err;
    }
  }
}

@Injectable({
  providedIn: 'root'
})
export class Web3Service {
  private modal!: AppKit;
  private readonly translationService = inject(TranslationService);

  public readonly isEnabled: boolean = environment.enableWeb3;

  public address = signal<string | null>(
    (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage.getItem('angular_web3_last_address')) || null
  );
  public chainId = signal<number | null>(null);
  public isConnected = signal<boolean>(
    typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage.getItem('angular_web3_was_connected') === 'true'
  );
  public balance = signal<string>('0.0000');
  public chainSymbol = signal<string>('ETH');
  public networkName = signal<string>(this.translationService.t('showcase.unknown_network'));
  public isWrongChain = signal<boolean>(false);
  public txSpeed = signal<'default' | 'fast' | 'custom'>('default');
  public gasMultiplier = signal<number>(2);
  public showWrongChainModal = signal<boolean>(false);

  public readonly configuredChainId = signal<string>(
    (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage.getItem('angular_web3_configured_chain_id')) || environment.defaultChainId || '42161'
  );

  public readonly POPULAR_CHAINS = POPULAR_CHAINS;

  private hasConfirmedConnectionInCurrentSession = false;
  private sessionRestoreTimeout: any = null;

  public readonly supportedChains = [arbitrum, avalanche, mainnet, bsc, arbitrumSepolia, avalancheFuji, bscTestnet].map(chain => {
    const popular = POPULAR_CHAINS.find(c => Number(c.chainId) === Number(chain.id));
    const rpcList = getAllRpcUrls(chain.id);
    if (popular) {
      return {
        ...chain,
        rpcUrls: {
          ...chain.rpcUrls,
          default: { http: rpcList.length > 0 ? rpcList : [popular.rpcUrl] }
        },
        blockExplorers: {
          ...chain.blockExplorers,
          default: { name: popular.name, url: popular.explorerUrl }
        }
      };
    }
    return chain;
  });

  private readonly themeService = inject(ThemeService);
  private readonly toastService = inject(ToastService);
  private readonly modalService = inject(ModalService);

  constructor() {
    if (!this.isEnabled) {
      return;
    }
    this.initAppKit();
    this.setupThemeSync();

    effect(() => {
      const isConn = this.isConnected();
      const addr = this.address();
      if (isConn && addr) {
        this.closeConnectModalIfOpen();
      }
    });

    effect(() => {
      const isConn = this.isConnected();
      const confId = this.configuredChainId();
      if (!isConn) {
        const popular = POPULAR_CHAINS.find(c => c.chainId === confId);
        this.networkName.set(popular ? popular.name : this.translationService.t('showcase.unknown_network'));
                let symbol = 'ETH';
        if (popular) {
          if (popular.chainId === '56' || popular.chainId === '97') symbol = 'BNB';
          else if (popular.chainId === '43114' || popular.chainId === '43113') symbol = 'AVAX';
          else symbol = 'ETH';
        }
        this.chainSymbol.set(symbol);
      }
    }, { allowSignalWrites: true });

    effect(() => {
      const chain = this.configuredChainId();
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && chain) {
        localStorage.setItem('angular_web3_configured_chain_id', chain);
      }
    });

    effect(() => {
      this.translationService.currentLang();
      if (this.isConnected() && this.isWrongChain()) {
        this.networkName.set(this.translationService.t('showcase.unknown_network'));
      }
    });

    if (typeof window !== 'undefined' && this.isConnected()) {
      this.sessionRestoreTimeout = setTimeout(() => {
        if (!this.hasConfirmedConnectionInCurrentSession) {
          this.clearConnectionState(false);
        }
      }, 2500);
    }
  }

  public wrapProviderAutoAdd(provider: any): void {
    if (!provider || typeof provider.request !== 'function' || provider.__chainAutoAddWrapped) {
      return;
    }

    const originalRequest = provider.request.bind(provider);
    provider.__chainAutoAddWrapped = true;

    provider.request = async (args: { method: string; params?: any[] }) => {
      if (args?.method === 'wallet_switchEthereumChain') {
        try {
          return await originalRequest(args);
        } catch (switchErr: any) {
          const isUnrecognized =
            switchErr?.code === 4902 ||
            switchErr?.info?.error?.code === 4902 ||
            switchErr?.data?.originalError?.code === 4902 ||
            switchErr?.cause?.code === 4902 ||
            switchErr?.message?.toLowerCase().includes('unrecognized') ||
            switchErr?.message?.toLowerCase().includes('try adding the chain') ||
            switchErr?.message?.toLowerCase().includes('wallet_addethereumchain');

          if (isUnrecognized) {
            const hexChainId = args.params?.[0]?.chainId;
            const targetId = hexChainId ? parseInt(hexChainId, 16) : null;
            if (targetId) {
              const added = await this.addNetworkToWallet(targetId, provider);
              if (added) {
                return await originalRequest(args);
              }
            }
          }
          throw switchErr;
        }
      }
      return await originalRequest(args);
    };

    if (Array.isArray(provider.providers)) {
      provider.providers.forEach((p: any) => this.wrapProviderAutoAdd(p));
    }
  }

  private clearConnectionState(showToast = false): void {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      localStorage.removeItem('angular_web3_last_address');
      localStorage.removeItem('angular_web3_was_connected');
    }
    this.address.set(null);
    this.isConnected.set(false);
    this.balance.set('0.0000');
    this.chainId.set(null);
    this.networkName.set(this.translationService.t('showcase.unknown_network'));
    this.isWrongChain.set(false);
    this.showWrongChainModal.set(false);

    if (showToast) {
      this.toastService.showToast(this.translationService.t('showcase.web3_disconnected'), 'error');
    }
  }

  private setupThemeSync() {
    effect(() => {
      const isDark = this.themeService.isDarkMode();
      if (this.modal) {
        try {
          this.modal.setThemeMode(isDark ? 'dark' : 'light');
        } catch (e) {
          console.warn('[Web3] Failed to sync theme mode to AppKit:', e);
        }
      }
    });
  }

  public closeConnectModalIfOpen(): void {
    try {
      if (typeof window === 'undefined') return;
      if (ModalController.state.open) {
        const view = RouterController.state.view;
        if (!view || view.startsWith('Connect') || view === 'AllWallets') {
          ModalController.close();
          this.modal?.close();
        }
      }
    } catch (e) {
      console.warn('[Web3] Error closing connect modal:', e);
    }
  }

  private async initAppKit() {
    if (typeof window === 'undefined') return;

    if ((window as any).ethereum) {
      this.wrapProviderAutoAdd((window as any).ethereum);
    }
    window.addEventListener('eip6963:announceProvider', (event: any) => {
      if (event?.detail?.provider) {
        this.wrapProviderAutoAdd(event.detail.provider);
      }
    });

    const projectId = environment.walletConnectProjectId;
    if (!projectId) {
      console.warn('[Web3] walletConnectProjectId is missing in environment configuration.');
      return;
    }

    const isDark = this.themeService.isDarkMode();
    const currentConfiguredId = Number(this.configuredChainId()) || 42161;
    const defaultChain = this.supportedChains.find(c => Number(c.id) === currentConfiguredId) || this.supportedChains[0];

    this.modal = createAppKit({
      adapters: [new CustomEthersAdapter(this)],
      networks: this.supportedChains as any,
      defaultNetwork: defaultChain as any,
      allowUnsupportedChain: true,
      metadata: {
        name: 'Evidence NFT',
        description: this.translationService.t('about.subtitle'),
        url: window.location.origin,
        icons: [window.location.origin + '/assets/logo.svg']
      },
      projectId,
      themeMode: isDark ? 'dark' : 'light',
      allWallets: 'SHOW',
      featuredWalletIds: [
        '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0'
      ],
      excludeWalletIds: [
        '26a582067b4f960e9104768704ec6fa642970450acefa04c782dbbccc575b3b8'
      ],
      features: {
        email: false,
        socials: false,
        analytics: false,
        reownAuthentication: false
      },
      enableCoinbase: false
    } as any);

    this.modal.subscribeAccount(async (accountState) => {
      const hasAddress = !!accountState.address;

      if (hasAddress && accountState.isConnected) {
        if (this.sessionRestoreTimeout) {
          clearTimeout(this.sessionRestoreTimeout);
          this.sessionRestoreTimeout = null;
        }
        this.hasConfirmedConnectionInCurrentSession = true;

        const nextAddress = accountState.address || null;
        this.address.set(nextAddress);
        this.isConnected.set(true);

        if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
          localStorage.setItem('angular_web3_last_address', nextAddress || '');
          localStorage.setItem('angular_web3_was_connected', 'true');
        }

        this.closeConnectModalIfOpen();

        void this.updateBalanceAndNetwork();
      } else if (!hasAddress) {
        if (this.hasConfirmedConnectionInCurrentSession) {
          this.hasConfirmedConnectionInCurrentSession = false;
          this.clearConnectionState(true);
        } else if (!this.isConnected()) {
          this.clearConnectionState(false);
        }
      }
    });

    this.modal.subscribeNetwork((networkState) => {
      if (networkState.chainId) {
        const id = Number(networkState.chainId);
        this.checkAndUpdateNetworkState(id, true);
        const idStr = id.toString();
        this.configuredChainId.set(idStr);
        if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
          localStorage.setItem('angular_web3_configured_chain_id', idStr);
        }
      }

      if (this.isConnected()) {
        this.updateBalanceAndNetwork();
      }
    });

    RouterController.subscribeKey('view', (view) => {
      if (this.isConnected() && this.address()) {
        if (view && (view.startsWith('Connect') || view === 'AllWallets')) {
          this.closeConnectModalIfOpen();
        }
      }
    });

    this.modal.subscribeEvents(async (event: any) => {
      const eventName = event.data?.event;
      if (eventName === 'CONNECT_SUCCESS') {
        this.closeConnectModalIfOpen();
      }
      const errorMsg = event.data?.properties?.message || event.data?.error || '';
      const isConnectionError = eventName === 'CONNECT_ERROR' || errorMsg.toString().toLowerCase().includes('declined') || errorMsg.toString().toLowerCase().includes('active');

      if (isConnectionError) {
        console.warn('[Web3] Connection error or session stall detected in AppKit:', errorMsg || eventName);
        try {
          await this.clearWalletConnectStorage();
          if (errorMsg.toString().toLowerCase().includes('session') || errorMsg.toString().toLowerCase().includes('proposal')) {
            await this.modal.disconnect();
          }
        } catch (e) { }
      }
    });
  }

  private checkAndUpdateNetworkState(chainId: number, showToastAlert = true) {
    const prevChainId = this.chainId();
    const prevWrongChain = this.isWrongChain();

    this.chainId.set(chainId);

    const supportedChain = this.supportedChains.find(c => Number(c.id) === chainId);
    const isSupported = !!supportedChain;
    this.isWrongChain.set(!isSupported);

    if (isSupported) {
      this.networkName.set(supportedChain.name);
      const symbol = (supportedChain as any).nativeCurrency?.symbol || 'ETH';
      this.chainSymbol.set(symbol);

      this.showWrongChainModal.set(false);
      if (prevWrongChain) {
        try {
          this.modal.close();
        } catch (e) {
        }
      }
      if (showToastAlert && prevChainId && prevChainId !== chainId) {
        this.toastService.showToast(this.translationService.t('showcase.web3_network_switched', { network: supportedChain.name }), 'success');
      }

      const isTestnet = !!supportedChain.testnet || supportedChain.name.toLowerCase().includes('sepolia') || supportedChain.name.toLowerCase().includes('testnet');
      if (isTestnet) {
        this.txSpeed.set('fast');
      } else {
        this.txSpeed.set('default');
      }
    } else {
      const popular = POPULAR_CHAINS.find(c => Number(c.chainId) === chainId);
      this.networkName.set(popular ? popular.name : this.translationService.t('showcase.unknown_network'));
      this.chainSymbol.set('ETH');

      if (this.isConnected()) {
        this.showWrongChainModal.set(true);
        if (showToastAlert && (!prevWrongChain || prevChainId !== chainId)) {
          this.toastService.showToast(this.translationService.t('showcase.web3_unsupported_network'), 'error');
        }
      } else {
        this.showWrongChainModal.set(false);
      }

      const isTestnet = popular
        ? popular.name.toLowerCase().includes('sepolia') || popular.name.toLowerCase().includes('testnet')
        : (chainId === 421614 || chainId === 97 || chainId === 43113 || chainId === 11155111);
      if (isTestnet) {
        this.txSpeed.set('fast');
      } else {
        this.txSpeed.set('default');
      }
    }
  }

  public async updateBalanceAndNetwork() {
    try {
      const walletProvider = this.modal?.getWalletProvider();
      const currentAddress = this.address();

      if (walletProvider && currentAddress) {
        const ethersProvider = new BrowserProvider(walletProvider as any);
        const balanceVal = await ethersProvider.getBalance(currentAddress);
        const formattedBalance = formatEther(balanceVal);
        this.balance.set(parseFloat(formattedBalance).toFixed(4));

        const network = await ethersProvider.getNetwork();
        const id = Number(network.chainId);
        this.checkAndUpdateNetworkState(id, false);
      } else if (currentAddress) {
        const readonlyProvider = this.getReadonlyProvider();
        const balanceVal = await readonlyProvider.getBalance(currentAddress);
        const formattedBalance = formatEther(balanceVal);
        this.balance.set(parseFloat(formattedBalance).toFixed(4));
      }
    } catch (error) {
      console.error('[Web3] Error updating balance or network:', error);
    }
  }

  public async connect() {
    if (!this.isEnabled) return;

    if (this.isConnected() && this.address()) {
      this.closeConnectModalIfOpen();
      return;
    }

    try {
      await this.modal.open();
    } catch (error: any) {
      console.error('[Web3] Wallet connection error:', error);
      if (error?.message?.includes('declined') || error?.message?.includes('active')) {
        try {
          await this.modal.disconnect();
          await this.modal.open();
        } catch (e) { }
      }
    }
  }

  public async openNetworkModal() {
    if (!this.isEnabled) return;
    try {
      await this.modal.open({ view: 'Networks' });
    } catch (error) {
      console.error('[Web3] Error opening network modal:', error);
    }
  }

  public async openAccountModal() {
    if (!this.isEnabled) return;
    try {
      await this.modal.open({ view: 'Account' });
    } catch (error) {
      console.error('[Web3] Error opening account modal:', error);
    }
  }

  public async disconnect() {
    if (!this.isEnabled) return;
    try {
      if (this.sessionRestoreTimeout) {
        clearTimeout(this.sessionRestoreTimeout);
        this.sessionRestoreTimeout = null;
      }
      const wasConnected = this.hasConfirmedConnectionInCurrentSession || this.isConnected();
      this.hasConfirmedConnectionInCurrentSession = false;
      this.clearConnectionState(wasConnected);
      await this.modal?.disconnect();
    } catch (error) {
      console.error('[Web3] Wallet disconnect error:', error);
    }
  }

  private async clearWalletConnectStorage() {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('wc@2') || key.startsWith('@w3m') || key.startsWith('@appkit'))) {
          if (key.includes('proposal') || key.includes('request') || key.includes('pending')) {
            keysToRemove.push(key);
          }
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) { }
  }

  private getAppKitNetworkByChainId(chainId: string | number): any {
    const id = chainId.toString().trim();
    switch (id) {
      case '1': return mainnet;
      case '56': return bsc;
      case '97': return bscTestnet;
      case '42161': return arbitrum;
      case '421614': return arbitrumSepolia;
      default: return arbitrum;
    }
  }

  public async addNetworkToWallet(chainId: number | string, provider?: any): Promise<boolean> {
    const walletProvider: any = provider || this.modal?.getWalletProvider() || (typeof window !== 'undefined' ? (window as any).ethereum : null);
    if (!walletProvider?.request) return false;

    const idNum = Number(chainId);
    const idStr = idNum.toString();
    const hexChainId = '0x' + idNum.toString(16);

    const chainInfo = this.POPULAR_CHAINS.find(c => c.chainId === idStr);
    if (!chainInfo) {
      console.warn(`[Web3] Network info not found in POPULAR_CHAINS for chainId: ${chainId}`);
      return false;
    }

    let symbol = 'ETH';
    let currencyName = 'Ether';
    if (idStr === '56' || idStr === '97') {
      symbol = 'BNB';
      currencyName = 'BNB';
    }

    const allUrls = getAllRpcUrls(idStr);
    const rpcList = allUrls.length > 0 ? allUrls : [chainInfo.rpcUrl];

    const params = {
      chainId: hexChainId,
      chainName: chainInfo.name,
      nativeCurrency: { name: currencyName, symbol: symbol, decimals: 18 },
      rpcUrls: rpcList,
      blockExplorerUrls: [chainInfo.explorerUrl]
    };

    try {
      await walletProvider.request({
        method: 'wallet_addEthereumChain',
        params: [params]
      });
      return true;
    } catch (e) {
      console.warn('[Web3] Failed to add network to wallet:', e);
      return false;
    }
  }

  public syncDefaultChainToProvider(chainId: number | string): void {
    const walletProvider: any = this.modal?.getWalletProvider() || (typeof window !== 'undefined' ? (window as any).ethereum : null);
    if (!walletProvider) return;

    const idNum = Number(chainId);
    if (!idNum) return;
    const caipChainId = `eip155:${idNum}`;

    if (typeof walletProvider.setDefaultChain === 'function') {
      try {
        walletProvider.setDefaultChain(caipChainId);
        walletProvider.setDefaultChain(idNum.toString());
      } catch (e) {
        console.warn('[Web3] Error syncing default chain to provider:', e);
      }
    }
  }

  public formatWeb3Error(err: any): string {
    if (!err) return this.translationService.t('home.toast_tx_failed');

    const errStr = (typeof err === 'string' ? err : (err?.message || err?.reason || JSON.stringify(err))).toLowerCase();

    if (
      err?.code === 4001 ||
      err?.code === 'ACTION_REJECTED' ||
      errStr.includes('user rejected') ||
      errStr.includes('user cancelled') ||
      errStr.includes('transaction rejected')
    ) {
      return this.translationService.t('home.toast_tx_rejected');
    }

    if (
      err?.code === 5300 ||
      errStr.includes('5300') ||
      errStr.includes('invalid session properties') ||
      errStr.includes('session properties requested') ||
      errStr.includes('unsupported namespace')
    ) {
      return this.translationService.t('home.toast_session_sync_error');
    }

    if (
      err?.code === 'INSUFFICIENT_FUNDS' ||
      errStr.includes('insufficient funds') ||
      errStr.includes('exceeds balance')
    ) {
      return this.translationService.t('home.toast_insufficient_funds');
    }

    if (
      err?.code === 5201 ||
      errStr.includes('unknown method')
    ) {
      return this.translationService.t('home.toast_wallet_unsupported_chain_or_method');
    }

    if (errStr.includes('could not coalesce error')) {
      const msgMatch = err?.message?.match(/"message"\s*:\s*"([^"]+)"/);
      if (msgMatch && msgMatch[1]) {
        const innerMsg = msgMatch[1];
        if (innerMsg.toLowerCase().includes('invalid session properties')) {
          return this.translationService.t('home.toast_session_sync_error');
        }
        if (innerMsg.toLowerCase().includes('unknown method')) {
          return this.translationService.t('home.toast_wallet_unsupported_chain_or_method');
        }
        return innerMsg;
      }
    }

    return err?.reason || err?.shortMessage || err?.message || this.translationService.t('home.toast_tx_failed');
  }

  public async switchNetwork(chainId: number) {
    if (!this.isEnabled) return;

    const chainIdStr = chainId.toString();
    this.configuredChainId.set(chainIdStr);
    if (typeof window !== 'undefined') {
      localStorage.setItem('angular_web3_configured_chain_id', chainIdStr);
    }

    this.syncDefaultChainToProvider(chainId);

    if (this.isConnected()) {
      try {
        const hexChainId = '0x' + Number(chainId).toString(16);
        const walletProvider: any = this.modal.getWalletProvider() || (typeof window !== 'undefined' ? (window as any).ethereum : null);

        if (walletProvider?.request) {
          try {
            await walletProvider.request({
              method: 'wallet_switchEthereumChain',
              params: [{ chainId: hexChainId }]
            });
          } catch (switchErr: any) {
            const isUnrecognized =
              switchErr?.code === 4902 ||
              switchErr?.info?.error?.code === 4902 ||
              switchErr?.data?.originalError?.code === 4902 ||
              switchErr?.cause?.code === 4902 ||
              switchErr?.message?.toLowerCase().includes('unrecognized') ||
              switchErr?.message?.toLowerCase().includes('try adding the chain') ||
              switchErr?.message?.toLowerCase().includes('wallet_addethereumchain');

            if (isUnrecognized) {
              const added = await this.addNetworkToWallet(chainId, walletProvider);
              if (added) {
                try {
                  await walletProvider.request({
                    method: 'wallet_switchEthereumChain',
                    params: [{ chainId: hexChainId }]
                  });
                } catch (e) { }
              }
            }
          }
        }

        const network = this.supportedChains.find(chain => Number(chain.id) === chainId);
        if (network) {
          try {
            await this.modal.switchNetwork(network as any);
          } catch (e) { }
        }
        this.syncDefaultChainToProvider(chainId);
      } catch (error: any) {
        console.warn('[Web3] Error switching to chain:', chainId, error);
      }
    } else {
      const network = this.supportedChains.find(chain => Number(chain.id) === chainId);
      if (network && this.modal) {
        try {
          await this.modal.switchNetwork(network as any);
        } catch (e) { }
      }
      const popular = POPULAR_CHAINS.find(c => Number(c.chainId) === chainId);
      if (popular) {
        this.networkName.set(popular.name);
        this.toastService.showToast(this.translationService.t('showcase.web3_network_selected', { network: popular.name }), 'success');
      }
    }
  }

  public async getWalletProviderWithRetry(maxWaitMs = 3000): Promise<any> {
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      let provider: any = null;
      if (this.modal) {
        try {
          provider = this.modal.getWalletProvider();
        } catch (e) { }
      }
      if (!provider && typeof window !== 'undefined' && (window as any).ethereum) {
        provider = (window as any).ethereum;
      }
      if (provider) return provider;
      await new Promise(r => setTimeout(r, 200));
    }
    return null;
  }

  public parseProviderChainId(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string' || !value) return null;

    const parsed = value.toLowerCase().startsWith('0x')
      ? parseInt(value, 16)
      : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  public async ensureProviderChain(provider: any, targetChainId: number): Promise<void> {
    if (!provider || typeof provider.request !== 'function') {
      throw new Error('Wallet provider does not support EIP-1193 requests');
    }

    let activeChainId: number | null = null;
    try {
      activeChainId = this.parseProviderChainId(await provider.request({ method: 'eth_chainId' }));
    } catch (error) {
      console.warn('[Web3] Unable to read provider chain:', error);
    }

    if (activeChainId !== null && activeChainId !== targetChainId) {
      const chainIdHex = '0x' + targetChainId.toString(16);
      try {
        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: chainIdHex }]
        });
      } catch (error: any) {
        const isNotAdded = error?.code === 4902 ||
          error?.info?.error?.code === 4902 ||
          error?.message?.toLowerCase().includes('unrecognized') ||
          error?.message?.toLowerCase().includes('add');

        if (!isNotAdded || !(await this.addNetworkToWallet(targetChainId, provider))) {
          throw error;
        }

        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: chainIdHex }]
        });
      }
    }

    const verifiedChainId = this.parseProviderChainId(
      await provider.request({ method: 'eth_chainId' })
    );
    if (verifiedChainId !== targetChainId) {
      throw new Error(`Wallet is on chain ${verifiedChainId ?? 'unknown'}, expected chain ${targetChainId}`);
    }

    this.checkAndUpdateNetworkState(targetChainId, false);
  }

  public async getSigner(targetChainIdParam?: number | string) {
    if (!this.isEnabled) throw new Error(this.translationService.t('showcase.web3_disabled'));
    const walletProvider: any = await this.getWalletProviderWithRetry(3000);
    if (!walletProvider) {
      throw new Error(this.translationService.t('showcase.web3_wallet_not_connected'));
    }

    const targetChainId = Number(targetChainIdParam || this.configuredChainId() || this.chainId() || 42161);
    this.syncDefaultChainToProvider(targetChainId);

    const ethersProvider = new BrowserProvider(walletProvider as any);
    const currentAddress = this.address();
    const originalSend = ethersProvider.send.bind(ethersProvider);

    ethersProvider.send = async (method: string, params: any[]) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
        if (currentAddress) {
          return [currentAddress];
        }
      }
      return await originalSend(method, params);
    };

    return await ethersProvider.getSigner();
  }

  public async sendNativeTransaction(to: string, amountEth: string, targetChainId?: number): Promise<{ hash: string }> {
    const userAddress = this.address();
    if (!userAddress) {
      throw new Error(this.translationService.t('showcase.web3_wallet_not_connected'));
    }

    const chainId = Number(targetChainId || this.configuredChainId() || this.chainId() || 42161);
    const walletProvider = await this.getWalletProviderWithRetry(3000);
    if (!walletProvider) {
      throw new Error('Wallet provider is not available');
    }

    await this.ensureProviderChain(walletProvider, chainId);

    const valBigInt = parseEther(amountEth);
    const valHex = '0x' + valBigInt.toString(16);

    const txParams: any = {
      from: userAddress,
      to,
      value: valHex,
      data: '0x'
    };

    if (chainId === 56 || chainId === 97) {
      txParams.gas = '0x5208';
    }

    const txHash = await walletProvider.request({
      method: 'eth_sendTransaction',
      params: [txParams]
    });

    return { hash: txHash };
  }

  public getReadonlyProvider(chainId?: number | string): JsonRpcProvider {
    const targetChainId = (chainId || this.configuredChainId() || '42161').toString();
    const rpcUrls = getAllRpcUrls(targetChainId);
    const primaryUrl = rpcUrls[0] || environment.defaultRpcUrl;
    return new JsonRpcProvider(primaryUrl);
  }

  public getProvider(): BrowserProvider | JsonRpcProvider {
    if (!this.isEnabled) throw new Error(this.translationService.t('showcase.web3_disabled'));
    const walletProvider = this.modal?.getWalletProvider();
    if (walletProvider) {
      return new BrowserProvider(walletProvider as any);
    }
    return this.getReadonlyProvider();
  }

  public async getGasOverrides(signer?: any, targetChainIdParam?: number | string): Promise<any> {
    const overrides: any = {};
    try {
      const targetChainId = Number(targetChainIdParam || this.configuredChainId() || this.chainId() || 42161);
      const isBscChain = targetChainId === 56 || targetChainId === 97;
      let currentSigner = signer;
      if (!currentSigner) {
        currentSigner = await this.getSigner(targetChainId);
      }
      const provider = currentSigner?.provider;
      if (!provider) return overrides;

      const feeData = await provider.getFeeData();
      const speed = this.txSpeed();
      const multiplier = speed === 'fast' ? 1.5 : (speed === 'custom' ? this.gasMultiplier() : 1.0);
      const factor = BigInt(Math.round(multiplier * 100));

      if (isBscChain) {
        overrides.type = 0;
        let baseGasPrice = feeData.gasPrice || 3000000000n;
        if (targetChainId === 97 && baseGasPrice < 3000000000n) {
          baseGasPrice = 3000000000n;
        }
        overrides.gasPrice = (baseGasPrice * factor) / 100n;
        if (targetChainId === 97 && overrides.gasPrice < 3000000000n) {
          overrides.gasPrice = 3000000000n;
        }
        delete overrides.maxFeePerGas;
        delete overrides.maxPriorityFeePerGas;
      } else {
        if (speed !== 'default') {
          if (feeData.maxFeePerGas) {
            overrides.maxFeePerGas = (feeData.maxFeePerGas * factor) / 100n;
            if (feeData.maxPriorityFeePerGas) {
              overrides.maxPriorityFeePerGas = (feeData.maxPriorityFeePerGas * factor) / 100n;
            }
            delete overrides.gasPrice;
          } else if (feeData.gasPrice) {
            overrides.gasPrice = (feeData.gasPrice * factor) / 100n;
            delete overrides.maxFeePerGas;
            delete overrides.maxPriorityFeePerGas;
          }
        }
      }
    } catch (err) {
      console.warn('[Web3] Unable to fetch fee data for gas overrides:', err);
    }
    return overrides;
  }

  public async executeContractTx(
    txPromiseOrFn: Promise<any> | ((overrides: any) => Promise<any>),
    options?: ExecuteTxOptions
  ): Promise<any> {
    try {
      const targetChainId = options?.chainId ? Number(options.chainId) : (this.configuredChainId() ? Number(this.configuredChainId()) : null);
      if (targetChainId && this.isConnected()) {
        this.syncDefaultChainToProvider(targetChainId);
        const walletProvider = await this.getWalletProviderWithRetry(2000);
        if (walletProvider) {
          try {
            await this.ensureProviderChain(walletProvider, targetChainId);
          } catch (chainErr) {
            console.warn('[Web3] ensureProviderChain warning in executeContractTx:', chainErr);
          }
        }
      }

      let txPromise: Promise<any>;
      if (typeof txPromiseOrFn === 'function') {
        const overrides = await this.getGasOverrides(undefined, targetChainId || undefined);
        txPromise = txPromiseOrFn(overrides);
      } else {
        txPromise = txPromiseOrFn;
      }

      const tx = await txPromise;
      const txHash = tx?.hash || (typeof tx === 'string' ? tx : null);

      if (txHash) {
        this.modalService.showTransactionSuccess({
          txHash,
          title: options?.title || this.translationService.t('showcase.tx_modal_title'),
          subtitle: options?.subtitle || this.translationService.t('showcase.tx_modal_subtitle'),
          amount: options?.amount,
          symbol: options?.symbol || this.chainSymbol() || 'ETH',
          toAddress: options?.toAddress || undefined,
          confirmText: options?.confirmText,
          chainId: this.chainId(),
          networkName: this.networkName(),
        });
      }

      if (tx && typeof tx.wait === 'function') {
        tx.wait().then(async (receipt: any) => {
          if (receipt && receipt.status === 1) {
            await this.updateBalanceAndNetwork();
            this.toastService.showToast(
              this.translationService.t('home.toast_tx_confirmed'),
              'success'
            );
            options?.onSuccess?.(receipt);
          }
        }).catch((waitErr: any) => {
          console.warn('[Web3] Error background waiting for tx receipt:', waitErr);
        });
      } else if (txHash) {
        const provider = this.getReadonlyProvider(targetChainId || undefined);
        provider.waitForTransaction(txHash).then(async (receipt: any) => {
          if (receipt && receipt.status === 1) {
            await this.updateBalanceAndNetwork();
            this.toastService.showToast(
              this.translationService.t('home.toast_tx_confirmed'),
              'success'
            );
            options?.onSuccess?.(receipt);
          }
        }).catch((waitErr: any) => {
          console.warn('[Web3] Error background waiting for tx receipt by hash:', waitErr);
        });
      }

      return tx;
    } catch (err: any) {
      console.error('[Web3] Error executing contract transaction:', err);
      const errMsg = this.formatWeb3Error(err);
      this.toastService.showToast(errMsg, 'error');
      options?.onError?.(err);
      throw err;
    }
  }
}
