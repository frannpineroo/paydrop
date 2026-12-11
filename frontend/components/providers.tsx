"use client";

import { MeshProvider, useWallet } from "@meshsdk/react";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { demoContracts, DEMO_CLIENT, DEMO_FREELANCER } from "@/lib/demo";
import {
  allowedActions,
  DAY,
  fee,
  type Action,
  type Contract,
  type Proposal,
  type Role,
} from "@/lib/model";
import { validateProposal } from "@/lib/proposal";
import type { PublicConfig } from "@/lib/live";
import { useLive } from "./use-live";

const STORAGE = "paydrop.demo.v1";
type AppState = {
  demo: boolean;
  setDemo: (value: boolean) => void;
  demoRole: Exclude<Role, "visitor">;
  setDemoRole: (role: Exclude<Role, "visitor">) => void;
  identity: string;
  contracts: Contract[];
  loaded: boolean;
  now: number;
  config?: PublicConfig;
  configError: boolean;
  deposit: (proposal: Proposal) => Promise<string>;
  act: (
    token: string,
    action: Action,
    index?: number,
    note?: string,
    percent?: number,
  ) => Promise<void>;
  roleFor: (contract: Contract) => Role;
  reset: () => void;
  live: ReturnType<typeof useLive>;
};
const Context = createContext<AppState | null>(null);
export function useApp() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("Falta AppProvider");
  return ctx;
}

function AppStateProvider({ children }: { children: ReactNode }) {
  const { connected, wallet, setPersist } = useWallet();
  const [changeAddress, setChangeAddress] = useState("");
  const [demo, setDemo] = useState(false);
  const [demoRole, setDemoRole] =
    useState<Exclude<Role, "visitor">>("freelancer");
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [config, setConfig] = useState<PublicConfig>();
  const [configError, setConfigError] = useState(false);
  const live = useLive(!demo && connected, wallet, changeAddress, config);
  useEffect(() => {
    let saved: Contract[] | undefined;
    try {
      const value = localStorage.getItem(STORAGE);
      if (value) {
        const parsed = JSON.parse(value);
        if (
          parsed.version === 1 &&
          Array.isArray(parsed.contracts) &&
          parsed.contracts.every((c: Contract) => {
            validateProposal(c);
            return (
              typeof c.token === "string" &&
              c.token.startsWith("demo-") &&
              typeof c.accepted === "boolean" &&
              typeof c.closed === "boolean" &&
              Number.isInteger(c.feeBps) &&
              Number.isInteger(c.disputeFeeBps) &&
              Number.isSafeInteger(c.disputeTimeout) &&
              Array.isArray(c.history) &&
              c.milestones.every((m) =>
                [
                  "Pending",
                  "Delivered",
                  "Disputed",
                  "Paid",
                  "Refunded",
                  "Resolved",
                ].includes(m.status),
              )
            );
          })
        )
          saved = parsed.contracts;
      }
    } catch {
      /* Invalid or unavailable local storage: start with a clean demo. */
    }
    setContracts(saved ?? demoContracts());
    setLoaded(true);
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (loaded)
      try {
        localStorage.setItem(
          STORAGE,
          JSON.stringify({ version: 1, contracts }),
        );
      } catch {
        /* Demo still works in memory. */
      }
  }, [contracts, loaded]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/config", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("config");
        setConfig(await r.json());
      })
      .catch((e) => {
        if (e.name !== "AbortError") setConfigError(true);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    // The change address is the canonical identity: Mesh's `address` is the
    // first unused address, which differs from it on multi-address wallets.
    setChangeAddress("");
    if (!connected || !wallet) return;
    let stale = false;
    wallet
      .getChangeAddressBech32()
      .then((a: string) => {
        if (!stale) setChangeAddress(a);
      })
      .catch(() => {
        if (!stale) setChangeAddress("");
      });
    return () => {
      stale = true;
    };
  }, [connected, wallet]);
  useEffect(() => {
    // Silently restore the last wallet (CIP-30 enable() of an already
    // authorized site does not prompt). disconnect() clears the stored wallet.
    setPersist(true);
  }, [setPersist]);
  useEffect(() => {
    if (connected) setDemo(false);
  }, [connected]);
  const identity = demo
    ? demoRole === "client"
      ? DEMO_CLIENT
      : demoRole === "freelancer"
        ? DEMO_FREELANCER
        : "demo:arbiter"
    : connected
      ? changeAddress
      : "";
  const roleFor = (c: Contract): Role =>
    demo
      ? demoRole
      : live.partyRole(c) !== "visitor"
        ? live.partyRole(c)
        : live.arbiter
          ? "arbiter"
          : "visitor";
  async function deposit(proposal: Proposal) {
    if (!demo) {
      validateProposal(proposal);
      return live.deposit(proposal);
    }
    validateProposal(proposal);
    if (proposal.milestones.some((m) => m.deadline <= Date.now()))
      throw new Error("Las fechas de entrega deben estar en el futuro.");
    const token = `demo-${crypto.randomUUID()}`;
    setContracts((previous) => [
      {
        ...proposal,
        token,
        accepted: false,
        closed: false,
        feeBps: 150,
        disputeFeeBps: 300,
        disputeTimeout: 14 * DAY,
        milestones: proposal.milestones.map((m) => ({
          ...m,
          status: "Pending",
        })),
        history: [
          {
            action: "Depósito simulado",
            time: Date.now(),
            note: "Esperando la aceptación del freelancer.",
          },
        ],
      },
      ...previous,
    ]);
    return token;
  }
  async function act(
    token: string,
    action: Action,
    index?: number,
    note = "",
    percent = 50,
  ) {
    if (!demo) {
      await live.act(token, action, index, note);
      return;
    }
    const original = contracts.find((c) => c.token === token);
    if (!original) throw new Error("No se encontró el contrato.");
    if (
      !allowedActions(
        original,
        index === undefined ? undefined : original.milestones[index],
        roleFor(original),
        Date.now(),
      ).includes(action)
    )
      throw new Error(
        "Esta acción no está disponible para tu rol o para este estado.",
      );
    if (["Deliver", "Dispute", "Resolve"].includes(action) && !note.trim())
      throw new Error("Agregá una prueba o justificación antes de continuar.");
    if (!Number.isInteger(percent) || percent < 0 || percent > 100)
      throw new Error("Reparto inválido.");
    setContracts((previous) =>
      previous.map((c) => {
        if (c.token !== token) return c;
        const next = structuredClone(c),
          time = Date.now();
        if (action === "Accept") next.accepted = true;
        if (action === "Withdraw") {
          next.closed = true;
          next.milestones.forEach((m) => (m.status = "Refunded"));
        }
        if (action === "Close") next.closed = true;
        const m = index === undefined ? undefined : next.milestones[index];
        if (m) {
          const amount = BigInt(m.amount);
          if (action === "Deliver") {
            m.status = "Delivered";
            m.at = time;
            m.proof = note;
          }
          if (action === "Dispute") {
            m.status = "Disputed";
            m.at = time;
            m.reason = note;
          }
          if (action === "Approve" || action === "ClaimTimeout") {
            m.status = "Paid";
            m.freelancerPayout = (amount - fee(amount, c.feeBps)).toString();
          }
          if (action === "Refund") m.status = "Refunded";
          if (action === "Resolve" || action === "DisputeTimeout") {
            const part =
              action === "Resolve"
                ? ((amount - fee(amount, c.disputeFeeBps)) * BigInt(percent)) /
                  100n
                : amount / 2n;
            m.status = "Resolved";
            m.freelancerPayout = (part - fee(part, c.feeBps)).toString();
          }
        }
        next.history.unshift({
          action,
          time,
          note:
            note ||
            "Estado actualizado en la demo. No se enviaron transacciones.",
        });
        return next;
      }),
    );
  }
  return (
    <Context.Provider
      value={{
        demo,
        setDemo,
        demoRole,
        setDemoRole,
        identity,
        contracts: demo ? contracts : live.contracts,
        loaded: demo
          ? loaded
          : (Boolean(config) || configError) && !live.loading,
        now,
        config,
        configError,
        deposit,
        act,
        roleFor,
        reset: () => setContracts(demoContracts()),
        live,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function Providers({ children }: { children: ReactNode }) {
  return (
    <MeshProvider>
      <AppStateProvider>{children}</AppStateProvider>
    </MeshProvider>
  );
}
