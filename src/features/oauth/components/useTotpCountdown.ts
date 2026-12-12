import { useEffect, useState } from 'react';

export type TotpView = { email: string; code: string; remaining: number } | null;

export function useTotpCountdown() {
  const [totp, setTotp] = useState<TotpView>(null);
  useEffect(() => {
    if (!totp || totp.remaining === 0) return;
    const timer = window.setTimeout(() => {
      setTotp((current) =>
        current ? { ...current, remaining: Math.max(0, current.remaining - 1) } : null
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [totp]);
  return [totp, setTotp] as const;
}
