"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { PublicOccurrence } from "@/convex/occurrences";
import {
  AGENCIES,
  isAgencySlug,
  type AgencyInfo,
} from "@/convex/lib/categories";
import {
  WEEKLY_CAPACITY,
  describeWindow,
  planQueue,
  type QueueRow,
} from "@/convex/lib/forecast";
import { computePriority, type Priority } from "@/convex/lib/priority";
import { PICKUP_ITEM_LABEL } from "@/convex/lib/pickup";
import { formatAge, formatAppeal, formatDate, formatDays } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { AgencyContact } from "./AgencyContact";
import { OccurrenceRow } from "./OccurrenceRow";
import { buttonClass } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { Glyph } from "./ui/Glyph";
import { Card, Notice, Page } from "./ui/Page";
import { PriorityBadge } from "./ui/PriorityBadge";

const SORTS = {
  priority: "Prioridade",
  appeal: "Apelo",
  oldest: "Mais antigas",
} as const;
type Sort = keyof typeof SORTS;

type Queue = {
  occurrences: PublicOccurrence[];
  openCount: number;
  totalAppeal: number;
};

export function AgencyQueue({ slug }: { slug: string }) {
  const queue = useQuery(api.occurrences.listByAgency, { slug });
  const now = useNow();

  if (!isAgencySlug(slug)) {
    return (
      <Page>
        <Notice>Órgão não encontrado.</Notice>
      </Page>
    );
  }
  return <AgencyQueueView agency={AGENCIES[slug]} queue={queue} now={now} />;
}

/** The queue page without the data fetching. */
export function AgencyQueueView({
  agency,
  queue,
  now,
}: {
  agency: AgencyInfo;
  /** undefined while loading, null when the agency is not in the database. */
  queue: Queue | null | undefined;
  now: number;
}) {
  const [sort, setSort] = useState<Sort>("priority");

  const planned = useMemo(
    () => planQueue(queue?.occurrences ?? [], WEEKLY_CAPACITY[agency.slug], now),
    [queue, agency.slug, now],
  );
  const rows = useMemo(() => {
    // planQueue returns the rows by priority, oldest first on a tie.
    const list = planned.map((row) => ({
      ...row,
      priority: computePriority(row.item, now),
    }));
    if (sort === "priority") return list;
    const oldest = (a: (typeof list)[number], b: (typeof list)[number]) =>
      a.item.openedAt - b.item.openedAt;
    return list.sort((a, b) =>
      sort === "appeal" ? b.item.appeal - a.item.appeal || oldest(a, b) : oldest(a, b),
    );
  }, [planned, now, sort]);
  const overdueCount = rows.filter((row) => row.priority.overdue).length;

  return (
    <Page width="lg">
      <header className="space-y-1">
        <p className="text-sm font-medium text-muted">Fila do órgão</p>
        <h1 className="text-3xl font-semibold tracking-tight">{agency.name}</h1>
      </header>

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <Card>
          <AgencyContact agency={agency} />
        </Card>
        {queue && (
          <dl className="grid grid-cols-3 gap-3 sm:grid-cols-1">
            <Stat label="Ocorrências abertas" value={queue.openCount} />
            <Stat label="Apelo total" value={queue.totalAppeal} />
            <Stat label="Acima do prazo de referência" value={overdueCount} />
          </dl>
        )}
      </div>

      {queue === undefined ? (
        <Notice>Carregando…</Notice>
      ) : queue === null ? (
        <Notice>Órgão ainda não cadastrado. Rode o seed do Convex.</Notice>
      ) : (
        <Card className="px-2 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2">
            <h2 className="text-base font-semibold">Fila do órgão</h2>
            <div className="flex items-center gap-1">
              <a
                href={`/api/ocorrencias.csv?orgao=${agency.slug}`}
                download
                className={buttonClass({ variant: "ghost", size: "sm" })}
              >
                Baixar dados
              </a>
              <Link
                href={`/mapa?orgao=${agency.slug}`}
                className={buttonClass({ variant: "ghost", size: "sm" })}
              >
                Ver no mapa
                <Glyph name="chevronRight" size={16} />
              </Link>
            </div>
          </div>
          <div
            role="group"
            aria-label="Ordenar a fila por"
            className="flex flex-wrap items-center gap-2 px-3 pb-3"
          >
            {(Object.keys(SORTS) as Sort[]).map((key) => (
              <Chip
                key={key}
                selected={sort === key}
                onClick={() => setSort(key)}
              >
                {SORTS[key]}
              </Chip>
            ))}
          </div>
          {sort === "priority" && (
            <p className="px-3 pb-3 text-xs text-subtle">
              A prioridade soma gravidade, tempo em aberto, movimento do local,
              apelo e tendência de piora. A estimativa vem da posição na fila e
              de uma capacidade semanal ilustrativa; quem relatou só é avisado
              quando a previsão é assumida, na página da ocorrência.
            </p>
          )}
          {rows.length === 0 ? (
            <Notice>Nenhuma ocorrência aberta.</Notice>
          ) : (
            <ol className="space-y-0.5">
              {rows.map((row, index) => (
                <QueueItem
                  key={row.item._id}
                  row={row}
                  rank={index + 1}
                />
              ))}
            </ol>
          )}
        </Card>
      )}

      {agency.slug === "servicos-publicos" && <PickupQueue />}
    </Page>
  );
}

/** Furniture pickup points waiting for the truck (ADR 0011), oldest first. */
function PickupQueue() {
  const points = useQuery(api.pickups.listWaiting);
  if (points === undefined) return null;
  const oldestFirst = [...points].sort((a, b) => a.openedAt - b.openedAt);
  return (
    <Card className="px-2 py-3">
      <h2 className="px-3 pb-2 text-base font-semibold">
        Recolhimento de móveis ({points.length})
      </h2>
      {oldestFirst.length === 0 ? (
        <Notice>Nenhum ponto aguardando o caminhão.</Notice>
      ) : (
        <ol className="space-y-0.5">
          {oldestFirst.map((p) => (
            <li key={p._id} className="flex items-baseline justify-between gap-3 rounded-control px-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium text-fg">{p.address}</span>
                <span className="block text-sm text-muted">
                  {p.items.map((item) => PICKUP_ITEM_LABEL[item]).join(", ")} · desde{" "}
                  {formatDate(p.openedAt)}
                </span>
              </span>
              <span className="shrink-0 text-sm text-muted tabular-nums">
                {p.requests === 1 ? "1 pedido" : `${p.requests} pedidos`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

type Row = QueueRow<PublicOccurrence> & { priority: Priority };

const pill =
  "rounded-full border border-line px-2 py-0.5 text-xs font-medium text-muted";

function QueueItem({ row, rank }: { row: Row; rank: number }) {
  const { item: o, priority } = row;
  return (
    <OccurrenceRow
      occurrence={o}
      rank={rank}
      meta={`${o.address} · ${formatAppeal(o.appeal)} · aberta ${formatAge(priority.ageDays)}`}
      badges={
        <>
          <PriorityBadge level={priority.level} />
          {priority.overdue && (
            <span
              className={pill}
              title={`Prazo de referência para esta categoria nesta via: ${formatDays(priority.targetDays)}`}
            >
              Acima do prazo de {formatDays(priority.targetDays)}
            </span>
          )}
          {o.forecast ? (
            <span className="rounded-full bg-(--status-resolved-tint) px-2 py-0.5 text-xs font-semibold text-(--status-resolved)">
              Previsão assumida: {describeWindow(o.forecast)}
            </span>
          ) : (
            row.window && (
              <span
                className={pill}
                title="Estimativa pela posição na fila e pela capacidade semanal do órgão. Ainda não informada ao cidadão."
              >
                Estimativa: {describeWindow(row.window)}
              </span>
            )
          )}
        </>
      }
      aside={
        <span
          className="shrink-0 text-right"
          title={`Prioridade: ${priority.score} de 100`}
        >
          <span
            aria-hidden
            className="block text-lg leading-none font-semibold tabular-nums"
          >
            {priority.score}
          </span>
          <span aria-hidden className="text-[11px] text-subtle">
            prioridade
          </span>
          <span className="sr-only">Prioridade: {priority.score} de 100</span>
        </span>
      }
    />
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="glass-strong rounded-card px-5 py-4 sm:min-w-44">
      <dt className="text-xs font-medium text-subtle">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
        {value}
      </dd>
    </div>
  );
}
