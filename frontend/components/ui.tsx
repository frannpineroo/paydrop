"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { statusText, type Status } from "@/lib/model";

export function Badge({
  status,
  children,
}: {
  status?: Status | "waiting" | "closed";
  children?: ReactNode;
}) {
  return (
    <span className={`badge badge-${status ?? "neutral"}`}>
      <span className="status-dot" />
      {children ??
        (status && status in statusText
          ? statusText[status as Status]
          : status === "waiting"
            ? "Por aceptar"
            : "Cerrado")}
    </span>
  );
}
export function Notice({
  children,
  kind = "info",
}: {
  children: ReactNode;
  kind?: "info" | "warning" | "success";
}) {
  return (
    <div
      className={`notice notice-${kind}`}
      role={kind === "warning" ? "alert" : "status"}
    >
      <Icon name={kind === "success" ? "check" : "info"} />
      <div>{children}</div>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <h2 id="modal-title">{title}</h2>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Cerrar"
        >
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Empty({
  title,
  children,
  icon = "file",
}: {
  title: string;
  children: ReactNode;
  icon?: "file" | "search" | "scale";
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={30} />
      </span>
      <h2>{title}</h2>
      <div>{children}</div>
    </div>
  );
}
export function CopyButton({
  value,
  label = "Copiar link",
}: {
  value: string;
  label?: string;
}) {
  const [status, setStatus] = useState("");
  useEffect(() => setStatus(""), [value]);
  return (
    <button
      type="button"
      className="button button-secondary"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setStatus("Copiado");
        } catch {
          setStatus("Seleccioná y copiá el link");
        }
      }}
    >
      <Icon name="copy" size={17} />
      {status || label}
    </button>
  );
}
export function SafeProof({ proof }: { proof: string }) {
  let safe = false;
  try {
    safe = ["https:", "http:"].includes(new URL(proof).protocol);
  } catch {
    /* A description is valid delivery evidence too. */
  }
  return safe ? (
    <a
      className="text-link"
      href={proof}
      target="_blank"
      rel="noopener noreferrer"
    >
      Ver entrega <Icon name="external" size={14} />
    </a>
  ) : (
    <p className="evidence">{proof}</p>
  );
}
