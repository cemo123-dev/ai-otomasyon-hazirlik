export type FeedMatch = {
  source: "openliga" | "openfootball" | "football-data";
  id: string;
  league: number;
  home: string;
  away: string;
  kickoff: string;
  status: "NS" | "FT" | "TBD";
  homeScore: number | null;
  awayScore: number | null;
};
