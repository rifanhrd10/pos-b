"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Delete, Check } from "lucide-react";

interface PinPadProps {
  onSubmit: (pin: string) => void | Promise<void>;
  error?: string;
  loading?: boolean;
  minLength?: number;
  maxLength?: number;
}

export function PinPad({
  onSubmit,
  error,
  loading = false,
  minLength = 4,
  maxLength = 6,
}: PinPadProps) {
  const [pin, setPin] = useState("");
  const [shaking, setShaking] = useState(false);
  const wasLoadingRef = useRef(false);

  const resetOnError = useCallback(() => {
    setPin("");
    setShaking(true);
    return setTimeout(() => setShaking(false), 600);
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = resetOnError();
    return () => clearTimeout(t);
  }, [error, resetOnError]);

  // Also clear all digits if loading finishes while an identical error string remains
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    if (wasLoadingRef.current && !loading && error) {
      t = resetOnError();
    }
    wasLoadingRef.current = loading;
    return () => {
      if (t) clearTimeout(t);
    };
  }, [loading, error, resetOnError]);

  const handleSubmit = useCallback(() => {
    if (loading) return;
    if (pin.length >= minLength) {
      void onSubmit(pin);
    }
  }, [loading, minLength, onSubmit, pin]);

  const handleKey = useCallback(
    (key: string) => {
      if (loading) return;
      if (key === "backspace") {
        setPin((p) => p.slice(0, -1));
      } else if (key === "submit") {
        handleSubmit();
      } else if (pin.length < maxLength) {
        setPin((p) => p + key);
      }
    },
    [loading, handleSubmit, maxLength, pin.length]
  );

  // Allow desktop keyboard typing (0-9, Backspace, Enter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (loading) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleKey(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleKey("backspace");
      } else if (e.key === "Enter") {
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loading, handleKey, handleSubmit]);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "backspace", "0", "submit"];
  const canSubmit = pin.length >= minLength && !loading;

  return (
    <div className={`flex flex-col items-center gap-6 ${shaking ? "animate-shake" : ""}`}>
      {/* PIN dots (4-6 digits) */}
      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-3">
          {Array.from({ length: maxLength }).map((_, i) => (
            <div
              key={i}
              className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                i < pin.length
                  ? "bg-blue-500 scale-110"
                  : i < minLength
                    ? "border-2 border-slate-400"
                    : "border border-dashed border-slate-400/60"
              }`}
            />
          ))}
        </div>
        <span className="text-[11px] text-slate-400">
          {pin.length}/{maxLength} digit &bull; Tekan &#10003; atau Enter untuk masuk
        </span>
      </div>

      {/* Error message */}
      {error && <p className="text-rose-500 text-sm font-semibold">{error}</p>}

      {/* Keypad */}
      <div className="grid grid-cols-3 gap-3">
        {keys.map((key) => {
          const isSubmit = key === "submit";
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleKey(key)}
              disabled={loading || (isSubmit && pin.length < minLength)}
              className={`w-16 h-16 rounded-xl active:scale-95 transition-all duration-150 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isSubmit
                  ? canSubmit
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20"
                    : "bg-slate-700 text-slate-400"
                  : "bg-slate-700 hover:bg-slate-600 text-slate-50"
              }`}
            >
              {key === "backspace" ? (
                <Delete className="w-5 h-5 text-slate-300" />
              ) : isSubmit ? (
                <Check className="w-6 h-6" />
              ) : (
                <span className="text-2xl font-bold">{key}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
