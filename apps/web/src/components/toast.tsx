"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import styles from "./toast.module.css";

/** Error and info messages (FR-025): the envelope `message`, never raw JSON. */

export type ToastKind = "error" | "info";

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

type ShowToast = (message: string, kind?: ToastKind) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

const TOAST_MS = 6000;

export function ToastProvider({ children }: { children: ReactNode }): ReactNode {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback<ShowToast>((message, kind = "error") => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, kind, message }]);
    setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, TOAST_MS);
  }, []);
  const value = useMemo(() => show, [show]);
  return (
    <ToastContext value={value}>
      {children}
      <div className={styles.region} aria-live="polite">
        {items.map((item) => (
          <div
            key={item.id}
            className={item.kind === "error" ? styles.error : styles.info}
            data-testid="toast"
            role={item.kind === "error" ? "alert" : "status"}
          >
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext>
  );
}

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
