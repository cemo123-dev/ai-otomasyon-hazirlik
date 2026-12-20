// OpenFootball Europe publishes the Turkish top flight as text.
// Never turn a round's provisional Sunday grouping into an actual kickoff.
export function turkeyResults(text: string, season: number) {
  const matches: {
    team1: string;
    team2: string;
    time: string;
    date: string;
    score?: { ft: number[] };
  }[] = [];
  const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  let date = "", time = "";
  for (const line of text.split(/\r?\n/)) {
    if (/^[▪=]/.test(line)) {
      date = time = "";
      continue;
    }
    const day = line.match(
      /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?\s*$/,
    );
    if (day) {
      date = time = "";
      const month = months.indexOf(day[2]);
      const year = season + Number(month < 6);
      if (month < 0 || (day[4] && Number(day[4]) !== year)) continue;
      const d = new Date(Date.UTC(year, month, Number(day[3])));
      if (d.getUTCMonth() !== month || !d.toUTCString().startsWith(day[1])) {
        continue;
      }
      date = d.toISOString().slice(0, 10);
      continue;
    }
    if (!date) continue;
    const row = line.match(
      /^\s+(?:(\d\d:\d\d)\s+)?(\S.*?)\s{2,}(?:v|(\d{1,2})-(\d{1,2})(?: \(\d+-\d+\))?)\s{2,}(\S.*?)\s*$/,
    );
    if (!row) continue;
    if (row[1]) time = row[1];
    if (!time || (!row[1] && !row[3])) continue;
    matches.push({
      team1: row[2],
      team2: row[5],
      time,
      date,
      ...(row[3] ? { score: { ft: [Number(row[3]), Number(row[4])] } } : {}),
    });
  }
  return matches;
}
