"use client";
import Link from "next/link";
import { Icon } from "./icons";
import { Badge } from "./ui";
import { FINAL, money, total, type Contract } from "@/lib/model";

export function ContractCard({ contract: c }: { contract: Contract }) {
  const completed = c.milestones.filter((m) => FINAL.includes(m.status)).length;
  const status = c.closed
    ? "closed"
    : !c.accepted
      ? "waiting"
      : c.milestones.some((m) => m.status === "Disputed")
        ? "Disputed"
        : c.milestones.some((m) => m.status === "Delivered")
          ? "Delivered"
          : "Pending";
  const initials = c.title
    .split("·")
    .at(-1)
    ?.trim()
    .split(" ")
    .slice(0, 2)
    .map((x) => x[0])
    .join("");
  return (
    <Link href={`/c/${c.token}`} className="contract-card">
      <div className="contract-card-top">
        <span className={`project-avatar avatar-${c.title.length % 3}`}>
          {initials}
        </span>
        <Badge status={status} />
      </div>
      <h3>{c.title.split("·")[0].trim()}</h3>
      <p className="project-client">
        {c.title.includes("·")
          ? c.title.split("·")[1].trim()
          : "Acuerdo por hitos"}
      </p>
      <div className="contract-amount">
        {money(total(c), c.asset.decimals)} <span>{c.currency}</span>
      </div>
      <div
        className="milestone-track"
        aria-label={`${completed} de ${c.milestones.length} hitos terminados`}
      >
        {c.milestones.map((m, i) => (
          <span
            key={i}
            className={`track-${m.status}`}
            title={`${m.title}: ${m.status}`}
          />
        ))}
      </div>
      <div className="card-bottom">
        <span>
          {completed} de {c.milestones.length} hitos completados
        </span>
        <span className="card-arrow">
          <Icon name="arrow" size={18} />
        </span>
      </div>
    </Link>
  );
}
