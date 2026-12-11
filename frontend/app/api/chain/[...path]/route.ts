import { connection } from "@/lib/server-config";

export const dynamic = "force-dynamic";
const readable =
  /^(genesis|epochs\/latest(?:\/parameters)?|blocks\/latest|addresses\/addr[\w]+(?:\/(?:utxos|transactions|extended)(?:\/[a-f0-9]+)?)?|txs\/[a-f0-9]{64}(?:\/(?:utxos|metadata))?|assets\/[a-f0-9]+(?:\/(?:addresses|transactions))?|scripts\/[a-f0-9]{56}(?:\/(?:cbor|json))?)$/;
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const route = path.join("/");
  if (!readable.test(route))
    return Response.json({ error: "Consulta no admitida." }, { status: 400 });
  const params = new URL(request.url).searchParams;
  const query = new URLSearchParams();
  for (const key of ["page", "count", "order", "from", "to"]) {
    const value = params.get(key);
    if (value && /^(?:\d{1,10}(?::\d{1,6})?|asc|desc)$/.test(value))
      query.set(key, value);
  }
  try {
    const { upstream } = await connection();
    if (!upstream)
      return Response.json(
        { error: "Proveedor sin configurar. Podés usar el modo demo." },
        { status: 503 },
      );
    const response = await fetch(
      `${upstream.replace(/\/$/, "")}/${route}?${query}`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      },
    );
    // Never forward upstream errors/headers: Demeter URLs contain credentials.
    if (!response.ok)
      return Response.json(
        { error: "La consulta de red no se pudo completar." },
        { status: response.status === 404 ? 404 : 502 },
      );
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "El proveedor de red no responde. Intentá nuevamente." },
      { status: 502 },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    return Response.json({ error: "Origen no admitido." }, { status: 403 });
  const { path } = await context.params;
  const route = path.join("/");
  if (
    !["tx/submit", "utils/txs/evaluate", "utils/txs/evaluate/utxos"].includes(
      route,
    )
  )
    return Response.json({ error: "Operación no admitida." }, { status: 400 });
  const body = await request.arrayBuffer();
  if (body.byteLength > 256_000)
    return Response.json(
      { error: "Transacción demasiado grande." },
      { status: 413 },
    );
  try {
    const { upstream } = await connection();
    if (!upstream)
      return Response.json(
        { error: "Proveedor sin configurar." },
        { status: 503 },
      );
    const contentType =
      request.headers.get("content-type") ?? "application/cbor";
    if (!/^(application\/cbor|application\/json)(;.*)?$/.test(contentType))
      return Response.json({ error: "Formato no admitido." }, { status: 415 });
    const response = await fetch(`${upstream.replace(/\/$/, "")}/${route}`, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      // Server log only: the upstream body explains the rejection (never
      // forwarded to the browser, the upstream URL holds credentials).
      console.error(
        `[chain] POST ${route} rejected (${response.status}):`,
        (await response.text().catch(() => "")).slice(0, 2000),
      );
      return Response.json(
        {
          error:
            route === "tx/submit"
              ? "La red rechazó el envío. Verificá la transacción antes de volver a intentar."
              : "No se pudo evaluar la transacción.",
        },
        { status: 502 },
      );
    }
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      {
        error:
          "No pudimos confirmar la respuesta de la red. Revisá el hash antes de volver a enviar.",
      },
      { status: 502 },
    );
  }
}
