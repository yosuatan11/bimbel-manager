"use client";
import { useActionState, useState, type ReactNode } from "react";
import { mutate } from "@/server/actions";
import { Check, Copy, LoaderCircle } from "lucide-react";
export function ActionForm({
  command,
  children,
  label = "Simpan",
  className = "",
  confirm,
}: {
  command: string;
  children: ReactNode;
  label?: string;
  className?: string;
  confirm?: string;
}) {
  const [state, action, pending] = useActionState(mutate, {
    ok: false,
    message: "",
  });
  const [copied, setCopied] = useState(false);
  return (
    <form
      data-command={command}
      action={action}
      className={`action-form ${className}`}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      <input type="hidden" name="command" value={command} />
      <fieldset disabled={pending}>
        {children}
        <button className="button primary" type="submit">
          {pending ? <LoaderCircle className="spin" size={17} /> : null}
          {pending ? "Menyimpan…" : label}
        </button>
      </fieldset>
      {state.message && (
        <div
          className={`notice ${state.ok ? "success" : "danger"}`}
          role="status"
        >
          {state.message}
        </div>
      )}
      {state.link && (
        <div className="share-result">
          <input
            aria-label="Tautan orang tua"
            readOnly
            value={
              typeof window !== "undefined"
                ? window.location.origin + state.link
                : state.link
            }
          />
          <button
            type="button"
            className="button secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  window.location.origin + state.link!,
                );
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}{" "}
            {copied ? "Tersalin" : "Salin tautan"}
          </button>
          <a href={state.link} target="_blank" rel="noreferrer">
            Buka halaman orang tua ↗
          </a>
        </div>
      )}
    </form>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
