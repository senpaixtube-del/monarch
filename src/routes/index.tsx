import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ReportView } from "@/components/report-view";
import type { MatchReport } from "@/lib/dota/analyze";
import {
  loadReport,
  lookupPlayer,
  type PlayerProfile,
  type RecentRow,
} from "@/lib/dota/api.functions";

export const Route = createFileRoute("/")({ component: Home });

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function fmtWhen(unix: number): string {
  if (!unix) return "—";
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(unix * 1000));
  } catch {
    return new Date(unix * 1000).toLocaleString("fa-IR");
  }
}

function lobbyLabel(t: number): string {
  if (t === 7) return "رنکد";
  if (t === 0) return "عادی";
  if (t === 1) return "تمرین";
  if (t === 2) return "تورنمنت";
  return "مچ";
}

function Home() {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [recent, setRecent] = useState<RecentRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [report, setReport] = useState<MatchReport | null>(null);

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const q = query.trim();
      if (/^\d{8,12}$/.test(q) && Number(q) > 50_000_000) {
        const rep = await loadReport({ data: { matchId: Number(q) } });
        setRecent([]);
        setAccountId(null);
        setProfile(null);
        setHasMore(false);
        setReport(rep);
      } else {
        const res = await lookupPlayer({ data: { query: q, limit: 40, offset: 0 } });
        setAccountId(res.profile.accountId);
        setProfile(res.profile);
        setRecent(res.recent);
        setHasMore(res.hasMore);
        if (typeof localStorage !== "undefined") localStorage.setItem("aineh-id", q);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا در خواندن داده");
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!accountId || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await lookupPlayer({
        data: { query: String(accountId), limit: 40, offset: recent.length },
      });
      setRecent((prev) => {
        const seen = new Set(prev.map((m) => m.matchId));
        return [...prev, ...res.recent.filter((m) => !seen.has(m.matchId))];
      });
      setHasMore(res.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "بارگذاری بیشتر شکست خورد");
    } finally {
      setLoadingMore(false);
    }
  }

  async function openMatch(matchId: number) {
    setBusy(true);
    setError(null);
    try {
      const rep = await loadReport({
        data: { matchId, accountId: accountId ?? undefined },
      });
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "مچ خوانده نشد");
    } finally {
      setBusy(false);
    }
  }

  const wins = recent.filter((m) => m.won).length;
  const losses = recent.filter((m) => !m.won).length;

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8">
      <header className="mb-8">
        <p className="text-xs tracking-wide text-ice">دوتا ۲ · فقط عدد و شاهد</p>
        <h1 className="mt-1 text-3xl font-semibold">آیینه</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          استیم آیدی یا شماره مچ را بده. لیست مچ‌ها و گزارش کامل از OpenDota ساخته
          می‌شود.
        </p>
      </header>

      <form onSubmit={onSearch} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="q">
          شناسه
        </label>
        <input
          id="q"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="SteamID64، Account ID یا Match ID"
          className="num min-h-11 flex-1 rounded-xl border border-line bg-surface px-3 text-sm text-fg outline-none placeholder:font-[Vazirmatn] placeholder:text-muted"
          autoComplete="off"
        />
        <button
          type="submit"
          disabled={busy || !query.trim()}
          className="min-h-11 rounded-xl bg-ice px-5 text-sm font-semibold text-bg disabled:opacity-50"
        >
          {busy ? "در حال خواندن…" : "تحلیل"}
        </button>
      </form>
      {error ? <p className="mt-3 text-sm text-loss">{error}</p> : null}

      {profile && (
        <section className="mt-6 rounded-xl border border-line bg-surface p-4" dir="rtl">
          <div className="flex items-center gap-3">
            {profile.avatar ? (
              <img
                src={profile.avatar}
                alt=""
                width={56}
                height={56}
                className="h-14 w-14 rounded-lg border border-line object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-line bg-surface-2 text-sm text-muted">
                ID
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-semibold text-fg">{profile.name}</h2>
              <p className="mt-0.5 text-xs text-muted">
                Account ID{" "}
                <span className="num text-fg">{profile.accountId}</span>
                {profile.wins !== null && profile.losses !== null ? (
                  <>
                    {" · "}
                    <span className="text-win num">{profile.wins}</span>
                    {" / "}
                    <span className="text-loss num">{profile.losses}</span>
                    {" کل"}
                  </>
                ) : null}
              </p>
            </div>
            {profile.profileUrl ? (
              <a
                href={profile.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-xs text-ice underline-offset-2 hover:underline"
              >
                پروفایل استیم
              </a>
            ) : null}
          </div>
          {recent.length > 0 && (
            <p className="mt-3 text-xs text-muted">
              در این لیست:{" "}
              <span className="text-win num">{wins}</span> برد ·{" "}
              <span className="text-loss num">{losses}</span> باخت ·{" "}
              <span className="num text-fg">{recent.length}</span> مچ
            </p>
          )}
        </section>
      )}

      {recent.length > 0 && (
        <section className="mt-4" dir="rtl">
          <h3 className="mb-2 text-sm font-medium text-muted">مچ‌های اخیر</h3>
          <ul className="flex flex-col gap-2">
            {recent.map((m) => (
              <li key={m.matchId}>
                <button
                  type="button"
                  onClick={() => openMatch(m.matchId)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-start transition hover:border-ice/40"
                >
                  {m.heroIcon ? (
                    <img
                      src={m.heroIcon}
                      alt=""
                      width={40}
                      height={40}
                      className="h-10 w-10 shrink-0 rounded-md border border-line bg-bg object-cover"
                      onError={(e) => {
                        e.currentTarget.style.visibility = "hidden";
                      }}
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-line bg-bg text-[10px] text-muted">
                      ?
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={
                          "text-xs font-semibold " + (m.won ? "text-win" : "text-loss")
                        }
                      >
                        {m.won ? "برد" : "باخت"}
                      </span>
                      <span className="truncate text-sm text-fg">{m.heroName}</span>
                      <span className="text-[11px] text-muted">{lobbyLabel(m.lobbyType)}</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                      <span className="num">
                        {m.k}/{m.d}/{m.a}
                      </span>
                      <span className="num">{fmtClock(m.duration)}</span>
                      {m.gpm > 0 ? <span className="num">{m.gpm} gpm</span> : null}
                      <span>{fmtWhen(m.start)}</span>
                    </span>
                  </span>
                  <span className="num shrink-0 text-[11px] text-muted">{m.matchId}</span>
                </button>
              </li>
            ))}
          </ul>
          {hasMore ? (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-3 w-full min-h-11 rounded-xl border border-line bg-surface-2 text-sm text-fg disabled:opacity-50"
            >
              {loadingMore ? "در حال بارگذاری…" : "مچ‌های بیشتر"}
            </button>
          ) : null}
        </section>
      )}

      {report ? (
        <div className="mt-6">
          {recent.length > 0 ? (
            <button
              type="button"
              onClick={() => setReport(null)}
              className="mb-3 text-sm text-ice underline-offset-2 hover:underline"
            >
              ← بازگشت به لیست مچ‌ها
            </button>
          ) : null}
          <ReportView report={report} />
        </div>
      ) : null}
    </main>
  );
}
