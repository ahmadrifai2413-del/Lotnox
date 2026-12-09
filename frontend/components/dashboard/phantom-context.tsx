'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { usePhantom } from '../../lib/wallet/use-phantom';
const Context = createContext<ReturnType<typeof usePhantom> | null>(null);
export function PhantomProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={usePhantom()}>{children}</Context.Provider>;
}
export function useDashboardWallet() {
  const value = useContext(Context);
  if (!value) throw Error('Phantom provider missing');
  return value;
}
