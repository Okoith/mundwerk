import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

const Context = createContext<(text: string) => void>(() => {});

/** A short confirmation that survives the change to another page. */
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string }>();
  const show = useCallback((text: string) => setToast({ text }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <Context value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[max(92px,calc(80px+env(safe-area-inset-bottom)))] px-seite">
        {toast && (
          <p className="mx-auto max-w-2xl rounded-knopf bg-braun px-4.5 py-3.5 text-center font-bold text-creme">{toast.text}</p>
        )}
      </div>
    </Context>
  );
}
