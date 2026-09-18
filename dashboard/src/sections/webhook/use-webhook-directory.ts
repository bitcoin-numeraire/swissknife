import type { Wallet } from 'src/lib/swissknife';

import { useMemo } from 'react';

import { compactId } from 'src/utils/format-string';

import { Permission } from 'src/lib/swissknife';
import { useListWallets } from 'src/actions/wallet';
import { useListAccounts } from 'src/actions/account';
import { useAccountContext } from 'src/contexts/account';

import { useAuthContext } from 'src/auth/hooks';
import { hasAllPermissions } from 'src/auth/permissions';

export function walletLabel(wallet: Wallet) {
  const name = wallet.label || wallet.asset?.name || wallet.asset?.display_ticker;
  return name ? [name, wallet.asset?.network].filter(Boolean).join(' · ') : compactId(wallet.id);
}

export function useWebhookDirectory(isAdmin: boolean) {
  const { user } = useAuthContext();
  const { account, wallets: ownWallets } = useAccountContext();
  const canReadAccounts =
    isAdmin && hasAllPermissions([Permission.READ_ACCOUNT], user?.permissions);
  const canReadWallets = isAdmin && hasAllPermissions([Permission.READ_WALLET], user?.permissions);
  const { accounts, accountsError, accountsLoading } = useListAccounts(canReadAccounts);
  // The account directory already includes each owner's wallets and their assets.
  const { wallets, walletsError, walletsLoading } = useListWallets(
    canReadWallets && (!canReadAccounts || !!accountsError)
  );
  const directory = useMemo(() => {
    const owners = accounts ?? (account ? [account] : []);
    const availableWallets = wallets ?? accounts?.flatMap((owner) => owner.wallets) ?? ownWallets;
    const names = new Map(
      owners.map((owner) => [
        owner.id,
        owner.display_name ||
          (owner.identity?.subject ? compactId(owner.identity.subject) : compactId(owner.id)),
      ])
    );
    const labels = new Map(availableWallets.map((wallet) => [wallet.id, walletLabel(wallet)]));
    return {
      wallets: availableWallets,
      accountName: (id: string) => names.get(id) || compactId(id),
      walletName: (id: string) => labels.get(id) || compactId(id),
    };
  }, [account, accounts, ownWallets, wallets]);

  return {
    ...directory,
    canReadAccounts,
    canReadWallets,
    walletsLoading: accountsLoading || walletsLoading,
    walletsError,
  };
}
