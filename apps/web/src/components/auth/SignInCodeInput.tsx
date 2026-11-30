"use client";

import { useEffect, useRef, useState } from "react";

import { SignInFieldError } from "./SignInShell";

const LENGTH = 6;

type SignInCodeInputProps = {
  id: string;
  error?: string | null;
  name?: string;
  /** Called once when all six digits are present (type or paste). */
  onComplete?: (code: string) => void;
};

/** Six digit boxes. Typing advances; paste fills from the focused box. */
export function SignInCodeInput({ id, error, name = "token", onComplete }: SignInCodeInputProps) {
  const [digits, setDigits] = useState<string[]>(() => Array.from({ length: LENGTH }, () => ""));
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const onCompleteRef = useRef(onComplete);
  const submittedCode = useRef("");
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const code = digits.join("");
    if (code.length < LENGTH) {
      submittedCode.current = "";
      return;
    }
    if (submittedCode.current === code) return;
    submittedCode.current = code;
    onCompleteRef.current?.(code);
  }, [digits]);

  useEffect(() => {
    if (error) refs.current[0]?.focus();
  }, [error]);

  const focusAt = (index: number) => {
    const next = Math.max(0, Math.min(LENGTH - 1, index));
    refs.current[next]?.focus();
  };

  const apply = (raw: string, index: number) => {
    const chars = raw.replace(/\D/g, "");
    if (chars.length === 0) {
      setDigits((current) => {
        const next = [...current];
        next[index] = "";
        return next;
      });
      return;
    }
    setDigits((current) => {
      const next = [...current];
      const room = chars.slice(0, LENGTH - index);
      for (let offset = 0; offset < room.length; offset += 1) {
        next[index + offset] = room[offset] ?? "";
      }
      return next;
    });
    focusAt(index + chars.length >= LENGTH ? LENGTH - 1 : index + chars.length);
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Code from the email
      </label>
      <div className="flex justify-between gap-2" role="group" aria-label="6-digit code">
        {digits.map((digit, index) => (
          <input
            key={index}
            id={index === 0 ? id : undefined}
            ref={(element) => {
              refs.current[index] = element;
            }}
            value={digit}
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            aria-label={`Digit ${index + 1} of 6`}
            maxLength={index === 0 ? LENGTH : 1}
            className="h-12 w-11 rounded-[12px] border border-line-strong bg-paper text-center font-brand text-[22px] font-semibold text-ink outline-none focus:border-blue focus:shadow-focus min-[420px]:w-12"
            onChange={(event) => apply(event.target.value, index)}
            onKeyDown={(event) => {
              if (event.key === "Backspace" && digits[index] === "" && index > 0) {
                event.preventDefault();
                setDigits((current) => {
                  const next = [...current];
                  next[index - 1] = "";
                  return next;
                });
                focusAt(index - 1);
              }
              if (event.key === "ArrowLeft" && index > 0) focusAt(index - 1);
              if (event.key === "ArrowRight" && index < LENGTH - 1) focusAt(index + 1);
            }}
            onPaste={(event) => {
              event.preventDefault();
              apply(event.clipboardData.getData("text"), index);
            }}
          />
        ))}
      </div>
      <input type="hidden" name={name} value={digits.join("")} />
      {error ? <SignInFieldError message={error} /> : null}
    </div>
  );
}
