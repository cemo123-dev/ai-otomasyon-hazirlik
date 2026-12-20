import { delayedFeed } from '../_shared/delayedFeed.ts';

const date = new Date('2026-12-31');
const game = {
  id: 7, competition: { code: 'PL' }, utcDate: '2026-12-31T19:00:00Z',
  homeTeam: { name: 'A' }, awayTeam: { name: 'B' },
  status: 'FINISHED', score: { fullTime: { home: 0, away: 2 } },
};

Deno.test('requests mapped competitions, normalizes UTC and drops live or invalid games', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.origin + url.pathname !== 'https://api.football-data.org/v4/matches' ||
          url.searchParams.get('dateFrom') !== '2026-12-31' ||
          url.searchParams.get('dateTo') !== '2027-01-01' ||
          url.searchParams.get('competitions')?.split(',').sort().join() !== 'BL1,CL,EC,FL1,PD,PL,SA,WC' ||
          new Headers(init?.headers).get('X-Auth-Token') !== 'mock' || !init?.signal) throw Error();
      return Promise.resolve(Response.json({ matches: [
        game, { ...game, status: 'TIMED' }, { ...game, status: 'SCHEDULED' },
        { ...game, status: 'IN_PLAY' }, { ...game, status: 'PAUSED' },
        { ...game, competition: { code: 'ELC' } }, { ...game, score: null },
        { ...game, utcDate: '2027-01-01T00:00:00Z' }, null,
      ] }));
    };
    const rows = await delayedFeed(date, date, 'mock');
    const ft = rows[0];
    if (rows.length !== 3 || ft.source !== 'football-data' || ft.id !== '7' ||
        ft.league !== 39 || ft.home !== 'A' || ft.away !== 'B' ||
        ft.kickoff !== '2026-12-31T19:00:00.000Z' || ft.status !== 'FT' ||
        ft.homeScore !== 0 || ft.awayScore !== 2 ||
        rows.slice(1).some(r => r.status !== 'NS' || r.homeScore !== null || r.awayScore !== null)) throw Error('Unexpected matches');
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test('skips missing key and tolerates HTTP errors and timeout', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = () => ++calls === 1
      ? Promise.resolve(Response.json({ matches: [game] }, { status: 429 }))
      : Promise.reject(new DOMException('timeout', 'TimeoutError'));
    for (const key of [' ', 'mock', 'mock']) {
      if ((await delayedFeed(date, date, key)).length) throw Error('Expected empty feed');
    }
    if (calls !== 2) throw Error('Unexpected request count');
  } finally {
    globalThis.fetch = original;
  }
});
