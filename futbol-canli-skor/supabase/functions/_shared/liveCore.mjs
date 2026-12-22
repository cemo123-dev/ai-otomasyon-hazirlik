export const interval = 75000, windowMs = 140 * 60000;
export const leagueIds = new Map([
  ["turkish-super-league", 203],
  ["spanish-la-liga", 140],
  ["italian-serie-a", 135],
  ["french-ligue-1", 61],
  ["bundesliga", 78],
  ["english-premier-league", 39],
]);
const idOf = (m) =>
  m?.url?.match(/^\/football\/match\/[\w-]+\/([a-z0-9]+)\/?$/)?.[1];
const hour = 3600000;
export function checked(m, slug, now) {
  const age = now - Date.parse(m?.time);
  if (
    m?.competition_slug !== slug || !Number.isFinite(age) || !idOf(m) ||
    ![m.home, m.away].every((n) =>
      typeof n === "string" && n.trim() && n.length <= 90
    ) || m.home === m.away
  ) return;
  if (m.status === "upcoming") {
    return age < 0 && age >= -36 * hour ? { ...m, score: "–" } : undefined;
  }
  if (
    age < 0 ||
    ![m.home_score, m.away_score].every((n) => /^[0-9]{1,2}$/.test(String(n)))
  ) return;
  if (
    m.status === "live"
      ? age > 140 * 60000
      : m.status !== "finished" || age > 36 * hour || age < 90 * 60000
  ) return;
  return { ...m, score: m.home_score + " – " + m.away_score };
}
export async function discover(slug, get) {
  const table = await get("standings", { slug });
  const teams = table.tables?.[0]?.rows?.map((t) => t.team_slug);
  if (table.competition_slug !== slug || !teams?.length || teams.length > 24) {
    throw Error("coverage");
  }
  const games = new Map();
  let partial = false;
  for (let i = 0; i < teams.length; i += 4) {
    await Promise.all(
      teams.slice(i, i + 4).map(async (team) => {
        try {
          if (!/^[a-z0-9-]+$/.test(team)) throw Error("slug");
          const data = await get("team", { slug: team, limit: "30" });
          if (!data.matches?.length) throw Error("empty");
          for (const m of data.matches) {
            if (
              m?.competition_slug === slug && idOf(m) &&
              [m.home_slug, m.away_slug].includes(team) &&
              Math.abs(Date.now() - Date.parse(m.time)) < 42 * hour
            ) {
              const {
                url,
                home,
                away,
                home_slug,
                away_slug,
                competition_slug,
                time,
                status,
                home_score,
                away_score,
              } = m;
              games.set(idOf(m), {
                url,
                home,
                away,
                home_slug,
                away_slug,
                competition_slug,
                time,
                status,
                home_score,
                away_score,
              });
            }
          }
        } catch {
          partial = true;
        }
      }),
    );
  }
  return { games: [...games.values()], partial };
}
export async function refresh(slug, base, get, once) {
  let partial = base.partial;
  const rows = await Promise.all(base.games.map(async (m) => {
    const age = Date.now() - Date.parse(m.time);
    if (age > windowMs && m.status !== "finished") {
      partial = true;
      return;
    }
    if (age >= 0 && m.status !== "finished") {
      try {
        const detail = await once(
          "score:" + idOf(m),
          interval,
          async () => {
            const { match } = await get("match", { id: idOf(m) });
            return match?.status === "live"
              ? { ...match, observedAt: Date.now() }
              : match;
          },
        );
        if (
          detail?.id !== idOf(m) || detail.home_slug !== m.home_slug ||
          detail.away_slug !== m.away_slug ||
          detail.competition_slug !== slug ||
          Date.parse(detail.time) !== Date.parse(m.time)
        ) throw Error("identity");
        if (detail.status === "finished" && checked(detail, slug, Date.now())) {
          Object.assign(m, detail);
        }
        m = detail;
        if (!checked(m, slug, Date.now())) partial = true;
      } catch {
        partial = true;
        return;
      }
    }
    return checked(m, slug, Date.now());
  }));
  return {
    rows: rows.filter(Boolean).sort((a, b) =>
      Number(b.status === "live") - Number(a.status === "live") ||
      Date.parse(b.time) - Date.parse(a.time)
    ),
    partial,
    at: Date.now(),
  };
}
const recent = (n, now) => n >= 0 && n <= now && now - n < interval;
const score = (n) => Number.isInteger(n) && n >= 0 && n <= 99;

function row(home, away, time, status, a, b, now, observedAt = now) {
  const age = now - Date.parse(time);
  if (
    ![home, away].every((n) =>
      typeof n === "string" && n.trim() && n.length <= 90
    ) ||
    home === away || !(Math.abs(age) <= 36 * hour)
  ) return;
  if (status === "upcoming") {
    return age < 0 ? { home, away, time, status, score: "–" } : undefined;
  }
  if (
    age < 0 || !score(a) || !score(b) || (status === "live" && age > windowMs)
  ) return;
  const result = { home, away, time, status, score: a + " – " + b };
  return status === "live" ? { ...result, observedAt } : result;
}

export function fromLiga(matches, code, now) {
  if (!Array.isArray(matches)) return [];
  return matches.flatMap((m) => {
    if (
      m?.leagueShortcut?.toLowerCase() !== code ||
      !Array.isArray(m.matchResults)
    ) return [];
    const args = [m.team1?.teamName, m.team2?.teamName, m.matchDateTimeUTC];
    const age = now - Date.parse(args[2]);
    const ft = m.matchResults.filter((r) => r?.resultTypeID === 2);
    if (m.matchIsFinished === true && ft.length === 1 && age >= 90 * 60000) {
      return [
        row(...args, "finished", ft[0].pointsTeam1, ft[0].pointsTeam2, now),
      ];
    }
    if (m.matchIsFinished !== false || ft.length) return [];
    if (age < 0) return [row(...args, "upcoming", null, null, now)];
    if (age > windowMs || !Array.isArray(m.goals) || !m.goals.length) return [];
    let a = 0, b = 0;
    for (const g of m.goals) {
      if (
        !score(g?.scoreTeam1) || !score(g?.scoreTeam2) || g.scoreTeam1 < a ||
        g.scoreTeam2 < b ||
        g.scoreTeam1 + g.scoreTeam2 !== a + b + 1 || g.isOvertime
      ) return [];
      a = g.scoreTeam1;
      b = g.scoreTeam2;
    }
    return [row(...args, "live", a, b, now)];
  }).filter(Boolean);
}

export function fromStore(matches, league, now) {
  return matches.flatMap((m) => {
    if (m?.league_id !== league || m.sport_type !== "football") return [];
    const status = ["FT", "AET", "PEN"].includes(m.status_short)
      ? "finished"
      : m.status_short === "NS"
      ? "upcoming"
      : ["1H", "2H", "HT", "LIVE"].includes(m.status_short) &&
          recent(Date.parse(m.updated_at), now)
      ? "live"
      : null;
    return status
      ? [
        row(
          m.home_team,
          m.away_team,
          m.kickoff_at,
          status,
          m.home_score,
          m.away_score,
          now,
          Date.parse(m.updated_at),
        ),
      ]
      : [];
  }).filter(Boolean);
}

// Each call covers one competition. Keep distinguishing words like City,
// United and Borussia; a shared town or kickoff alone is not an identity.
const aliases = new Map([
  ["bayernmunchen", "bayernmunich"], ["bayernmuenchen", "bayernmunich"],
  ["1koln", "cologne"], ["koln", "cologne"], ["koeln", "cologne"],
  ["internazionale", "inter"], ["intermilan", "inter"],
  ["internazionalemilano", "inter"], ["acmilan", "milan"],
  ["psg", "parissaintgermain"], ["parissg", "parissaintgermain"],
  ["manutd", "manchesterunited"], ["manunited", "manchesterunited"],
  ["manchesterutd", "manchesterunited"], ["mancity", "manchestercity"],
  ["spurs", "tottenhamhotspur"], ["tottenham", "tottenhamhotspur"],
  ["atleticodemadrid", "atleticomadrid"], ["atlmadrid", "atleticomadrid"],
  ["athleticclub", "athleticbilbao"], ["athleticclubbilbao", "athleticbilbao"],
  ["istanbulbasaksehir", "basaksehir"], ["besiktasjk", "besiktas"],
  ["borussiamonchengladbach", "borussiamgladbach"],
]);
function teamKey(name) {
  const words = name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replaceAll("\u0131", "i").replaceAll("\u00df", "ss").replaceAll(".", "")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  const key = words.filter(w => !["fc", "cf", "sk", "afc", "as"].includes(w))
    .join("") || words.join("") || name;
  return aliases.get(key) ?? key;
}

const day = (m) =>
  new Date(Date.parse(m.time) + 10800000).toISOString().slice(0, 10);
const rank = { upcoming: 0, live: 1, finished: 2 };
export function combine(...lists) {
  const fixtures = [];
  for (const list of lists) {
    for (const m of list) {
      const home = teamKey(m.home), away = teamKey(m.away);
      const slot = fixtures.find(f =>
        f.home === home && f.away === away &&
        (day(f.row) === day(m) ||
          Math.abs(Date.parse(f.row.time) - Date.parse(m.time)) <= 4 * hour)
      );
      if (!slot) {
        fixtures.push({ home, away, row: m });
      } else if (
        rank[m.status] > rank[slot.row.status] ||
        (m.status === "live" && slot.row.status === "live" &&
          (m.observedAt ?? 0) > (slot.row.observedAt ?? 0))
      ) {
        slot.row = m;
      }
    }
  }
  return fixtures.map(f => f.row).sort((a, b) =>
    Number(b.status === "live") - Number(a.status === "live") ||
    Date.parse(b.time) - Date.parse(a.time)
  );
}
