import { type Contract, DAY } from "./model";

export const DEMO_FREELANCER = "demo:freelancer";
export const DEMO_CLIENT = "demo:client";
export function demoContracts(now = Date.now()): Contract[] {
  const common = {
    version: 1 as const,
    client: DEMO_CLIENT,
    freelancer: DEMO_FREELANCER,
    currency: "tUSD" as const,
    asset: { policy: "d".repeat(56), name: "74555344", decimals: 6 },
    reviewPeriod: 3 * DAY,
    accepted: true,
    closed: false,
    feeBps: 150,
    disputeFeeBps: 300,
    disputeTimeout: 14 * DAY,
  };
  return [
    {
      ...common,
      token: "demo-estudio-norte",
      title: "Identidad de marca · Estudio Norte",
      milestones: [
        {
          title: "Exploración y dirección",
          description:
            "Moodboard, referencias y dos rutas visuales para la marca.",
          amount: "450000000",
          deadline: now + DAY,
          status: "Paid",
          freelancerPayout: "443250000",
        },
        {
          title: "Sistema de identidad",
          description: "Logo, paleta, tipografía y aplicaciones principales.",
          amount: "750000000",
          deadline: now + 7 * DAY,
          status: "Delivered",
          at: now - DAY,
          proof: "https://www.figma.com/",
        },
        {
          title: "Entrega y brand book",
          description: "Archivos finales y guía de uso del sistema de marca.",
          amount: "300000000",
          deadline: now + 14 * DAY,
          status: "Pending",
        },
      ],
      history: [
        {
          action: "Entregado",
          time: now - DAY,
          note: "Sistema de identidad enviado a revisión.",
        },
        {
          action: "Pago liberado",
          time: now - 2 * DAY,
          note: "Exploración y dirección aprobada por el cliente.",
        },
        {
          action: "Contrato aceptado",
          time: now - 5 * DAY,
          note: "Ambas partes acordaron los términos.",
        },
        {
          action: "Depósito recibido",
          time: now - 6 * DAY,
          note: "1.500 tUSD protegidos en escrow.",
        },
      ],
    },
    {
      ...common,
      token: "demo-orbita",
      title: "Landing de producto · Órbita",
      accepted: false,
      milestones: [
        {
          title: "Diseño de la landing",
          description: "Diseño responsive en Figma.",
          amount: "500000000",
          deadline: now + 8 * DAY,
          status: "Pending",
        },
        {
          title: "Desarrollo y publicación",
          description: "Implementación, ajustes y entrega.",
          amount: "700000000",
          deadline: now + 16 * DAY,
          status: "Pending",
        },
      ],
      history: [
        {
          action: "Depósito recibido",
          time: now - DAY,
          note: "Pendiente de aceptación del freelancer.",
        },
      ],
    },
    {
      ...common,
      token: "demo-casa-botanica",
      title: "Tienda online · Casa Botánica",
      milestones: [
        {
          title: "Catálogo y checkout",
          description: "Catálogo con filtros y flujo de compra.",
          amount: "900000000",
          deadline: now + DAY,
          status: "Disputed",
          at: now - 2 * DAY,
          reason: "El checkout no incluye la integración de envíos acordada.",
        },
      ],
      history: [
        {
          action: "Disputa abierta",
          time: now - 2 * DAY,
          note: "El cliente solicitó revisión del alcance de checkout.",
        },
      ],
    },
  ];
}
