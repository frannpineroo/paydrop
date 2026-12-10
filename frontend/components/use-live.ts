"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PaydropConfig } from "paydrop-offchain";
import type {
  BrowserSigner,
  LiveSession,
  PublicConfig,
  ResolutionPreview,
} from "@/lib/live";
import {
  errorMessage,
  type Action,
  type Contract,
  type Proposal,
  type Role,
} from "@/lib/model";

export function useLive(
  enabled: boolean,
  wallet: BrowserSigner,
  address: string,
  config?: PublicConfig,
) {
  const [session, setSession] = useState<LiveSession>();
  const sessionRef = useRef<LiveSession | undefined>(undefined);
  const [contracts, setContracts] = useState<Contract[]>([]),
    [settings, setSettings] = useState<PaydropConfig>();
  const [arbiter, setArbiter] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false);
  const [progress, setProgress] = useState(""),
    [resolution, setResolution] = useState<ResolutionPreview>();
  const [pendingTokens, setPendingTokens] = useState<string[]>([]);
  const pendingRefs = useRef(new Map<string, string | undefined>());
  const watched = useRef(new Set<string>()),
    refreshing = useRef(false);
  const storageKey = `paydrop.tokens.${config?.deployment?.escrowPolicyId}.${address}`;
  const remember = useCallback(
    (token: string) => {
      watched.current.add(token);
      try {
        localStorage.setItem(storageKey, JSON.stringify([...watched.current]));
      } catch {
        /* still works in memory */
      }
    },
    [storageKey],
  );
  const refresh = useCallback(async () => {
    const active = sessionRef.current;
    if (!active || refreshing.current) return;
    refreshing.current = true;
    try {
      const state = await active.list();
      const known = new Set(state.contracts.map((c) => c.token));
      const extra = await Promise.all(
        [...watched.current]
          .filter((t) => !known.has(t))
          .map((t) => active.find(t)),
      );
      if (sessionRef.current !== active) return;
      const all = [
        ...state.contracts,
        ...extra.filter((c): c is Contract => Boolean(c)),
      ];
      setContracts(all);
      setSettings(state.settings);
      setArbiter(state.arbiter);
      setError("");
      setPendingTokens((tokens) =>
        tokens.filter((token) => {
          const c = all.find((c) => c.token === token),
            previous = pendingRefs.current.get(token);
          const confirmed =
            c &&
            (previous === undefined ||
              c.closed ||
              `${c.ref?.txHash}#${c.ref?.outputIndex}` !== previous);
          if (confirmed) pendingRefs.current.delete(token);
          return !confirmed;
        }),
      );
    } catch (e) {
      if (sessionRef.current === active) setError(errorMessage(e));
    } finally {
      refreshing.current = false;
      if (sessionRef.current === active) setLoading(false);
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    sessionRef.current = undefined;
    setSession(undefined);
    setContracts([]);
    setSettings(undefined);
    setArbiter(false);
    setResolution(undefined);
    setProgress("");
    setError("");
    setPendingTokens([]);
    watched.current = new Set();
    pendingRefs.current.clear();
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem(storageKey) ?? "[]",
      );
      if (Array.isArray(saved))
        watched.current = new Set(
          saved.filter(
            (x): x is string =>
              typeof x === "string" && /^[a-f0-9]{64}$/.test(x),
          ),
        );
    } catch {
      /* no saved contracts */
    }
    if (!enabled || !config?.transactionsEnabled || !address) {
      setLoading(false);
      return;
    }
    setLoading(true);
    import("@/lib/live")
      .then(({ connectLive }) => connectLive(wallet, address, config))
      .then((active) => {
        if (cancelled) return;
        sessionRef.current = active;
        setSession(active);
        void refresh();
      })
      .catch((e) => {
        if (!cancelled) {
          setError(errorMessage(e));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      sessionRef.current = undefined;
    };
  }, [enabled, wallet, address, config, refresh, storageKey]);
  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => void refresh(), 20_000);
    return () => window.clearInterval(timer);
  }, [session, refresh]);
  const watch = useCallback(
    (token: string) => {
      if (!/^[a-f0-9]{64}$/.test(token)) return;
      remember(token);
      void refresh();
    },
    [remember, refresh],
  );
  async function run<T>(
    operation: (
      active: LiveSession,
      report: (message: string) => void,
    ) => Promise<T>,
  ) {
    const active = sessionRef.current;
    if (!active)
      throw new Error(
        config?.unavailable ||
          "Conectá tu wallet y esperá a que cargue la red.",
      );
    if (busyRef.current)
      throw new Error("Hay una operación en curso. Esperá a que termine.");
    busyRef.current = true;
    setBusy(true);
    setProgress("Preparando la operación…");
    setError("");
    try {
      return await operation(active, (message) => {
        if (sessionRef.current === active) setProgress(message);
      });
    } catch (e) {
      if (sessionRef.current === active) setError(errorMessage(e));
      throw e;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return {
    key: session?.key,
    partyRole: (c: Contract): Role => session?.partyRole(c) ?? "visitor",
    contracts,
    settings,
    arbiter,
    loading,
    error,
    busy,
    progress,
    ready: Boolean(session),
    pendingTokens,
    refresh,
    watch,
    deposit: (p: Proposal) =>
      run(async (s, report) => {
        const token = await s.deposit(p, report);
        remember(token);
        pendingRefs.current.set(token, undefined);
        setPendingTokens((old) => [...new Set([...old, token])]);
        void refresh();
        return token;
      }),
    act: (token: string, action: Action, index?: number, note = "") =>
      run(async (s, report) => {
        const { hash, ref } = await s.act(token, action, index, note, report);
        remember(token);
        pendingRefs.current.set(token, `${ref.txHash}#${ref.outputIndex}`);
        setPendingTokens((old) => [...new Set([...old, token])]);
        void refresh();
        return hash;
      }),
    resolution,
    prepareResolution: (
      token: string,
      index: number,
      percent: number,
      note: string,
      hashes: string[],
    ) =>
      run(async (s) => {
        const preview = await s.prepareResolution(
          token,
          index,
          percent,
          note,
          hashes,
        );
        setResolution(preview);
        setProgress(
          "Resolución construida. Revisá el reparto antes de firmar.",
        );
      }),
    importResolution: (value: string) =>
      run(async (s) => {
        setResolution(await s.importResolution(value));
        setProgress(
          "Resolución importada y verificada contra el contrato actual.",
        );
      }),
    signResolution: () =>
      run(async (s) => {
        setResolution(await s.signResolution());
        setProgress(
          "Firma agregada. Exportá el paquete para el siguiente árbitro.",
        );
      }),
    submitResolution: () =>
      run(async (s, report) => {
        const hash = await s.submitResolution(report);
        void refresh();
        return hash;
      }),
    clearResolution: () => {
      sessionRef.current?.clearResolution();
      setResolution(undefined);
      setProgress("");
    },
  };
}
