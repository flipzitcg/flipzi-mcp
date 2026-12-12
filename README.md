# Flipzi MCP server

Ask Claude, Cursor or any MCP client about trading card prices: search cards and sealed products (booster boxes, Elite Trainer Boxes, tins), get current prices, sold comps, price history, market movers, games and sets, a card's Flipzi Value, its price in each region and the biggest gaps between regions, whether it is worth grading, Cardmarket supply and the Flipzi Index, match listing titles to cards and value a whole collection. It is a thin local wrapper over the [Flipzi Data API](https://flipzi.io/api/?utm_source=npm&utm_medium=directory&utm_campaign=202610_mcp). **You bring your own Flipzi API key; the free plan needs no card.**

Two ways to run it, with the same 27 tools:
- **Hosted:** connect your AI tool to `https://mcp.flipzi.io/mcp` and send your key as `Authorization: Bearer fz_live_...`. Nothing to install.
- **Local:** runs on your machine over stdio (`npx`). The only network traffic is your requests to `data.flipzi.io`.

Source: <https://github.com/flipzitcg/flipzi-mcp>. Public mirror; please report problems as GitHub issues rather than pull requests.

Compare Cardmarket asking prices by condition and language or retrieve completed eBay sales for a specific marketplace. Each result depends on the card, available observations, and your Data API plan. [See four worked queries with dated responses](https://flipzi.io/api/guides/ai-agent-demos/).

## 1. Get a key (free)

1. Create an account: <https://flipzi.io/account/register?product=data&utm_source=npm&utm_medium=directory&utm_campaign=202610_mcp>
2. Verify your email. A free key allowance (500 units/month, 5 requests/minute) is created for you.
3. Create a key at <https://flipzi.io/account/keys> (it starts with `fz_live_` and is shown once).

## 2. Add it to your AI tool

Replace `fz_live_...` with your key.

### Hosted (no install)

**Claude Code**
```bash
claude mcp add --transport http flipzi https://mcp.flipzi.io/mcp --header "Authorization: Bearer fz_live_..."
```

**Cursor** — `~/.cursor/mcp.json`:
```json
{
  "mcpServers": {
    "flipzi": {
      "url": "https://mcp.flipzi.io/mcp",
      "headers": { "Authorization": "Bearer fz_live_..." }
    }
  }
}
```

**Any other client** that speaks Streamable HTTP: URL `https://mcp.flipzi.io/mcp`, header `Authorization: Bearer <key>` (or `X-API-Key: <key>`). Clients that only offer OAuth for remote servers (for example claude.ai custom connectors) can't send a key header yet; use the local server there.

### Local (Node.js 18+)

**Claude Code**
```bash
claude mcp add --env FLIPZI_API_KEY=fz_live_... --transport stdio flipzi -- npx -y @flipzitcg/mcp
```
Check with `claude mcp list` or `/mcp`. Add `--scope user` to use it in every project.

**Claude Desktop (one click)** — once the release publishes it, download `flipzi-mcp.mcpb` from the [GitHub releases](https://github.com/flipzitcg/flipzi-mcp/releases) and open it; Claude Desktop asks for your key in a masked field.

**Claude Desktop (config file)** — Settings → Developer → Edit Config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS, `%APPDATA%\Claude\claude_desktop_config.json` on Windows), then fully quit and reopen the app:
```json
{
  "mcpServers": {
    "flipzi": {
      "command": "npx",
      "args": ["-y", "@flipzitcg/mcp"],
      "env": { "FLIPZI_API_KEY": "fz_live_..." }
    }
  }
}
```

**Cursor** — add the same block to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project). Do not commit a file containing your key.

Then ask: *"What's an Umbreon VMAX worth right now?"* or call `flipzi_account` to see your plan.

## Tools

| Tool | Needs | Units | What it does |
|---|---|---|---|
| `flipzi_account` | any key | 0 | Your plan, allowance used, which tools your plan unlocks |
| `flipzi_list_games` | Free | 1 | Supported games |
| `flipzi_list_sets` | Free | 1 | Sets of a game |
| `flipzi_list_set_cards` | Free | 1 | Cards in a set (gets card ids) |
| `flipzi_search_cards` | Free | 1 | Search by name, or by the set code and number printed on the card |
| `flipzi_lookup_card` | Free | 1 | Flipzi card id from a pokemontcg.io id, Cardmarket idProduct or TCGplayer product id |
| `flipzi_get_card` | Free | 1 | Card details |
| `flipzi_get_price` | Free | 1 | Current price, market and confidence (graded needs Pro) |
| `flipzi_get_prices_bulk` | Basic | 1 per id | Current prices for many cards in one call (25 ids on Basic, 100 Pro, 500 Ultra, 750 Mega) |
| `flipzi_get_history` | Basic | 1 | Daily history (30 days on Basic, longer on Pro+) |
| `flipzi_get_sold_comps` | Pro | 1 | What buyers actually paid on eBay, optionally by seller-stated condition (`nm` to `dmg`), finish and listing language |
| `flipzi_get_marketplace_comps` | Ultra | 1 | Sold comps per eBay site (UK, US, AU, CA, DE, FR, IT, ES) in the site's own currency |
| `flipzi_get_sales` | Ultra | 1 | The individual eBay sales behind the comps: date, site, price as paid, grade, condition, title |
| `flipzi_get_movers` | Ultra | 5 | Biggest gainers/losers for a game |
| `flipzi_search_sealed` | Pro | 1 | Search 7,600+ sealed products (booster boxes, Elite Trainer Boxes, tins, blisters, decks, ...) for Pokémon, Japanese Pokémon, One Piece, Lorcana and Riftbound, with daily Cardmarket and TCGplayer prices |
| `flipzi_get_sealed_cardmarket` | Ultra | 1 | Cardmarket asking prices for a sealed product per language and edition: cheapest and median offer, offers and copies |
| `flipzi_get_box_value` | Pro | 1 | Sealed booster-box price vs the **estimated** value of the cards inside (English Pokémon boxes that pass checks; a range, not a promise) |
| `flipzi_get_cardmarket_conditions` | Ultra | 1 | Cardmarket asking prices per language, finish and Cardmarket grade (Mint to Poor): cheapest and median, with the date read |
| `flipzi_list_indices` | Free | 1 | The Flipzi Index family (per game, `flipzi-100` across games, per set) with each index's value and 1, 7 and 30-day change |
| `flipzi_get_index` | Free | 1 | One index: value, changes and its basket of cards, or its daily history (depth follows your plan) |
| `flipzi_get_value` | Pro (paid only) | 1 | Flipzi Value: one blended value per card, grade and condition, with a low/high band, a confidence and every input behind it |
| `flipzi_match_titles` | Pro (paid only) | 1 per title | Up to 50 eBay-style listing titles matched to Flipzi cards, with a verdict and the top candidates |
| `flipzi_value_collection` | Pro (paid only) | 1 per 10 rows | Value a collection from a CSV export (Collectr, TCGplayer, Dragon Shield, ManaBox, Shiny, PriceCharting) or a list of cards; rows per call up to your plan's bulk cap |
| `flipzi_get_supply` | Ultra | 2 | How much of a card is on offer on Cardmarket per language and grade: offers, copies, cheapest and median ask, seller types, seller countries |
| `flipzi_get_regions` | Ultra (paid only) | 2 | A card's price in each region (EU, US, UK, CA, AU; JP for Japanese cards) in local currency, EUR and USD, with the gap above the cheapest |
| `flipzi_get_grading_value` | Ultra (paid only) | 3 | Is it worth grading? Expected value once graded, the cost and the profit against selling raw, per grading company |
| `flipzi_get_price_gaps` | Ultra (paid only) | 5 | The biggest price gaps between two regions across a game, optionally net of a selling fee and shipping |

"Free" tools work on every key. On a **free key made on flipzi.io/account**, Pro tools work within the monthly allowance and the Ultra tools marked plain *Ultra* a few times a month each; tools marked *paid only* need the paid plan. Keys from a marketplace listing follow that listing's plan.

### Hosted or local: same tools, same price

| | Hosted (`https://mcp.flipzi.io/mcp`) | Local (`npx @flipzitcg/mcp`) |
|---|---|---|
| Cost | Included in every Data API plan, the free one too | Included, open source (MIT) |
| Units | Exactly as in the table above, from your plan's monthly allowance | The same |
| Install | None: a URL and an `Authorization` header | Node.js 18+ |
| Your key | Sent with each request, used for it, never stored or logged | Stays on your machine in `FLIPZI_API_KEY` |
| Limits | Your plan's rate limit, and 60 MCP requests a minute per key | Your plan's rate limit, and a per-run budget (`FLIPZI_MCP_MAX_UNITS`, default 150) |

Requirements are read from the API's own contract (`openapi.yaml`, version in `src/plans.generated.ts`), not guessed. Plans and prices: <https://flipzi.io/api/pricing/?utm_source=npm&utm_medium=directory&utm_campaign=202610_mcp>. **Every tool is always listed.** When your plan does not include one, the tool says so, names the plan that does, links the upgrade, and the refusal costs 0 units.

## Allowance and limits

- One unit per call, except: supply and regions 2, grading value 3, movers and price gaps 5; bulk prices 1 per distinct id, title matching 1 per title, collection valuation 1 per 10 rows. The API counts per account per UTC month; `flipzi_account` shows what is left.
- The free plan allows **5 requests per minute**. A short wait (≤10 s) is retried once automatically; longer waits are reported.
- **Session budget (local only):** this server stops itself after `FLIPZI_MCP_MAX_UNITS` units per run (default 150) so an agent loop cannot burn your month. A bulk call, a batch of titles or a collection is counted before it is sent, so one bigger than what is left of the budget is refused locally. Set `0` for unlimited. Restart the server to reset it.
- Output is capped at about 20 KB per call; search returns 10 cards by default.
- **Hosted:** there is no session budget, because requests share no state; your plan's monthly allowance and per-minute limit apply as usual. `mcp.flipzi.io` also limits each key to 60 MCP requests a minute as a guard.

## Settings (environment variables, local server)

| Variable | Default | |
|---|---|---|
| `FLIPZI_API_KEY` | required | Your key. Never printed or logged. |
| `FLIPZI_MCP_MAX_UNITS` | `150` | Per-run unit budget, `0` = unlimited |
| `FLIPZI_MCP_NO_CLIENT_TAG` | unset | `1` stops sending the client header below |
| `FLIPZI_API_BASE` | `https://data.flipzi.io` | For testing only |

Self-hosting the HTTP transport: `npx -y @flipzitcg/mcp --http` listens on `FLIPZI_MCP_HOST:FLIPZI_MCP_PORT` (default `127.0.0.1:8787`) with `POST /mcp` and `GET /healthz`. It is stateless: each request uses the key in its own `Authorization` or `X-API-Key` header, and the server holds none.

## What is sent, and what Flipzi learns (no hidden telemetry)

- Your requests go to `data.flipzi.io` with your key, exactly as any API client would. **There is no other network call**, no analytics service, no update check, and no remote control.
- Each request carries `User-Agent: flipzi-mcp/<version>` and `X-Flipzi-Client: mcp/<version>` (`mcp-remote/<version>` from the hosted server). Flipzi records only that the call came from the MCP server, so it can count MCP usage and see which plan-locked tools people try. Opt out of the local tag with `FLIPZI_MCP_NO_CLIENT_TAG=1`; everything works the same.
- **Hosted:** `mcp.flipzi.io` passes your key to `data.flipzi.io` for that one request and then drops it. It does not store the key, and its logs hold method, path, status and timing only. Tool arguments reach Flipzi exactly as they would through the API.
- Links this server prints (signup, keys, upgrade) include `utm_source=mcp` so Flipzi can tell that an account started from here. They are plain query parameters you can delete.
- Prompts, conversations and card queries are not sent anywhere except as the API parameters of the call you asked for.

## Troubleshooting

- *"FLIPZI_API_KEY is not set"* — the key is missing from the `env` of your client config; restart the client after editing.
- *"No Flipzi API key was sent"* (hosted) — your client is not sending the `Authorization: Bearer` header; check the `headers` block and reconnect.
- *Tools don't appear in Claude Desktop* — fully quit and reopen; check `~/Library/Logs/Claude/mcp-server-flipzi.log` (macOS) or `%APPDATA%\Claude\logs` (Windows). On Windows, if `npx` fails, install npm globally (`npm install -g npm`).
- *"Not on your plan"* — expected; see the table. Run `flipzi_account`.
- Quote the `request_id` in any error when contacting support. See [SUPPORT.md](SUPPORT.md).

The free plan carries no commercial-use grant. Data is for informational use; see the [API terms](https://flipzi.io/api/terms/). MIT licensed.
