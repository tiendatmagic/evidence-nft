import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Web3Service } from './web3.service';

describe('Web3Service', () => {
  let service: Web3Service;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [Web3Service]
    });
    service = TestBed.inject(Web3Service);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('wrapProviderAutoAdd', () => {
    it('should ignore invalid or non-request providers', () => {
      expect(() => service.wrapProviderAutoAdd(null)).not.toThrow();
      expect(() => service.wrapProviderAutoAdd({})).not.toThrow();
    });

    it('should pass through normal methods without alteration', async () => {
      const mockRequest = vi.fn().mockResolvedValue(['0x123']);
      const provider = { request: mockRequest };

      service.wrapProviderAutoAdd(provider);

      const result = await provider.request({ method: 'eth_accounts' });
      expect(result).toEqual(['0x123']);
      expect(mockRequest).toHaveBeenCalledWith({ method: 'eth_accounts' });
    });

    it('should intercept unrecognized chain error 4902 on switch and invoke addNetworkToWallet', async () => {
      let callCount = 0;
      const mockRequest = vi.fn().mockImplementation(async (args: { method: string; params?: any[] }) => {
        if (args.method === 'wallet_switchEthereumChain') {
          callCount++;
          if (callCount === 1) {
            const err: any = new Error('Unrecognized chain ID "0x61". Try adding the chain using wallet_addEthereumChain first.');
            err.code = 4902;
            throw err;
          }
          return null;
        }
        if (args.method === 'wallet_addEthereumChain') {
          return null;
        }
        return null;
      });

      const provider = { request: mockRequest };
      const addNetworkSpy = vi.spyOn(service, 'addNetworkToWallet').mockResolvedValue(true);

      service.wrapProviderAutoAdd(provider);

      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x61' }]
      });

      expect(addNetworkSpy).toHaveBeenCalledWith(97, provider);
      expect(callCount).toBe(2);
    });

    it('should throw if addNetworkToWallet fails or user rejects adding the network', async () => {
      const mockRequest = vi.fn().mockImplementation(async () => {
        const err: any = new Error('Unrecognized chain ID');
        err.code = 4902;
        throw err;
      });

      const provider = { request: mockRequest };
      vi.spyOn(service, 'addNetworkToWallet').mockResolvedValue(false);

      service.wrapProviderAutoAdd(provider);

      await expect(
        provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: '0x61' }]
        })
      ).rejects.toThrow('Unrecognized chain ID');
    });

    it('should recursively wrap multiple nested providers if available', async () => {
      const p1 = { request: vi.fn().mockResolvedValue(null) };
      const p2 = { request: vi.fn().mockResolvedValue(null) };
      const parentProvider = {
        request: vi.fn().mockResolvedValue(null),
        providers: [p1, p2]
      };

      service.wrapProviderAutoAdd(parentProvider);

      expect((parentProvider as any).__chainAutoAddWrapped).toBe(true);
      expect((p1 as any).__chainAutoAddWrapped).toBe(true);
      expect((p2 as any).__chainAutoAddWrapped).toBe(true);
    });
  });

  describe('chain and balance synchronization', () => {
    it('should resolve accurate native currency symbols per chain', () => {
      expect(service.getChainSymbol(97)).toBe('tBNB');
      expect(service.getChainSymbol(56)).toBe('BNB');
      expect(service.getChainSymbol(43114)).toBe('AVAX');
      expect(service.getChainSymbol(43113)).toBe('AVAX');
      expect(service.getChainSymbol(1)).toBe('ETH');
      expect(service.getChainSymbol(42161)).toBe('ETH');
      expect(service.getChainSymbol(421614)).toBe('ETH');
    });

    it('should reset stale balance when switching to a different chain instead of pairing old amount with new symbol', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x66eee';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      service.chainId.set(97);
      service.chainSymbol.set('tBNB');
      service.balance.set('29.3346');
      (service as any).balanceChainId.set(97);

      vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockResolvedValue(BigInt(0));

      await service.updateBalanceAndNetwork(421614);

      expect(service.chainId()).toBe(421614);
      expect(service.chainSymbol()).toBe('ETH');
      expect(service.balance()).toBe('0.0000');
      expect(service.isBalanceLoading()).toBe(false);
    });

    it('should set isBalanceLoading to true while fetching balance for a newly switched chain', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x66eee';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      service.chainId.set(97);
      service.chainSymbol.set('tBNB');
      service.balance.set('29.3346');
      (service as any).balanceChainId.set(97);

      let resolveBalance!: (val: bigint | null) => void;
      let markFetchStarted!: () => void;
      const fetchStarted = new Promise<void>(resolve => {
        markFetchStarted = resolve;
      });
      vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockImplementation(
        () => {
          markFetchStarted();
          return new Promise<bigint | null>(resolve => { resolveBalance = resolve; });
        }
      );

      const updatePromise = service.updateBalanceAndNetwork(421614);
      await fetchStarted;

      expect(service.isBalanceLoading()).toBe(true);
      expect(service.chainSymbol()).toBe('ETH');

      resolveBalance(BigInt('125000000000000000'));
      await updatePromise;

      expect(service.isBalanceLoading()).toBe(false);
      expect(service.balance()).toBe('0.1250');
    });

    it('should ignore stale out-of-order balance responses from a previous chain', async () => {
      let currentHexChain = '0x61';
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return currentHexChain;
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      let resolveBsc!: (val: bigint | null) => void;
      let markBscStarted!: () => void;
      const bscStarted = new Promise<void>(resolve => {
        markBscStarted = resolve;
      });
      const bscPromise = new Promise<bigint | null>(resolve => {
        resolveBsc = resolve;
      });

      const fetchSpy = vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockImplementation(async (chainId: unknown) => {
        if (chainId === 97) {
          markBscStarted();
          return await bscPromise;
        }
        return BigInt('100000000000000000');
      });

      const firstCall = service.updateBalanceAndNetwork(97);
      await bscStarted;

      currentHexChain = '0x66eee';
      await service.updateBalanceAndNetwork(421614);

      resolveBsc(BigInt('29334600000000000000'));
      await firstCall;

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(service.chainId()).toBe(421614);
      expect(service.chainSymbol()).toBe('ETH');
      expect(service.balance()).toBe('0.1000');
    });

    it('should keep BSC Testnet state and balance when wallet rejects switchNetwork', async () => {
      const modalSwitchSpy = vi.fn().mockResolvedValue(undefined);
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'wallet_switchEthereumChain') {
            const err: any = new Error('User rejected the request.');
            err.code = 4001;
            throw err;
          }
          if (method === 'eth_chainId') return '0x61';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: modalSwitchSpy,
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      service.configuredChainId.set('97');
      service.chainId.set(97);
      service.chainSymbol.set('tBNB');
      service.balance.set('29.3346');
      (service as any).balanceChainId.set(97);

      vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockResolvedValue(BigInt('29334600000000000000'));

      await service.switchNetwork(421614);

      expect(modalSwitchSpy).not.toHaveBeenCalled();
      expect(service.configuredChainId()).toBe('97');
      expect(service.chainId()).toBe(97);
      expect(service.chainSymbol()).toBe('tBNB');
      expect(service.balance()).toBe('29.3346');
    });

    it('should sync network and balance only after wallet provider confirms the new chainId', async () => {
      let currentHexChain = '0x61';
      const modalSwitchSpy = vi.fn().mockResolvedValue(undefined);
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'wallet_switchEthereumChain') {
            currentHexChain = '0x66eee';
            return null;
          }
          if (method === 'eth_chainId') return currentHexChain;
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: modalSwitchSpy,
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      service.configuredChainId.set('97');
      service.chainId.set(97);
      service.chainSymbol.set('tBNB');
      service.balance.set('29.3346');
      (service as any).balanceChainId.set(97);

      vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockResolvedValue(BigInt('50000000000000000'));

      await service.switchNetwork(421614);

      expect(modalSwitchSpy).toHaveBeenCalled();
      expect(service.configuredChainId()).toBe('421614');
      expect(service.chainId()).toBe(421614);
      expect(service.chainSymbol()).toBe('ETH');
      expect(service.balance()).toBe('0.0500');
    });

    it('should not overwrite saved configuredChainId when AppKit emits a stale chain while disconnected', async () => {
      const modalSwitchSpy = vi.fn().mockResolvedValue(undefined);
      (service as any).modal = {
        getWalletProvider: () => null,
        switchNetwork: modalSwitchSpy,
        close: vi.fn()
      };

      service.isConnected.set(false);
      service.configuredChainId.set('97');

      await service.handleAppKitNetworkChange({ chainId: 42161 });

      expect(service.configuredChainId()).toBe('97');
      expect(modalSwitchSpy).toHaveBeenCalledTimes(1);
    });

    it('should not overwrite saved configuredChainId during reload before walletProvider restores', async () => {
      (service as any).modal = {
        getWalletProvider: () => null,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.isConnected.set(true);
      service.configuredChainId.set('97');
      service.chainId.set(null);

      await service.handleAppKitNetworkChange({ chainId: 421614 });

      expect(service.configuredChainId()).toBe('97');
      expect(service.chainId()).toBeNull();
    });

    it('should stop skeleton and show "--" when all balance sources fail instead of spinning forever', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x66eee';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      service.chainId.set(97);
      service.balance.set('29.3346');
      (service as any).balanceChainId.set(97);

      vi.spyOn(service as any, 'fetchBalanceForChain').mockResolvedValue(null);

      await service.updateBalanceAndNetwork(421614);

      expect(service.isBalanceLoading()).toBe(false);
      expect(service.balance()).toBe('--');
      expect(service.chainSymbol()).toBe('ETH');
    });

    it('should deduplicate concurrent balance fetches for the same address and chain', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x66eee';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      const fetchSpy = vi.spyOn(service as any, 'fetchBalanceFromRpcUrls').mockImplementation(
        async () => {
          await new Promise(r => setTimeout(r, 20));
          return BigInt('250000000000000000');
        }
      );

      await Promise.all([
        service.updateBalanceAndNetwork(421614),
        service.updateBalanceAndNetwork(421614)
      ]);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(service.isBalanceLoading()).toBe(false);
      expect(service.balance()).toBe('0.2500');
    });

    it('should place the saved chain first in AppKit networks so ChainController initializes on it', () => {
      const ordered = service.getOrderedAppKitNetworks(56);
      expect(Number(ordered[0].id)).toBe(56);
      expect(ordered.length).toBe(service.supportedChains.length);

      const orderedEth = service.getOrderedAppKitNetworks(1);
      expect(Number(orderedEth[0].id)).toBe(1);
    });
  });

  describe('signMessage, transfer and contract tx safety', () => {
    it('should sign message directly via EIP-1193 personal_sign with UTF-8 hex payload and active address', async () => {
      const mockRequest = vi.fn().mockImplementation(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_accounts') return ['0x7a52000000000000000000000000000000002222'];
        if (method === 'personal_sign') return '0xsigned_hex_result';
        return null;
      });
      const mockProvider = {
        request: mockRequest,
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      const sig = await service.signMessage('Hello Web3');

      expect(sig).toBe('0xsigned_hex_result');
      expect(mockRequest).toHaveBeenCalledWith({
        method: 'personal_sign',
        params: ['0x48656c6c6f2057656233', '0x7a52000000000000000000000000000000002222']
      });
    });

    it('should format user rejection error differently for sign vs tx context', () => {
      const rejectErr = { code: 4001, message: 'User rejected the request.' };
      const signMsg = service.formatWeb3Error(rejectErr, 'sign');
      const txMsg = service.formatWeb3Error(rejectErr, 'tx');

      expect(signMsg).not.toBe(txMsg);
    });

    it('should abort executeContractTx when ensureProviderChain fails instead of sending tx on wrong chain', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x61';
          if (method === 'wallet_switchEthereumChain') {
            const err: any = new Error('User rejected the request.');
            err.code = 4001;
            throw err;
          }
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      const txCallback = vi.fn().mockResolvedValue({ hash: '0xabc' });

      await expect(
        service.executeContractTx(txCallback, { chainId: 421614 })
      ).rejects.toThrow('User rejected the request.');

      expect(txCallback).not.toHaveBeenCalled();
    });

    it('should reject invalid recipient address or non-positive amount in sendNativeTransaction', async () => {
      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      await expect(
        service.sendNativeTransaction('not-an-address', '0.1', 97)
      ).rejects.toThrow('Invalid recipient address');

      await expect(
        service.sendNativeTransaction('0x7a52000000000000000000000000000000002222', '0', 97)
      ).rejects.toThrow('Transfer amount must be greater than 0');
    });

    it('should attach hex gas overrides in sendNativeTransaction when provided', async () => {
      const requestSpy = vi.fn().mockImplementation(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') return '0xtxhash123';
        return null;
      });
      const mockProvider = {
        request: requestSpy,
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      const res = await service.sendNativeTransaction(
        '0x7a52000000000000000000000000000000001111',
        '0.1',
        97,
        { gasPrice: BigInt('4500000000') }
      );

      expect(res.hash).toBe('0xtxhash123');
      expect(requestSpy).toHaveBeenCalledWith({
        method: 'eth_sendTransaction',
        params: [
          expect.objectContaining({
            gas: '0x5208',
            gasPrice: '0x10c388d00'
          })
        ]
      });
    });

    it('should notify onError when background transaction receipt has status 0 (reverted)', async () => {
      const mockProvider = {
        request: vi.fn().mockImplementation(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x61';
          return null;
        }),
        on: vi.fn()
      };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);
      vi.spyOn(service, 'updateBalanceAndNetwork').mockResolvedValue(undefined);
      vi.spyOn(service, 'getGasOverrides').mockResolvedValue({});

      const onSuccess = vi.fn();
      const onError = vi.fn();
      const mockTx = {
        hash: '0xreverted_hash',
        wait: vi.fn().mockResolvedValue({ status: 0 })
      };

      await service.executeContractTx(() => Promise.resolve(mockTx), {
        chainId: 97,
        onSuccess,
        onError
      });

      await new Promise(r => setTimeout(r, 20));

      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('should request wallet_requestPermissions and retry personal_sign when wallet returns 4100 unauthorized', async () => {
      let signAttempts = 0;
      const requestSpy = vi.fn().mockImplementation(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x66eee';
        if (method === 'eth_accounts') return ['0x7a52000000000000000000000000000000002222'];
        if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
        if (method === 'eth_requestAccounts') return ['0x7a52000000000000000000000000000000002222'];
        if (method === 'personal_sign') {
          signAttempts++;
          if (signAttempts === 1) {
            const err: any = new Error('The requested account and/or method has not been authorized by the user.');
            err.code = 4100;
            throw err;
          }
          return '0xreauthorized_sig';
        }
        return null;
      });
      const mockProvider = { request: requestSpy, on: vi.fn() };

      (service as any).modal = {
        getWalletProvider: () => mockProvider,
        switchNetwork: vi.fn().mockResolvedValue(undefined),
        close: vi.fn()
      };

      service.address.set('0x7a52000000000000000000000000000000002222');
      service.isConnected.set(true);

      const sig = await service.signMessage('Hello MetaMask');

      expect(sig).toBe('0xreauthorized_sig');
      expect(signAttempts).toBe(2);
      expect(requestSpy).toHaveBeenCalledWith({
        method: 'wallet_requestPermissions',
        params: [{ eth_accounts: {} }]
      });
    });
  });
});
