"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { decodeProposal, encodeProposal } from "@/lib/proposal";
import { errorMessage } from "@/lib/model";
import { Icon } from "./icons";
import { Modal, Notice } from "./ui";

export function OpenProposalButton({
  className = "button button-secondary",
}: {
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false),
    [value, setValue] = useState(""),
    [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        <Icon name="link" size={18} />
        Abrir propuesta
      </button>
      {open && (
        <Modal title="Revisá una propuesta" onClose={() => setOpen(false)}>
          <p className="muted">
            Pegá el link que te compartió el freelancer. Podés revisar los
            términos antes de conectar tu wallet.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setError("");
              try {
                const url = new URL(value.trim(), window.location.origin);
                if (url.pathname !== "/p")
                  throw new Error(
                    "Usá un link de propuesta de Paydrop, terminado en /p#…",
                  );
                const proposal = decodeProposal(url.hash.slice(1));
                setOpen(false);
                router.push(`/p#${encodeProposal(proposal)}`);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            <label>
              Link de la propuesta
              <textarea
                autoFocus
                required
                maxLength={33000}
                rows={3}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="https://…/p#…"
              />
            </label>
            {error && <Notice kind="warning">{error}</Notice>}
            <div className="modal-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={() => setOpen(false)}
              >
                Volver
              </button>
              <button className="button button-primary" type="submit">
                Revisar propuesta
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
