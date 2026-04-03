import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_BASE = "https://api.the-odds-api.com";
const API_KEY = process.env.ODDS_API_KEY;

if (!API_KEY) {
  console.error("ODDS_API_KEY environment variable is required");
  process.exit(1);
}

const server = new McpServer({
  name: "odds-api-server",
  version: "1.0.0",
});

// Helper: call the Odds API and return JSON body + quota header
async function callOddsApi(
  path: string,
  params: Record<string, string> = {}
): Promise<{ data: unknown; requestsRemaining: string | null }> {
  const url = new URL(path, API_BASE);
  url.searchParams.set("apiKey", API_KEY!);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString());
  const requestsRemaining = res.headers.get("x-requests-remaining");

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${res.status}: ${body}`);
  }

  const data = await res.json();
  return { data, requestsRemaining };
}

// Format tool response with quota info
function formatResponse(data: unknown, requestsRemaining: string | null) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            requestsRemaining: requestsRemaining ?? "unknown",
            results: data,
          },
          null,
          2
        ),
      },
    ],
  };
}

// ── Tool 1: get_sports ──────────────────────────────────────────────
server.tool(
  "get_sports",
  "Get a list of in-season sports. Returns sport keys used as parameters in other endpoints.",
  {
    all: z
      .boolean()
      .optional()
      .describe(
        "If true, return both in-season and out-of-season sports"
      ),
  },
  async ({ all }) => {
    const params: Record<string, string> = {};
    if (all) params.all = "true";
    const { data, requestsRemaining } = await callOddsApi(
      "/v4/sports",
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Tool 2: get_odds ────────────────────────────────────────────────
server.tool(
  "get_odds",
  "Get upcoming and live game odds for a given sport, region, and market.",
  {
    sport: z
      .string()
      .describe(
        'Sport key from get_sports (e.g. "americanfootball_nfl"). Use "upcoming" for next 8 games across all sports.'
      ),
    regions: z
      .string()
      .describe(
        'Comma-separated bookmaker regions: us, us2, uk, au, eu (e.g. "us" or "us,uk")'
      ),
    markets: z
      .string()
      .optional()
      .describe(
        'Comma-separated markets: h2h, spreads, totals, outrights. Defaults to "h2h".'
      ),
    oddsFormat: z
      .enum(["decimal", "american"])
      .optional()
      .describe('Odds format. Defaults to "decimal".'),
  },
  async ({ sport, regions, markets, oddsFormat }) => {
    const params: Record<string, string> = { regions };
    if (markets) params.markets = markets;
    if (oddsFormat) params.oddsFormat = oddsFormat;
    const { data, requestsRemaining } = await callOddsApi(
      `/v4/sports/${encodeURIComponent(sport)}/odds`,
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Tool 3: get_scores ──────────────────────────────────────────────
server.tool(
  "get_scores",
  "Get live scores and recently completed games for a given sport.",
  {
    sport: z
      .string()
      .describe('Sport key from get_sports (e.g. "basketball_nba")'),
    daysFrom: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe(
        "Number of days in the past (1-3) to include completed games. Omit for live and upcoming only."
      ),
  },
  async ({ sport, daysFrom }) => {
    const params: Record<string, string> = {};
    if (daysFrom !== undefined) params.daysFrom = String(daysFrom);
    const { data, requestsRemaining } = await callOddsApi(
      `/v4/sports/${encodeURIComponent(sport)}/scores`,
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Tool 4: get_events ─────────────────────────────────────────────
server.tool(
  "get_events",
  "Get a list of events (games) for a sport. Returns event IDs and schedules. Free — no quota cost.",
  {
    sport: z
      .string()
      .describe(
        'Sport key from get_sports (e.g. "basketball_nba")'
      ),
    dateFormat: z
      .enum(["iso", "unix"])
      .optional()
      .describe('Timestamp format: "iso" (default) or "unix".'),
  },
  async ({ sport, dateFormat }) => {
    const params: Record<string, string> = {};
    if (dateFormat) params.dateFormat = dateFormat;
    const { data, requestsRemaining } = await callOddsApi(
      `/v4/sports/${encodeURIComponent(sport)}/events`,
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Tool 5: get_event_odds ─────────────────────────────────────────
server.tool(
  "get_event_odds",
  "Get odds for a single event by ID. Supports all market keys including player props (player_points, player_assists, player_rebounds, etc.).",
  {
    sport: z
      .string()
      .describe('Sport key (e.g. "basketball_nba")'),
    eventId: z
      .string()
      .describe("Event ID from get_events"),
    regions: z
      .string()
      .describe(
        'Comma-separated bookmaker regions: us, us2, uk, au, eu'
      ),
    markets: z
      .string()
      .describe(
        'Comma-separated markets: h2h, spreads, totals, outrights, player_points, player_assists, player_rebounds, etc.'
      ),
    oddsFormat: z
      .enum(["decimal", "american"])
      .optional()
      .describe('Odds format. Defaults to "decimal".'),
  },
  async ({ sport, eventId, regions, markets, oddsFormat }) => {
    const params: Record<string, string> = { regions, markets };
    if (oddsFormat) params.oddsFormat = oddsFormat;
    const { data, requestsRemaining } = await callOddsApi(
      `/v4/sports/${encodeURIComponent(sport)}/events/${encodeURIComponent(eventId)}/odds`,
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Tool 6: get_event_markets ──────────────────────────────────────
server.tool(
  "get_event_markets",
  "Get the list of available markets each bookmaker has open for a specific event.",
  {
    sport: z
      .string()
      .describe('Sport key (e.g. "basketball_nba")'),
    eventId: z
      .string()
      .describe("Event ID from get_events"),
    regions: z
      .string()
      .describe(
        'Comma-separated bookmaker regions: us, us2, uk, au, eu'
      ),
  },
  async ({ sport, eventId, regions }) => {
    const params: Record<string, string> = { regions };
    const { data, requestsRemaining } = await callOddsApi(
      `/v4/sports/${encodeURIComponent(sport)}/events/${encodeURIComponent(eventId)}/markets`,
      params
    );
    return formatResponse(data, requestsRemaining);
  }
);

// ── Start ───────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Odds API MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
