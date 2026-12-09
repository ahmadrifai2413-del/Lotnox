'use client';

import { SOLANA_DEVNET_CHAIN } from '@solana/wallet-standard-chains';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount, WalletWithFeatures } from '@wallet-standard/base';
import {
  StandardConnect, StandardDisconnect, StandardEvents,
  type StandardConnectFeature, type StandardDisconnectFeature, type StandardEventsFeature,
} from '@wallet-standard/features';
import { useCallback, useEffect, useRef, useState } from 'react';

type PhantomWallet = WalletWithFeatures<StandardConnectFeature & StandardEventsFeature & Partial<StandardDisconnectFeature>>;
type Connection = { wallet: PhantomWallet; unsubscribe?: () => void };
type Account = { address: string; supportsDevnet: boolean };
type InjectedPhantom = {
  isPhantom: true;
  connect(options: { onlyIfTrusted: true }): Promise<unknown>;
};

const reconnectPreference = 'lotnox:phantom:reconnect';

function getInjectedPhantom() {
  const provider = (window as Window & { phantom?: { solana?: InjectedPhantom } }).phantom?.solana;
  return provider?.isPhantom === true && typeof provider.connect === 'function' ? provider : undefined;
}

function canReconnect() {
  try {
    return window.localStorage.getItem(reconnectPreference) !== 'off';
  } catch {
    return false;
  }
}

function setReconnect(enabled: boolean) {
  try {
    if (enabled) window.localStorage.removeItem(reconnectPreference);
    else window.localStorage.setItem(reconnectPreference, 'off');
  } catch {
    // The current connection still works when browser storage is unavailable.
  }
}

async function restoreConnection(wallet: PhantomWallet): Promise<readonly WalletAccount[]> {
  const provider = getInjectedPhantom();
  if (wallet.accounts.length || !provider) return wallet.accounts;

  let timeout: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  const publishedAccounts = new Promise<readonly WalletAccount[]>((resolve) => {
    unsubscribe = wallet.features[StandardEvents].on('change', ({ accounts }) => {
      if (accounts?.length) resolve(accounts);
    });
  });

  try {
    return await Promise.race([
      provider.connect({ onlyIfTrusted: true }).then(() => wallet.accounts.length ? wallet.accounts : publishedAccounts),
      new Promise<readonly WalletAccount[]>((resolve) => {
        timeout = setTimeout(() => resolve([]), 3000);
      }),
    ]);
  } finally {
    unsubscribe?.();
    clearTimeout(timeout);
  }
}

function supportsConnection(wallet: Wallet): wallet is PhantomWallet {
  const features = wallet.features as Partial<PhantomWallet['features']>;
  return typeof features[StandardConnect]?.connect === 'function' && typeof features[StandardEvents]?.on === 'function';
}

function readAccount(accounts: readonly WalletAccount[], chains: Wallet['chains']): Account | null {
  const account = accounts.find(({ address, publicKey, chains: accountChains }) =>
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) && publicKey.length === 32 &&
    accountChains.some((chain) => chain.startsWith('solana:')));
  if (!account) return null;
  return {
    address: account.address,
    supportsDevnet: chains.includes(SOLANA_DEVNET_CHAIN) && account.chains.includes(SOLANA_DEVNET_CHAIN),
  };
}

export function usePhantom() {
  const [wallet, setWallet] = useState<Wallet | null>();
  const [account, setAccount] = useState<Account | null>(null);
  const [pending, setPending] = useState<'connecting' | 'reconnecting' | 'disconnecting' | null>(null);
  const [error, setError] = useState('');
  const connection = useRef<Connection | null>(null);

  const startConnection = useCallback(async (wallet: PhantomWallet, restoring: boolean) => {
    if (connection.current) return;
    const current: Connection = { wallet };
    connection.current = current;
    setPending(restoring ? 'reconnecting' : 'connecting');
    setError('');

    try {
      const accounts = restoring ? await restoreConnection(wallet) : (await wallet.features[StandardConnect].connect()).accounts;
      if (current !== connection.current) return;
      const initialAccount = readAccount(accounts, wallet.chains);
      if (!initialAccount) {
        connection.current = null;
        if (!restoring) setError('Select a Solana account in Phantom and try again.');
        return;
      }

      current.unsubscribe = wallet.features[StandardEvents].on('change', (event) => {
        if (current !== connection.current || (!event.accounts && !event.chains)) return;
        const next = readAccount(event.accounts ?? wallet.accounts, event.chains ?? wallet.chains);
        if (!next) {
          connection.current = null;
          current.unsubscribe?.();
          setError('Phantom disconnected. Connect again to continue.');
        }
        setAccount(next);
      });
      setAccount(initialAccount);
      if (!restoring) setReconnect(true);
    } catch (cause) {
      if (current !== connection.current) return;
      connection.current = null;
      if (!restoring) {
        const rejected = typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 4001;
        setError(rejected ? 'Connection canceled in Phantom. Try again.' : 'Could not connect to Phantom. Try again.');
      }
    } finally {
      if (!connection.current || current === connection.current) setPending(null);
    }
  }, []);

  useEffect(() => {
    const registry = getWallets();
    const attempted = new WeakSet<PhantomWallet>();

    function syncWallet() {
      const available = registry.get();
      const current = connection.current;
      if (current && !available.includes(current.wallet)) {
        connection.current = null;
        current.unsubscribe?.();
        setAccount(null);
        setPending(null);
        setError('Phantom disconnected. Connect again to continue.');
      }
      const wallets = available.filter((candidate) => candidate.name === 'Phantom');
      const compatibleWallet = wallets.find(supportsConnection);
      setWallet(compatibleWallet ?? wallets[0] ?? null);

      if (compatibleWallet && !connection.current && !attempted.has(compatibleWallet) && canReconnect()) {
        attempted.add(compatibleWallet);
        void startConnection(compatibleWallet, true);
      }
    }

    const offRegister = registry.on('register', syncWallet);
    const offUnregister = registry.on('unregister', syncWallet);
    syncWallet();
    return () => {
      offRegister();
      offUnregister();
      const current = connection.current;
      connection.current = null;
      current?.unsubscribe?.();
    };
  }, [startConnection]);

  function connect() {
    if (wallet && supportsConnection(wallet)) void startConnection(wallet, false);
  }

  async function disconnect() {
    const current = connection.current;
    if (!current || pending) return;
    setReconnect(false);
    connection.current = null;
    current.unsubscribe?.();
    setAccount(null);
    setPending('disconnecting');
    setError('');
    try {
      await current.wallet.features[StandardDisconnect]?.disconnect();
    } catch {
      setError('Lotnox cleared the account. Manage site access in Phantom if needed.');
    } finally {
      setPending(null);
    }
  }

  return { wallet, account, pending, error, compatible: !!wallet && supportsConnection(wallet), connect, disconnect };
}
