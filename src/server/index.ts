import { DurableObject } from 'cloudflare:workers';

interface Env {
  STATS: DurableObjectNamespace<Stats>;
  /** password for /api/stats; the page stays hidden until it is set */
  STATS_TOKEN?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One row per player per day (UTC). */
export class Stats extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS plays (day TEXT, player TEXT, PRIMARY KEY (day, player)) WITHOUT ROWID');
  }

  record(player: string): void {
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO plays VALUES (date('now'), ?)", player);
  }

  summary() {
    const count = (where: string) =>
      this.ctx.storage.sql.exec<{ n: number }>(`SELECT COUNT(DISTINCT player) AS n FROM plays ${where}`).one().n;
    return {
      today: count("WHERE day = date('now')"),
      last7Days: count("WHERE day > date('now', '-7 days')"),
      last30Days: count("WHERE day > date('now', '-30 days')"),
      allTime: count(''),
      /** players seen on two or more different days */
      returning: this.ctx.storage.sql
        .exec<{ n: number }>('SELECT COUNT(*) AS n FROM (SELECT player FROM plays GROUP BY player HAVING COUNT(*) > 1)')
        .one().n,
      daily: this.ctx.storage.sql
        .exec('SELECT day, COUNT(*) AS players FROM plays GROUP BY day ORDER BY day DESC LIMIT 30')
        .toArray(),
    };
  }
}

function authorised(req: Request, token: string): boolean {
  const [scheme, encoded] = (req.headers.get('Authorization') ?? '').split(' ');
  if (scheme !== 'Basic' || !encoded) return false;
  try {
    const login = atob(encoded);
    return login.slice(login.indexOf(':') + 1) === token;
  } catch {
    return false;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const stats = () => env.STATS.get(env.STATS.idFromName('global'));

    if (url.pathname === '/api/play' && req.method === 'POST') {
      // only the game's own page may report plays
      if (req.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
      const player = (await req.text()).slice(0, 64);
      if (!UUID.test(player)) return new Response(null, { status: 400 });
      await stats().record(player);
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/api/stats' && req.method === 'GET' && env.STATS_TOKEN) {
      if (!authorised(req, env.STATS_TOKEN)) {
        return new Response('Password required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="stats"' } });
      }
      return Response.json(await stats().summary(), { headers: { 'Cache-Control': 'no-store' } });
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
