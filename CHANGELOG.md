# Changelog

## 0.6.0 (2026-12-12)
Nine new tools for the Data API 1.34.0 features, on the hosted endpoint and the local server alike (27 tools):
- **`flipzi_get_value`** (Pro, paid only, 1 unit): Flipzi Value, one blended value per card, grade and condition, with its band, confidence and inputs.
- **`flipzi_get_regions`** (Ultra, paid only, 2 units): a card's price per region (EU, US, UK, CA, AU; JP for Japanese cards) in local currency, EUR and USD.
- **`flipzi_get_price_gaps`** (Ultra, paid only, 5 units): the biggest price gaps between two regions across a game, optionally net of a selling fee and shipping.
- **`flipzi_get_grading_value`** (Ultra, paid only, 3 units): expected value once graded, the cost and the profit against selling raw, per grading company.
- **`flipzi_get_supply`** (Ultra, 2 units): Cardmarket offers and copies per language and grade, seller types and countries.
- **`flipzi_list_indices`**, **`flipzi_get_index`** (free, 1 unit): the Flipzi Index family, one index's basket, or its daily history.
- **`flipzi_match_titles`** (Pro, paid only, 1 unit per title): eBay-style listing titles matched to cards.
- **`flipzi_value_collection`** (Pro, paid only, 1 unit per 10 rows): value a collection from a CSV export or a list of cards. A CSV is uploaded as multipart.
- Titles and collection rows count against the local per-run budget before the request is sent, like bulk ids.
- Tool descriptions and `flipzi_account` say which tools a free key cannot sample (paid only), instead of implying every Pro tool works on one.
- `flipzi_get_liquidity` is built but not offered until the Data API switches the liquidity score on.
- Plan requirements regenerated from Data API `openapi.yaml` 1.34.0.

## 0.5.0 (2026-12-10)
- **Hosted endpoint.** `https://mcp.flipzi.io/mcp` serves the same tools over Streamable HTTP, so you connect with a URL and your key instead of installing anything. Send the key as `Authorization: Bearer <key>` (or `X-API-Key`). It is used for that request only, never stored or logged.
- `flipzi-mcp --http` runs the same transport yourself (`FLIPZI_MCP_HOST`, `FLIPZI_MCP_PORT`; `GET /healthz`). Stateless JSON responses, no sessions.
- Hosted calls are tagged `X-Flipzi-Client: mcp-remote/<version>`; stdio keeps `mcp/<version>`.
- Plan requirements regenerated from Data API `openapi.yaml` 1.34.0.

## 0.4.0 (2026-12-03)
- **Free keys.** Tool descriptions no longer say a paid plan is the only way in: a free key made on flipzi.io/account can call the Pro tools within its monthly allowance and the Ultra tools a few times a month. `flipzi_account` says so in `free_key_note` for a free plan.
- **`flipzi_get_price`**: `observation_count` is described as the number of markets quoting the grade, not a number of sales. Graded prices now come from eBay sales first (Data API 1.31.0).
- **`flipzi_get_cardmarket_conditions`**: French (`fr`, Data API 1.27.0).
- **`flipzi_get_sales`**: `best_offer` (`include`, `exclude`, `only`, Data API 1.29.0). `exclude` lists only confirmed prices (best-offer sales with their accepted amount included, Data API 1.30.0), `only` the best-offer sales still at the listed price.
- `examples/agent-demos`: four runnable agent demonstrations with prompts, captures, tests and an MCP gap list (not part of the npm package).

## 0.3.0
- **Search by the codes printed on a card.** `flipzi_search_cards` no longer requires `q`: give `set_code` (with `game`) and/or `number`, as the Data API allows. It refuses locally, at 0 units, when none of `q`, `set_code` or `number` is given, or `set_code` comes without `game`. Search rows now keep `printings_count`, `base_card_id` and `finishes`, so an agent can see that other printings exist.
- **`flipzi_get_sold_comps`**: `condition` (`nm`, `lp`, `mp`, `hp`, `dmg`; seller-stated, Pro and above) and `finish` (`standard`, `reverse_holo`, `first_edition`). `language` is documented with its values and sent upper-case.
- **`flipzi_get_marketplace_comps`** (Ultra, 1 unit): sold comps per eBay site, in the site's own currency (`/v1/cards/{id}/marketplaces`).
- **`flipzi_get_sales`** (Ultra, 1 unit): the individual eBay sales behind the comps (`/v1/cards/{id}/sales`), 20 per page by default.
- **`flipzi_get_prices_bulk`** (Basic and above, 1 unit per distinct id): current prices for many cards in one call (`POST /v1/cards/bulk`). Duplicate ids are sent and charged once, and the per-run budget (`FLIPZI_MCP_MAX_UNITS`) counts every id before the request is sent.
- **`flipzi_lookup_card`** (free, 1 unit): Flipzi card id from a pokemontcg.io id, a Cardmarket idProduct or a TCGplayer product id (`/v1/cards/lookup`).
- Plan requirements regenerated from Data API `openapi.yaml` 1.26.0.
- The repository no longer carries the `mcp-publisher` binary.

## 0.2.1
- `flipzi_search_sealed` is on Pro and above, as the Data API now gates `/v1/sealed` (`sealed_catalog`). 0.2.0 described it as free; on a lower plan it answers with the upgrade link and costs 0 units.

## 0.2.0
- **Sealed products.** `flipzi_search_sealed` (1 unit): search more than 7,600 sealed products, booster boxes, Elite Trainer Boxes, booster bundles, tins, blisters, decks, collections, cases and accessories, for Pokémon, Japanese Pokémon, One Piece, Lorcana and Riftbound, by name, game, type and set, with each product's daily Cardmarket and TCGplayer price (Data API 1.24.0).
- `flipzi_get_sealed_cardmarket` (Ultra and above): Cardmarket asking prices for a sealed product per language and edition.
- `flipzi_get_cardmarket_conditions`: Cardmarket asking prices by language, finish and Cardmarket grade (Data API 1.16.0, Ultra and above).
- `flipzi_get_cardmarket_conditions`: languages `de`, `es`, `it` and `daily_lowest_near_mint` (Data API 1.23.0); `flipzi_get_sold_comps` describes the pooled DE/ES/IT prices.
- Plan requirements regenerated from Data API `openapi.yaml` 1.24.0.
- The Claude Desktop bundle (`.mcpb`) lists every tool.

## 0.1.1
- Repository moved to GitHub: <https://github.com/flipzitcg/flipzi-mcp>.
- `flipzi_get_box_value`: sealed booster-box price vs the estimated value of the contents (Data API 1.12.0, Pro and above).

## 0.1.0
- First release: 10 read-only tools (account, games, sets, set cards, search, card, price, history, sold comps, movers).
- Plan requirements generated from Data API `openapi.yaml` 1.11.0.
- Session unit budget, rate-limit retry, UTM-tagged upgrade links, disclosed `X-Flipzi-Client` header (opt-out).
