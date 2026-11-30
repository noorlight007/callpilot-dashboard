'use client';

import { createContext, useContext, type ReactNode } from 'react';

export type BusinessCallActivity = { active?: boolean; dialing?: boolean; incoming?: boolean } | null;
export function businessCallIsBusy(phone: BusinessCallActivity): boolean {
  return Boolean(phone?.active || phone?.dialing || phone?.incoming);
}
const BusinessCallActivityContext = createContext(false);

/** Presentation-only state; it cannot start, answer, end or modify a call. */
export function BusinessCallActivityProvider({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <BusinessCallActivityContext.Provider value={busy}>{children}</BusinessCallActivityContext.Provider>;
}
export const useBusinessCallActivity = () => useContext(BusinessCallActivityContext);
