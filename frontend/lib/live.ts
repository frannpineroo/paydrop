import {
  customNetwork,
  deserializeAddress,
  serializeData,
  TxBuilder,
  type BuiltTx,
  type NetworkInput,
  type TxWallet,
} from "@meshsdk/core";
import {
  PaydropContract,
  decodeEscrowDatum,
  escrowActionToData,
  escrowDatumToData,
  payoutsFor,
  termsHash,
  type ContractView,
  type Deployment,
  type EscrowDatum,
  type HistoryEntry,
  type PaydropConfig,
  type Terms,
} from "paydrop-offchain";
import { PaydropProvider } from "./provider";
import {
  fee,
  type Action,
  type Contract,
  type Proposal,
  type Role,
} from "./model";

export type OutRef = { txHash: string; outputIndex: number };
type TxUtxosBody = {
  outputs?: { output_index: number; consumed_by_tx?: string | null }[];
};

/**
 * Inputs and collateral of a built tx that the chain already shows as spent.
 * A wallet that syncs late (Lace) can hand out such UTxOs; the node would then
 * reject the tx. One lookup per distinct producing tx; 404 (not indexed yet,
 * e.g. our own fresh change) and lookup failures count as "not consumed".
 */
export async function findConsumedInputs(
  built: {
    inputs: readonly OutRef[];
    collateral?: { inputs: readonly OutRef[] };
  },
  get: (path: string) => Promise<unknown>,
): Promise<OutRef[]> {
  const seen = new Map<string, OutRef>();
  for (const i of [...built.inputs, ...(built.collateral?.inputs ?? [])])
    seen.set(`${i.txHash}#${i.outputIndex}`, {
      txHash: i.txHash,
      outputIndex: i.outputIndex,
    });
  const refs = [...seen.values()];
  const hashes = [...new Set(refs.map((r) => r.txHash))];
  const spent = new Set<string>();
  await Promise.all(
    hashes.map(async (hash) => {
      let body: TxUtxosBody;
      try {
        body = (await get(`txs/${hash}/utxos`)) as TxUtxosBody;
      } catch {
        return;
      }
      for (const o of body?.outputs ?? [])
        if (o.consumed_by_tx) spent.add(`${hash}#${o.output_index}`);
    }),
  );
  return refs.filter((r) => spent.has(`${r.txHash}#${r.outputIndex}`));
}

const STALE_WAIT_MS = 5_000;
const STALE_MAX_MS = 90_000;
const STALE_MESSAGE =
  "Tu wallet no se sincronizó con la red. Abrí la extensión de la wallet para actualizarla y volvé a intentar.";

export type PublicConfig = {
  network: "preview" | "preprod" | "mainnet";
  local: boolean;
  providerReady: boolean;
  transactionsEnabled: boolean;
  deployment?: Deployment;
  unavailable: string;
};
export type BrowserSigner = TxWallet & {
  getNetworkId(): Promise<number>;
  getChangeAddressBech32(): Promise<string>;
  signTx(tx: string, partialSign: boolean): Promise<string>;
};
export type Resolution = {
  version: 1;
  network: string;
  policy: string;
  token: string;
  index: number;
  toFreelancer: string;
  note: string;
  tx: string;
};
export type ResolutionPreview = {
  package: Resolution;
  hash: string;
  missing: string[];
  signed: number;
  fee: string;
  outputs: { address: string; value: Record<string, string> }[];
  expires?: number;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((v) => typeof v === "string"))
    return value.join("");
  return "";
}
// fromCbor preserves typed metadatum nodes; local builds use plain JSON.
export function decodeTransactionMetadata(value: unknown): unknown {
  const node = record(value);
  if (node.type === "STRING" || node.type === "INT") return node.value;
  if (node.type === "LIST" && Array.isArray(node.value))
    return node.value.map(decodeTransactionMetadata);
  if (node.type === "MAP" && Array.isArray(node.value)) {
    return Object.fromEntries(
      node.value.map((pair) => {
        if (!Array.isArray(pair) || pair.length !== 2)
          throw new Error("Metadata de resolución inválida.");
        return [
          String(decodeTransactionMetadata(pair[0])),
          decodeTransactionMetadata(pair[1]),
        ];
      }),
    );
  }
  return value;
}
export function readTerms(history: HistoryEntry[]): Terms | undefined {
  const meta = record(history.find((h) => h.action === "Create")?.metadata);
  if (!Array.isArray(meta.milestones)) return;
  const title = text(meta.title);
  const milestones = meta.milestones.map((m) => {
    const row = record(m);
    return { title: text(row.title), description: text(row.description) };
  });
  if (!title || milestones.some((m) => !m.title)) return;
  return { title, milestones };
}
export function viewToContract(
  view: Pick<ContractView, "datum" | "tokenName" | "ref">,
  history: HistoryEntry[],
  deployment: Deployment,
): Contract {
  const d = view.datum,
    terms = readTerms(history);
  const verified = Boolean(
    terms &&
    terms.milestones.length === d.milestones.length &&
    termsHash(terms) === d.termsHash,
  );
  const ada = d.assetPolicy === "" && d.assetName === "";
  const testToken =
    d.assetPolicy === deployment.tUSDPolicy && d.assetName === "74555344";
  return {
    version: 1,
    title: verified ? terms!.title : `Contrato ${view.tokenName.slice(0, 8)}`,
    client: d.client,
    freelancer: d.freelancer,
    currency: ada ? "ADA" : testToken ? "tUSD" : "Token",
    asset: { policy: d.assetPolicy, name: d.assetName, decimals: ada ? 6 : 0 },
    reviewPeriod: Number(d.reviewPeriod),
    token: view.tokenName,
    accepted: d.accepted,
    closed: false,
    feeAddress: d.feeAddress,
    feeBps: Number(d.feeBps),
    disputeFeeBps: Number(d.disputeFeeBps),
    disputeTimeout: Number(d.disputeTimeout),
    ref: view.ref,
    termsHash: d.termsHash,
    termsVerified: verified,
    metadataWarning: verified
      ? undefined
      : "No pudimos verificar los términos contra su hash on-chain. La aceptación está bloqueada; las salidas del contrato siguen disponibles.",
    milestones: d.milestones.map((m, i) => {
      const delivery = [...history]
        .reverse()
        .find(
          (h) => h.action === "Deliver" && record(h.metadata).milestone === i,
        );
      const dispute = [...history]
        .reverse()
        .find(
          (h) => h.action === "Dispute" && record(h.metadata).milestone === i,
        );
      return {
        title: verified ? terms!.milestones[i].title : `Hito ${i + 1}`,
        description: verified
          ? terms!.milestones[i].description
          : "Términos no verificados",
        amount: m.amount.toString(),
        deadline: Number(m.deadline),
        status: m.status.kind,
        at: "at" in m.status ? Number(m.status.at) : undefined,
        proof: text(record(delivery?.metadata).proof),
        reason: text(record(dispute?.metadata).reason),
        freelancerPayout:
          m.status.kind === "Paid"
            ? (m.amount - fee(m.amount, Number(d.feeBps))).toString()
            : undefined,
      };
    }),
    history: [...history].reverse().map((h) => ({
      action: h.action,
      time: h.time,
      txHash: h.txHash,
      note:
        text(record(h.metadata).note) ||
        text(record(h.metadata).proof) ||
        text(record(h.metadata).reason) ||
        "Registrado en Cardano.",
    })),
  };
}
export function proposalMatchesDatum(p: Proposal, d: EscrowDatum): boolean {
  return (
    p.client === d.client &&
    p.freelancer === d.freelancer &&
    p.asset.policy === d.assetPolicy &&
    p.asset.name === d.assetName &&
    BigInt(p.reviewPeriod) === d.reviewPeriod &&
    termsHash({
      title: p.title,
      milestones: p.milestones.map((m) => ({
        title: m.title,
        description: m.description,
      })),
    }) === d.termsHash &&
    p.milestones.length === d.milestones.length &&
    p.milestones.every(
      (m, i) =>
        BigInt(m.amount) === d.milestones[i].amount &&
        BigInt(m.deadline) === d.milestones[i].deadline,
    )
  );
}

export async function connectLive(
  wallet: BrowserSigner,
  address: string,
  config: PublicConfig,
) {
  if (!config.transactionsEnabled || !config.deployment)
    throw new Error(config.unavailable || "Despliegue no disponible.");
  const provider = new PaydropProvider(window.location.origin);
  let network: NetworkInput = config.network;
  if (config.local) {
    const [genesis, block] = await Promise.all([
      provider.get("genesis").catch(() => ({})),
      provider.get("blocks/latest"),
    ]);
    if (
      !Number.isFinite(Number(block.time)) ||
      !Number.isFinite(Number(block.slot))
    )
      throw new Error("El devnet no informó su reloj.");
    const slotLengthMs =
      Number(genesis.slot_length) > 0
        ? Number(genesis.slot_length) * 1000
        : 1000;
    network = customNetwork({
      name: "devnet",
      magic: Number.isInteger(genesis.network_magic)
        ? genesis.network_magic
        : undefined,
      systemStart:
        Number(block.time) * 1000 - Number(block.slot) * slotLengthMs,
      slotLengthMs,
      epochLength: Number(genesis.epoch_length) || 432000,
    });
  }
  const deployment = config.deployment;
  const sdk = new PaydropContract({
    wallet,
    provider,
    network,
    settings: {
      policyId: deployment.settingsPolicy,
      tokenName: deployment.settingsTokenName,
      address: deployment.settingsAddress,
    },
  });
  if (
    sdk.scripts().policyId !== deployment.escrowPolicyId ||
    sdk.scripts().address !== deployment.escrowAddress
  )
    throw new Error("El script no coincide con el despliegue.");
  const builder = new TxBuilder({ network, provider });
  const signer = {
    signTx: (tx: string, partialSign = true) => wallet.signTx(tx, partialSign),
  };
  const key = deserializeAddress(address).pubKeyHash;
  async function checkWallet() {
    if (
      (await wallet.getNetworkId()) !== (config.network === "mainnet" ? 1 : 0)
    )
      throw new Error(`Cambiá la wallet a ${config.network}.`);
    if ((await wallet.getChangeAddressBech32()) !== address)
      throw new Error(
        "Cambió la cuenta de la wallet. Desconectá y volvé a conectar.",
      );
  }
  await checkWallet();
  let settings: PaydropConfig | undefined;
  function partyRole(c: Pick<Contract, "client" | "freelancer">): Role {
    try {
      if (deserializeAddress(c.client).pubKeyHash === key) return "client";
      if (deserializeAddress(c.freelancer).pubKeyHash === key)
        return "freelancer";
    } catch {
      /* Invalid parties are never treated as this wallet. */
    }
    return "visitor";
  }
  const views = new Map<string, ContractView>();
  async function read(view: ContractView) {
    views.set(view.tokenName, view);
    return viewToContract(
      view,
      await sdk.history(view.tokenName).catch(() => []),
      deployment,
    );
  }
  async function current(token: string) {
    const view = await sdk.find(token);
    if (!view)
      throw new Error(
        "El contrato cambió o ya está cerrado. Actualizá el estado antes de continuar.",
      );
    views.set(token, view);
    return view;
  }
  async function freshBuild(
    build: () => Promise<BuiltTx>,
    report: (message: string) => void,
  ) {
    const start = Date.now();
    let warned = false;
    for (;;) {
      const built = await build();
      const stale = await findConsumedInputs(built, (p) => provider.get(p));
      if (!stale.length) return built;
      if (Date.now() - start >= STALE_MAX_MS) throw new Error(STALE_MESSAGE);
      if (!warned) {
        warned = true;
        report(
          "Tu wallet todavía no registró tu última transacción. Esperando que se sincronice…",
        );
      }
      await new Promise((r) => setTimeout(r, STALE_WAIT_MS));
    }
  }
  async function assertFresh(built: BuiltTx) {
    if ((await findConsumedInputs(built, (p) => provider.get(p))).length)
      throw new Error(STALE_MESSAGE);
  }
  async function send(
    build: () => Promise<BuiltTx>,
    report: (message: string) => void,
  ) {
    const built = await freshBuild(build, report);
    await checkWallet();
    report("Confirmá la firma en tu wallet.");
    await built.sign({ signers: signer, partial: false });
    await checkWallet();
    report(`Enviando ${built.txHash}…`);
    try {
      await built.submit();
    } catch {
      throw new Error(
        `No pudimos confirmar el envío de ${built.txHash}. Revisá ese hash antes de volver a enviar.`,
      );
    }
    report(`Transacción enviada: ${built.txHash}. Esperando confirmación…`);
    // Confirmation is observed by later reads; never change on-chain state optimistically.
    return built.txHash;
  }
  async function list() {
    settings = await sdk
      .config()
      .then((s) => s.config)
      .catch(() => undefined);
    const arbiter = Boolean(key && settings?.arbiters.includes(key));
    const all = await sdk.listAll();
    const relevant = arbiter
      ? all
      : all.filter((view) => partyRole(view.datum) !== "visitor");
    return {
      contracts: await Promise.all(relevant.map(read)),
      settings,
      arbiter,
    };
  }
  async function find(token: string): Promise<Contract | undefined> {
    if (!/^[a-f0-9]{64}$/.test(token))
      throw new Error("Identificador de contrato inválido.");
    const view = await sdk.find(token);
    if (view) return read(view);
    // A newly submitted token may not be indexed yet; absence is not confirmation.
    const history = await sdk.history(token).catch(() => []);
    const last = history.at(-1);
    if (!last || !["Close", "Withdraw"].includes(last.action)) return;
    const tx = await provider.get(`txs/${last.txHash}/utxos`);
    const inputs = Array.isArray(tx.inputs)
      ? (tx.inputs as {
          address: string;
          tx_hash: string;
          output_index: number;
          inline_datum?: string;
          amount: { unit: string; quantity: string }[];
        }[])
      : [];
    const input = inputs.find(
      (i) =>
        i.address === deployment.escrowAddress &&
        i.amount.some(
          (a) =>
            a.unit === deployment.escrowPolicyId + token && a.quantity === "1",
        ),
    );
    if (!input) return;
    const cached = views.get(token);
    const previousDatum = input.inline_datum
      ? decodeEscrowDatum(
          input.inline_datum,
          config.network === "mainnet" ? 1 : 0,
        )
      : cached?.ref.txHash === input.tx_hash &&
          cached.ref.outputIndex === input.output_index
        ? cached.datum
        : undefined;
    if (!previousDatum) return;
    const c = viewToContract(
      {
        tokenName: token,
        ref: { txHash: input.tx_hash, outputIndex: input.output_index },
        datum: previousDatum,
      },
      history,
      deployment,
    );
    c.closed = true;
    if (last.action === "Withdraw")
      c.milestones.forEach((m) => (m.status = "Refunded"));
    return c;
  }
  async function deposit(p: Proposal, report: (message: string) => void) {
    await checkWallet();
    if (p.client !== address)
      throw new Error(
        "La wallet conectada debe ser la del cliente de la propuesta.",
      );
    if (
      p.freelancer === address ||
      !deserializeAddress(p.freelancer).pubKeyHash
    )
      throw new Error(
        "La wallet del freelancer debe ser distinta y tener una credencial de pago por clave.",
      );
    const ada =
      p.asset.policy === "" && p.asset.name === "" && p.asset.decimals === 6;
    const tusd =
      p.asset.policy === deployment.tUSDPolicy &&
      p.asset.name === "74555344" &&
      p.asset.decimals === 0;
    if (!ada && !tusd)
      throw new Error(
        "Usá ADA o el token tUSD desplegado (unidades enteras). Generá una propuesta actualizada.",
      );
    report("Construyendo el depósito con las comisiones de Settings…");
    let tokenName = "";
    const params = {
      freelancer: p.freelancer,
      asset: p.asset,
      reviewPeriod: BigInt(p.reviewPeriod),
      milestones: p.milestones.map((m) => ({
        amount: BigInt(m.amount),
        deadline: BigInt(m.deadline),
      })),
      terms: {
        title: p.title,
        milestones: p.milestones.map((m) => ({
          title: m.title,
          description: m.description,
        })),
      },
    };
    await send(async () => {
      const r = await sdk.create(params);
      tokenName = r.tokenName;
      return r.built;
    }, report);
    return tokenName;
  }
  async function act(
    token: string,
    action: Action,
    index: number | undefined,
    note: string,
    report: (message: string) => void,
  ) {
    await checkWallet();
    const view = await current(token),
      ref = view.ref;
    if (action === "Accept") {
      const c = await read(view);
      if (!c.termsVerified)
        throw new Error("No se pueden aceptar términos sin verificar su hash.");
    }
    const build = (): Promise<BuiltTx> => {
      switch (action) {
        case "Accept":
          return sdk.accept(ref);
        case "Withdraw":
          return sdk.withdraw(ref);
        case "Close":
          return sdk.close(ref);
        case "Deliver":
          return sdk.deliver(ref, index!, note);
        case "Approve":
          return sdk.approve(ref, index!);
        case "Dispute":
          return sdk.dispute(ref, index!, note);
        case "ClaimTimeout":
          return sdk.claimTimeout(ref, index!);
        case "Refund":
          return sdk.refund(ref, index!);
        case "DisputeTimeout":
          return sdk.disputeTimeout(ref, index!);
        default:
          throw new Error("Usá la vista de arbitraje para recoger firmas.");
      }
    };
    const hash = await send(build, report);
    return { hash, ref };
  }
  let resolution:
    | { built: BuiltTx; package: Resolution; builtHere: boolean }
    | undefined;
  function preview(): ResolutionPreview {
    if (!resolution)
      throw new Error("Primero construí o importá una resolución.");
    const { built, package: envelope } = resolution;
    return {
      package: { ...envelope, tx: built.partialTx },
      hash: built.txHash,
      missing: built.missing.map((k) => k.keyHash),
      signed: built.signers.keyHashes.length - built.missing.length,
      fee: built.fee.toString(),
      outputs: built.outputs.map((o) => ({
        address: o.address,
        value: Object.fromEntries(
          Object.entries(o.value).map(([unit, amount]) => [
            unit,
            amount.toString(),
          ]),
        ),
      })),
      expires: built.validity?.until,
    };
  }
  async function inspect(
    envelope: Resolution,
    built: BuiltTx,
    allowOwnFunding = false,
  ) {
    if (
      envelope.version !== 1 ||
      envelope.network !== deployment.network ||
      envelope.policy !== deployment.escrowPolicyId ||
      !/^[a-f0-9]{64}$/.test(envelope.token) ||
      !Number.isInteger(envelope.index) ||
      envelope.index < 0 ||
      !/^\d{1,30}$/.test(envelope.toFreelancer) ||
      typeof envelope.note !== "string" ||
      !envelope.note.trim() ||
      envelope.note.length > 2000
    )
      throw new Error("Paquete de resolución inválido o de otra red.");
    if (
      built.validity?.until !== undefined &&
      built.validity.until <= Date.now()
    )
      throw new Error(
        "La resolución venció. Descartá el paquete y construí una nueva.",
      );
    await checkWallet();
    const { config: panel, utxo: settingsUtxo } = await sdk.config();
    if (
      !built.referenceInputs.some(
        (r) =>
          r.txHash === settingsUtxo.input.txHash &&
          r.outputIndex === settingsUtxo.input.outputIndex,
      )
    )
      throw new Error("El paquete no referencia el Settings actual.");
    if (
      !key ||
      !panel.arbiters.includes(key) ||
      !built.signers.keyHashes.includes(key)
    )
      throw new Error(
        "Tu clave no está en el panel requerido por esta transacción.",
      );
    const view = await current(envelope.token),
      i = envelope.index,
      x = BigInt(envelope.toFreelancer);
    if (view.datum.milestones[i]?.status.kind !== "Disputed")
      throw new Error("El hito ya no está en disputa.");
    const scriptInputs = built.inputs.filter(
      (input) => input.address === deployment.escrowAddress,
    );
    if (
      scriptInputs.length !== 1 ||
      scriptInputs[0].txHash !== view.ref.txHash ||
      scriptInputs[0].outputIndex !== view.ref.outputIndex
    )
      throw new Error(
        "La resolución usa un estado desactualizado u otro contrato.",
      );
    const body = record(record(built.prototype).body);
    const permitted = new Set([
      "inputs",
      "outputs",
      "fee",
      "ttl",
      "validity_start_interval",
      "collateral",
      "collateral_return",
      "total_collateral",
      "required_signers",
      "reference_inputs",
      "script_data_hash",
      "auxiliary_data_hash",
      "network_id",
    ]);
    if (Object.keys(body).some((field) => !permitted.has(field)))
      throw new Error(
        "El paquete incluye operaciones ajenas a una resolución.",
      );
    if (
      !allowOwnFunding &&
      [...built.inputs, ...(built.collateral?.inputs ?? [])].some(
        (input) =>
          input.address !== deployment.escrowAddress &&
          deserializeAddress(input.address).pubKeyHash === key,
      )
    )
      throw new Error(
        "El paquete recibido gasta fondos de tu wallet. Firmalo desde la sesión donde construiste la resolución o pedí un paquete financiado por el primer árbitro.",
      );
    const requiredHashes = Array.isArray(body.required_signers)
      ? body.required_signers.filter((h): h is string => typeof h === "string")
      : [];
    const required = new Set(
      requiredHashes.filter((h) => panel.arbiters.includes(h)),
    );
    if (required.size < Number(panel.arbiterThreshold))
      throw new Error("La resolución no requiere el quórum actual.");
    const meta = decodeTransactionMetadata(
      record(record(record(built.prototype).auxiliary_data).metadata)["8463"],
    );
    if (
      record(meta).action !== "Resolve" ||
      Number(record(meta).milestone) !== i ||
      text(record(meta).note) !== envelope.note ||
      text(record(meta).token) !== envelope.token
    )
      throw new Error(
        "La justificación del paquete no coincide con la metadata de la transacción.",
      );
    const action = { kind: "Resolve" as const, i, toFreelancer: x };
    const expectedRedeemer = serializeData(escrowActionToData(action), "Mesh");
    if (
      built.redeemers.length !== 1 ||
      built.redeemers[0].data !== expectedRedeemer
    )
      throw new Error("El CBOR no contiene el reparto indicado.");
    const { paid, payouts } = payoutsFor(view.datum, action);
    const unit = view.datum.assetPolicy
      ? view.datum.assetPolicy + view.datum.assetName
      : "lovelace";
    const continuous = built.outputs.filter(
      (o) => o.address === deployment.escrowAddress,
    );
    const expected = {
      ...view.datum,
      milestones: view.datum.milestones.map((m, n) =>
        n === i ? { ...m, status: { kind: "Resolved" as const } } : m,
      ),
    };
    const out = continuous[0];
    if (
      continuous.length !== 1 ||
      out.datum?.type !== "inline" ||
      out.datum.data.content !==
        serializeData(escrowDatumToData(expected), "Mesh") ||
      out.value[deployment.escrowPolicyId + envelope.token] !== 1n
    )
      throw new Error("La salida continua no conserva el acuerdo.");
    const inputAmount = BigInt(
      view.value.find((a) => a.unit === unit)?.quantity ?? "0",
    );
    const inputAda = BigInt(
      view.value.find((a) => a.unit === "lovelace")?.quantity ?? "0",
    );
    if (
      (out.value[unit] ?? 0n) < inputAmount - paid ||
      (out.value.lovelace ?? 0n) < inputAda - (unit === "lovelace" ? paid : 0n)
    )
      throw new Error("La salida reduce fondos ajenos al reparto.");
    for (const payout of payouts) {
      const received = built.outputs
        .filter((o) => o.address === payout.address)
        .reduce((sum, o) => sum + (o.value[unit] ?? 0n), 0n);
      if (received < payout.qty)
        throw new Error("Los pagos del CBOR no coinciden con el reparto.");
    }
  }
  async function prepareResolution(
    token: string,
    index: number,
    percent: number,
    note: string,
    hashes: string[],
  ) {
    await checkWallet();
    const view = await current(token),
      amount = view.datum.milestones[index]?.amount;
    if (
      amount === undefined ||
      !Number.isInteger(percent) ||
      percent < 0 ||
      percent > 100
    )
      throw new Error("Reparto inválido.");
    const x =
      ((amount - fee(amount, Number(view.datum.disputeFeeBps))) *
        BigInt(percent)) /
      100n;
    const built = await sdk.resolveUnsigned(view.ref, index, x, note, hashes);
    const envelope: Resolution = {
      version: 1,
      network: deployment.network,
      policy: deployment.escrowPolicyId,
      token,
      index,
      toFreelancer: x.toString(),
      note,
      tx: built.tx,
    };
    await inspect(envelope, built, true);
    resolution = { built, package: envelope, builtHere: true };
    return preview();
  }
  async function importResolution(value: string) {
    if (value.length > 150_000)
      throw new Error("El paquete es demasiado grande.");
    const envelope = JSON.parse(value) as Resolution;
    if (
      typeof envelope.tx !== "string" ||
      !/^(?:[a-f0-9]{2})+$/i.test(envelope.tx)
    )
      throw new Error("El paquete no contiene CBOR válido.");
    const built = await builder.fromCbor(envelope.tx);
    if (resolution && resolution.built.txHash !== built.txHash)
      throw new Error(
        "El cuerpo cambió. Descartá la resolución actual antes de importar otra.",
      );
    await inspect(envelope, built, resolution?.builtHere ?? false);
    if (resolution) await resolution.built.addWitnesses(built.partialTx);
    else resolution = { built, package: envelope, builtHere: false };
    return preview();
  }
  async function signResolution() {
    if (!resolution) throw new Error("No hay resolución preparada.");
    await inspect(resolution.package, resolution.built, resolution.builtHere);
    await assertFresh(resolution.built);
    await resolution.built.sign({ signers: signer, partial: true });
    return preview();
  }
  async function submitResolution(report: (message: string) => void) {
    if (!resolution) throw new Error("No hay resolución preparada.");
    await inspect(resolution.package, resolution.built, resolution.builtHere);
    if (resolution.built.missing.length)
      throw new Error("Todavía faltan firmas.");
    await assertFresh(resolution.built);
    const hash = resolution.built.txHash;
    report(`Enviando resolución ${hash}…`);
    await resolution.built.submit();
    report(`Resolución enviada: ${hash}. Esperando confirmación…`);
    return hash;
  }
  return {
    key,
    partyRole,
    list,
    find,
    deposit,
    act,
    prepareResolution,
    importResolution,
    signResolution,
    submitResolution,
    clearResolution: () => {
      resolution = undefined;
    },
    checkWallet,
  };
}
export type LiveSession = Awaited<ReturnType<typeof connectLive>>;
