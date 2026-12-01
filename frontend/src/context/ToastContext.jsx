import { createContext, useCallback, useContext, useRef, useState } from 'react';

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef();

  const show = useCallback((message, isError = false) => {
    setToast({ message, isError });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite"
        className={`pointer-events-none fixed bottom-5 right-5 z-50 max-w-[calc(100vw-40px)] rounded-lg px-4 py-3 text-white shadow-lg transition
          ${toast ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'} ${toast?.isError ? 'bg-red-600' : 'bg-navy-900'}`}>
        {toast?.message}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
