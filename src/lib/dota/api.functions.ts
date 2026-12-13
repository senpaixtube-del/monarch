import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { buildReport, parseLookup, type MatchReport } from "./analyze";

const BASE = "https://api.opendota.com/api";

type HeroRow = { id: number; name: string; localized_name: string };
type ItemRow = { id?: number; dname?: string };

let heroCache: Record<number, string> | null = null;
let heroSlugCache: Record<number, string> | null = null;
let itemNameCache: Record<string, string> | null = null;
let itemIdCache: Record<number, string> | null = null;

async function od<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Accept: "application/json", "User-Agent": "AinehMatchAnalyst/1.0" },
  });
  if (!res.ok) throw new Error(`OpenDota پاسخ ${res.status} داد.`);
  return (await res.json()) as T;
}

async function catalogs() {
  if (!heroCache || !heroSlugCache || !itemNameCache || !itemIdCache) {
    const [heroes, items] = await Promise.all([
      od<HeroRow[]>("/heroes"),
      od<Record<string, ItemRow>>("/constants/items"),
    ]);
    heroCache = Object.fromEntries(heroes.map((h) => [h.id, h.localized_name]));
    heroSlugCache = Object.fromEntries(
      heroes.map((h) => [h.id, h.name.replace(/^npc_dota_hero_/, "")]),
    );
    itemNameCache = {};
    itemIdCache = {};
    for (const [key, row] of Object.entries(items)) {
      itemNameCache[key] = row.dname || key;
      if (typeof row.id === "number") itemIdCache[row.id] = key;
    }
  }
  return {
    heroNames: heroCache,
    heroSlugs: heroSlugCache,
    itemNames: itemNameCache,
    itemIds: itemIdCache,
  };
}

function heroIconUrl(slug: string): string {
  if (!slug) return "";
  return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/icons/${slug}.png`;
}

export type RecentRow = {
  matchId: number;
  heroName: string;
  heroId: number;
  heroIcon: string;
  k: number;
  d: number;
  a: number;
  won: boolean;
  duration: number;
  start: number;
  gpm: number;
  partySize: number | null;
  lobbyType: number;
};

export type PlayerProfile = {
  accountId: number;
  name: string;
  avatar: string | null;
  profileUrl: string | null;
  rankTier: number | null;
  wins: number | null;
  losses: number | null;
};

export const lookupPlayer = createServerFn({ method: "POST" })
  .validator(
    z.object({
      query: z.string().min(1).max(80),
      limit: z.number().int().min(10).max(100).optional(),
      offset: z.number().int().min(0).max(5000).optional(),
    }),
  )
  .handler(
    async ({
      data,
    }): Promise<{ profile: PlayerProfile; recent: RecentRow[]; hasMore: boolean }> => {
      const parsed = parseLookup(data.query);
      if (!parsed.accountId) throw new Error(parsed.error ?? "Account ID لازم است، نه Match ID.");
      const limit = data.limit ?? 40;
      const offset = data.offset ?? 0;
      const { heroNames, heroSlugs } = await catalogs();

      type ProfileRes = {
        profile?: {
          account_id?: number;
          personaname?: string;
          avatarfull?: string;
          avatarmedium?: string;
          profileurl?: string;
        };
        rank_tier?: number | null;
      };
      type WlRes = { win?: number; lose?: number };

      const [profileRaw, wlRaw, rows] = await Promise.all([
        od<ProfileRes>(`/players/${parsed.accountId}`).catch(
          (): ProfileRes => ({}),
        ),
        od<WlRes>(`/players/${parsed.accountId}/wl`).catch((): WlRes => ({})),
        od<Record<string, unknown>[]>(
          `/players/${parsed.accountId}/matches?limit=${limit + 1}&offset=${offset}`,
        ),
      ]);

      const hasMore = rows.length > limit;
      const slice = rows.slice(0, limit);
      const recent: RecentRow[] = slice.map((m) => {
        const slot = Number(m.player_slot ?? 0);
        const radiant = slot < 128;
        const radiantWin = Boolean(m.radiant_win);
        const heroId = Number(m.hero_id ?? 0);
        const slug = heroSlugs[heroId] ?? "";
        return {
          matchId: Number(m.match_id),
          heroId,
          heroName: heroNames[heroId] ?? `هیرو ${heroId}`,
          heroIcon: heroIconUrl(slug),
          k: Number(m.kills ?? 0),
          d: Number(m.deaths ?? 0),
          a: Number(m.assists ?? 0),
          won: radiant === radiantWin,
          duration: Number(m.duration ?? 0),
          start: Number(m.start_time ?? 0),
          gpm: Number(m.gold_per_min ?? 0),
          partySize: typeof m.party_size === "number" ? m.party_size : null,
          lobbyType: Number(m.lobby_type ?? 0),
        };
      });

      const p = profileRaw.profile;
      const profile: PlayerProfile = {
        accountId: parsed.accountId,
        name: p?.personaname || `بازیکن ${parsed.accountId}`,
        avatar: p?.avatarfull || p?.avatarmedium || null,
        profileUrl: p?.profileurl || null,
        rankTier: typeof profileRaw.rank_tier === "number" ? profileRaw.rank_tier : null,
        wins: typeof wlRaw.win === "number" ? wlRaw.win : null,
        losses: typeof wlRaw.lose === "number" ? wlRaw.lose : null,
      };

      return { profile, recent, hasMore };
    },
  );

export const loadReport = createServerFn({ method: "POST" })
  .validator(
    z.object({
      matchId: z.number().int().positive(),
      accountId: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data }): Promise<MatchReport> => {
    const cats = await catalogs();
    const match = await od<Record<string, unknown>>(`/matches/${data.matchId}`);
    const players = (match.players as { hero_id?: number; account_id?: number }[]) ?? [];
    const me =
      players.find((p) => data.accountId && p.account_id === data.accountId) ?? players[0];
    const heroId = me?.hero_id ?? 0;
    let benchmark: Record<string, unknown> | null = null;
    if (heroId) {
      try {
        benchmark = await od(`/benchmarks?hero_id=${heroId}`);
      } catch {
        benchmark = null;
      }
    }
    return buildReport({
      match,
      focusAccountId: data.accountId,
      heroNames: cats.heroNames,
      itemNames: cats.itemNames,
      itemIds: cats.itemIds,
      benchmark,
    });
  });

export const resolveQuery = createServerFn({ method: "POST" })
  .validator(z.object({ query: z.string().min(1).max(120) }))
  .handler(async ({ data }) => parseLookup(data.query));
