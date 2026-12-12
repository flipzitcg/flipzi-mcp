import { z } from 'zod';
import { ApiError, FlipziClient, Meta, Result } from './client.js';
import { keysUrl, signupUrl, tag, pricingUrl } from './links.js';
import { OPS } from './plans.generated.js';
import { planText, unitsOf, unitsText, unlocked, rank } from './plans.js';

export interface ToolOut { text: string; isError?: boolean }
export interface ToolDef {
  name: string;
  op: string; // openapi operationId, the plan requirement is read from it
  title: string;
  description: string;
  shape: z.ZodRawShape;
  run(args: any): Promise<ToolOut>;
}

const MAX_CHARS = 20000;
const uuid = z.string().describe('Flipzi card id (UUID). Get it from flipzi_search_cards or flipzi_list_set_cards.');
const currency = z.enum(['eur', 'usd']).optional().describe('Default eur.');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ok(data: any, meta: Meta, client: FlipziClient): ToolOut {
  const footer: Record<string, unknown> = {};
  if (meta.quotaRemaining !== undefined) footer.monthly_units_remaining_before_this_call = meta.quotaRemaining;
  if (client.budget.max > 0) footer.mcp_session_units_used = `${client.budget.used}/${client.budget.max}`;
  let text = JSON.stringify(data);
  let note = '';
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS);
    note = '\n[output truncated at 20KB: narrow the query (smaller page_size, a game or set filter)]';
  }
  return { text: text + note + '\n' + JSON.stringify({ _flipzi: footer }) };
}

export function fail(e: ApiError, tool: string, remote = false): ToolOut {
  const d = e.details ?? {};
  const rid = e.requestId ? ` (request_id ${e.requestId})` : '';
  const up = (url: string) => tag(url, tool);
  let msg: string;
  switch (e.code) {
    case 'PLAN_FEATURE_LOCKED': {
      const need = d.next_plan ? `The ${d.next_plan} plan includes it.` : 'No purchasable plan adds it for your account.';
      msg = `Not on your plan. ${e.message} Your plan: ${d.your_plan ?? 'unknown'}. ${need}` +
        (d.upgrade_url ? ` Upgrade: ${up(d.upgrade_url)}` : ` Plans: ${pricingUrl(tool)}`) +
        ' Your other tools keep working, and this refusal cost 0 units.';
      break;
    }
    case 'PLAN_DEPTH_EXCEEDED':
      msg = `Your plan's history depth is ${d.your_history_depth ?? 'limited'}; you asked for ${d.requested_period ?? 'more'}. Retry with a shorter period.` +
        (d.upgrade_url ? ` Longer history: ${up(d.upgrade_url)}` : '') + ' (0 units charged)';
      break;
    case 'QUOTA_EXCEEDED':
      msg = `Monthly allowance used up: ${d.used ?? '?'} of ${d.limit ?? '?'} units; resets ${d.resets_at ?? 'on the 1st (UTC)'}.` +
        (d.upgrade_url ? ` More units: ${up(d.upgrade_url)}` : ` Plans: ${pricingUrl(tool)}`);
      break;
    case 'RATE_LIMITED':
      msg = `Rate limit hit (${d.limit_per_min ?? '?'} requests/minute on your plan). Wait ${e.retryAfter ?? d.retry_after ?? 60}s and retry.` +
        (d.upgrade_url ? ` Higher limits: ${up(d.upgrade_url)}` : '');
      break;
    case 'API_KEY_INVALID':
      msg = `The API key was rejected${rid}. Check ${remote ? 'the Authorization: Bearer header your client sends' : 'FLIPZI_API_KEY'} (it starts with fz_live_), or create a key: ${keysUrl(tool)}`;
      break;
    case 'API_KEY_REQUIRED':
      msg = `No API key was accepted. Create a free account and key: ${signupUrl(tool)}`;
      break;
    case 'CARD_NOT_FOUND': case 'INVALID_UUID':
      msg = `${e.message} Use flipzi_search_cards to find a valid card id.`;
      break;
    default:
      msg = `${e.code}: ${e.message}`;
  }
  return { text: msg + (msg.includes('request_id') ? '' : rid), isError: true };
}

const SEALED_TYPES = ['booster_box', 'elite_trainer_box', 'booster_bundle', 'booster_pack', 'blister', 'tin', 'deck', 'collection', 'case', 'accessory', 'other'] as const;
const slimSealed = (p: any) => ({
  id: p.id, name: p.name, game: p.game, type: p.type, set_id: p.set_id,
  prices: Array.isArray(p.prices) ? p.prices.map((x: any) => ({ market: x.market, price: x.price_formatted, updated_at: x.updated_at })) : p.prices,
  cardmarket_offers: p.cardmarket_offers,
});
const slim = (c: any) => ({
  id: c.id, name: c.name, game: c.game, set: c.set, number: c.number, rarity: c.rarity, printing: c.printing_label ?? c.printing ?? undefined,
  // Kept so an agent can see that other printings or finishes of the same card exist.
  printings_count: c.printings_count || undefined, base_card_id: c.base_card_id ?? undefined,
  finishes: Array.isArray(c.finishes) && c.finishes.length ? c.finishes : undefined,
});

// Shared parameters of the sold-comps routes, as openapi.yaml defines them (components/parameters).
const GRADE = z.string().optional().describe('Grade code, e.g. RAW, PSA_10, BGS_9.5. Graded values need the Pro plan.');
const SOLD_LANGUAGES = ['EN', 'JA', 'DE', 'FR', 'IT', 'ES', 'ZH'] as const;
const MARKETPLACES = ['ebay_uk', 'ebay_us', 'ebay_au', 'ebay_ca', 'ebay_de', 'ebay_fr', 'ebay_it', 'ebay_es'] as const;
const finish = z.enum(['standard', 'reverse_holo', 'first_edition']).optional()
  .describe('Which finish to read. Default standard; a finish the card does not have returns an empty result.');
const condition = z.enum(['nm', 'lp', 'mp', 'hp', 'dmg']).optional()
  .describe('Only ungraded copies whose eBay titles state this condition (near mint, lightly/moderately/heavily played, damaged; seller-stated, not verified). Implies grade RAW. Omit for the price across conditions (which leaves out hp and dmg). Pro and above.');
const marketplace = z.enum(MARKETPLACES).optional().describe('Only this eBay site.');
const soldLanguage = (what: string) => z.string().optional().describe(`Listing language: ${SOLD_LANGUAGES.join(', ')}. ${what}`);
const upper = (v: unknown) => (typeof v === 'string' && v ? v.toUpperCase() : undefined);
// The API counts a bulk call by its distinct ids (trimmed, case-insensitive); so does the session budget.
export const distinctIds = (ids: unknown[]): string[] => {
  const seen = new Map<string, string>();
  for (const v of ids) { const s = String(v).trim(); if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s); }
  return [...seen.values()];
};

/** Tools built but not offered yet: their Data API feature is switched off. Remove a name when it ships. */
export const HELD_TOOLS = ['flipzi_get_liquidity'];

/** Rows of a CSV export as the API counts them: non-empty lines after the header (an Excel `sep=` line is skipped). */
export const collectionRows = (csv: string): number => {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length && /^sep=.$/i.test(lines[0].trim())) lines.shift();
  return Math.max(0, lines.length - 1);
};

export function buildTools(client: FlipziClient): ToolDef[] {
  const call = async (
    name: string, op: string, path: string, query: Record<string, any>,
    map: (d: any) => any = (d) => d,
    post?: { body: unknown; units: number; form?: { fields: Record<string, string>; file: { field: string; name: string; text: string } } },
  ): Promise<ToolOut> => {
    if (!client.hasKey) {
      return {
        isError: true,
        text: (client.remote ? 'No Flipzi API key was sent.' : 'FLIPZI_API_KEY is not set.') + ' Flipzi is bring-your-own-key; the free plan needs no card.\n' +
          `1. Create a free account: ${signupUrl(name)}\n2. Create a key: ${keysUrl(name)}\n` +
          (client.remote
            ? '3. Add the header "Authorization: Bearer <your key>" to this server\'s connection in your AI tool and reconnect.'
            : '3. Put it in this server\'s env as FLIPZI_API_KEY and restart your AI tool.'),
      };
    }
    const r: Result = post?.form ? await client.postForm(path, post.form.fields, post.form.file, post.units)
      : post ? await client.post(path, post.body, post.units) : await client.get(path, query, unitsOf(op));
    return r.ok ? ok(map(r.data), r.meta, client) : fail(r.error, name, client.remote);
  };
  const T = (name: string, op: string, title: string, what: string, shape: z.ZodRawShape,
    build: (a: any) => { path: string; query: Record<string, any>; map?: (d: any) => any; error?: string }): ToolDef => ({
    name, op, title,
    description: `${what} ${planText(op)} Cost: ${unitsText(op)}.`,
    shape,
    async run(args: any) {
      const b = build(args);
      if (b.error) return { isError: true, text: b.error };
      return call(name, op, b.path, b.query, b.map);
    },
  });
  const cardPath = (a: any, suffix = '') => `/v1/cards/${encodeURIComponent(a.card_id)}${suffix}`;
  const withCard = (name: string, op: string, title: string, what: string, extra: z.ZodRawShape,
    build: (a: any) => { path: string; query: Record<string, any> }): ToolDef => {
    const t = T(name, op, title, what, { card_id: uuid, ...extra }, build);
    const run = t.run;
    t.run = async (a: any) => UUID_RE.test(String(a.card_id ?? ''))
      ? run(a)
      : { isError: true, text: 'card_id must be a Flipzi card UUID. Call flipzi_search_cards (or flipzi_list_set_cards) first and use the "id" it returns.' };
    return t;
  };

  const tools: ToolDef[] = [
    {
      name: 'flipzi_account', op: 'getUsage', title: 'Flipzi plan and allowance',
      description: 'Shows your Flipzi plan, units used this month and which of these tools your plan unlocks. Free (0 units); works even when the allowance is used up. Call this first if unsure what you can do.',
      shape: {},
      async run() {
        if (!client.hasKey) return call('flipzi_account', 'getUsage', '/v1/meta/usage', {});
        const r = await client.get('/v1/meta/usage', {}, 0);
        if (!r.ok) return fail(r.error, 'flipzi_account', client.remote);
        const u = r.data;
        const tool = (n: string, op: string) => ({ tool: n, needs: OPS[op].min_plan === 'sandbox' ? 'free' : OPS[op].min_plan, available: unlocked(op, u.plan) });
        const ranked = rank(u.plan) >= 0;
        return {
          text: JSON.stringify({
            plan: u.plan, units_used: u.used, units_limit: u.limit, units_remaining: u.remaining,
            resets_in_days: u.resets_in_s ? Math.round(u.resets_in_s / 86400) : undefined,
            mcp_session_units: client.remote ? undefined : `${client.budget.used}/${client.budget.max || 'unlimited'}`,
            tools: [
              tool('flipzi_search_cards', 'searchCards'), tool('flipzi_get_card', 'getCard'), tool('flipzi_get_price', 'getCardPrice'),
              tool('flipzi_list_games', 'listGames'), tool('flipzi_list_sets', 'listSets'), tool('flipzi_list_set_cards', 'listSetCards'),
              tool('flipzi_get_history', 'getCardHistory'), tool('flipzi_get_sold_comps', 'getCardSold'), tool('flipzi_get_movers', 'getMarketMovers'),
              tool('flipzi_search_sealed', 'searchSealed'), tool('flipzi_get_sealed_cardmarket', 'getSealedCardmarket'),
              tool('flipzi_get_box_value', 'getSealedComparisons'), tool('flipzi_get_cardmarket_conditions', 'getCardCardmarketConditions'),
              tool('flipzi_lookup_card', 'lookupCard'), tool('flipzi_get_prices_bulk', 'bulkCardPrices'),
              tool('flipzi_get_marketplace_comps', 'getCardMarketplaces'), tool('flipzi_get_sales', 'getCardSales'),
              tool('flipzi_get_value', 'getCardValue'), tool('flipzi_get_regions', 'getCardRegions'), tool('flipzi_get_price_gaps', 'getMarketGaps'),
              tool('flipzi_get_grading_value', 'getCardGradingValue'), tool('flipzi_get_supply', 'getCardSupply'),
              tool('flipzi_list_indices', 'listIndices'), tool('flipzi_get_index', 'getIndex'),
              tool('flipzi_match_titles', 'parseTitles'), tool('flipzi_value_collection', 'valueCollection'),
            ],
            ...(rank(u.plan) === 0 ? { free_key_note: 'A free key made on flipzi.io/account can also call most Pro tools within its monthly allowance and some Ultra tools a few times a month, even where available is false. Value, regions, price gaps, grading value, title matching and collection valuation are paid only. Free keys from a marketplace listing cannot.' } : {}),
            ...(ranked && rank(u.plan) < rank('ultra') ? { upgrade: tag('https://flipzi.io/account/billing?product=data', 'flipzi_account'), pricing: pricingUrl('flipzi_account') } : {}),
          }),
        };
      },
    },
    T('flipzi_list_games', 'listGames', 'List supported games', 'Lists the trading card games Flipzi covers (use the returned ids as `game` elsewhere).', {},
      () => ({ path: '/v1/catalog/games', query: {} })),
    T('flipzi_list_sets', 'listSets', 'List sets for a game', 'Lists the sets of one game, paginated.', {
      game: z.string().describe('Game id from flipzi_list_games, e.g. "pokemon".'),
      page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(100).optional().describe('Default 25.'),
    }, (a) => ({ path: '/v1/catalog/sets', query: { game: a.game, page: a.page, page_size: a.page_size ?? 25 } })),
    T('flipzi_list_set_cards', 'listSetCards', 'List cards in a set', 'Lists the cards of one set in number order. Use it to get card ids.', {
      set_id: z.string().describe('set_id from flipzi_list_sets.'), game: z.string().describe('Game id.'),
      page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(100).optional().describe('Default 25.'),
    }, (a) => ({
      path: `/v1/catalog/sets/${encodeURIComponent(a.set_id)}/cards`, query: { game: a.game, page: a.page, page_size: a.page_size ?? 25 },
      map: (d: any) => (Array.isArray(d?.data) ? { ...d, data: d.data.map(slim) } : d),
    })),
    T('flipzi_search_cards', 'searchCards', 'Search cards by name, set code or number',
      'Finds cards by name (last word prefix-matched), or by the set code and collector number printed on the card (e.g. game "pokemon", set_code "OBF", number "125"), or both. Give at least one of q, set_code or number. Returns card ids needed by every price tool. `printings_count` means other printings of the card exist.', {
      q: z.string().min(2).optional().describe('Card name, e.g. "charizard ex". Optional when set_code or number is given.'),
      game: z.string().optional().describe('Restrict to one game id. Required with set_code.'),
      set_code: z.string().optional().describe('Set code printed on the card, e.g. "OBF" (English Pokemon) or the set id for other games. Needs game.'),
      set_id: z.string().optional().describe('Restrict to one set_id from flipzi_list_sets.'),
      number: z.string().optional().describe('Collector number; "125", "0125" and "125/197" are the same.'),
      lang: z.string().optional().describe('Card language (en, de, fr, it, es, ja, zh): only cards that sold in that language.'),
      page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(25).optional().describe('Default 10.'),
    }, (a) => {
      const has = (v: unknown) => typeof v === 'string' && v.trim() !== '';
      if (!has(a.q) && !has(a.set_code) && !has(a.number)) {
        return { path: '', query: {}, error: 'Give q (a name), or set_code and/or number. game and set_id narrow a search but cannot start one; to list a whole set use flipzi_list_set_cards.' };
      }
      if (has(a.set_code) && !has(a.game)) {
        return { path: '', query: {}, error: 'set_code needs game: set codes are only unique within a game (e.g. game "pokemon", set_code "OBF").' };
      }
      return {
        path: '/v1/cards/search',
        query: { q: a.q, game: a.game, set_code: a.set_code, set_id: a.set_id, number: a.number, lang: a.lang, page: a.page, page_size: a.page_size ?? 10 },
        map: (d: any) => (Array.isArray(d?.data) ? { ...d, data: d.data.map(slim) } : d),
      };
    }),
    T('flipzi_lookup_card', 'lookupCard', 'Card id from another catalog',
      'Translates an id from another catalog into the Flipzi card id: a pokemontcg.io id (e.g. "sv3-125", English Pokemon), a Cardmarket idProduct (any game; may return several cards bound to one product) or a TCGplayer product id (the number in tcgplayer.com/product/<id>). Give exactly one. An id Flipzi cannot verify answers CARD_NOT_FOUND.', {
      pokemontcg_id: z.string().optional().describe('pokemontcg.io card id, <set id>-<number>, e.g. "sv3-125".'),
      cardmarket_id: z.number().int().positive().optional().describe('Cardmarket idProduct, e.g. 273752.'),
      tcgplayer_id: z.string().regex(/^[1-9][0-9]{0,9}$/).optional().describe('TCGplayer product id, digits only, e.g. "254761".'),
    }, (a) => {
      const given = (['pokemontcg_id', 'cardmarket_id', 'tcgplayer_id'] as const).filter((k) => a[k] !== undefined && a[k] !== '');
      if (given.length !== 1) return { path: '', query: {}, error: 'Give exactly one of pokemontcg_id, cardmarket_id or tcgplayer_id.' };
      return { path: '/v1/cards/lookup', query: { [given[0]]: a[given[0]] } };
    }),
    withCard('flipzi_get_card', 'getCard', 'Card details', 'Card metadata and variants (no prices).', {},
      (a) => ({ path: cardPath(a), query: {} })),
    withCard('flipzi_get_price', 'getCardPrice', 'Current price', 'Current price for a card, with the market it came from and a confidence rating. Raw (ungraded) by default; graded values need the Pro plan. observation_count (Ultra) counts the markets quoting that grade, not sales.', {
      currency, grade: z.string().optional().describe('e.g. RAW (default) or PSA_10 (Pro+).'),
    }, (a) => ({ path: cardPath(a, '/price'), query: { currency: a.currency, grade: a.grade } })),
    withCard('flipzi_get_sold_comps', 'getCardSold', 'Sold comparisons', 'What buyers actually paid on eBay for a card: blended sold comps, or for language DE, ES and IT one pool of that language\'s sales on every eBay site (valuation_type pooled_comps). Filter by seller-stated condition and by finish (reverse holo, 1st edition) to compare like with like. For one eBay site use flipzi_get_marketplace_comps; for the individual sales, flipzi_get_sales.', {
      currency, grade: GRADE, language: soldLanguage('Default: the card\'s own language.'), finish, condition,
    }, (a) => ({ path: cardPath(a, '/sold'), query: { currency: a.currency, grade: a.grade, language: upper(a.language), finish: a.finish, condition: a.condition } })),
    withCard('flipzi_get_marketplace_comps', 'getCardMarketplaces', 'Sold comps per eBay site',
      'The flipzi_get_sold_comps blend broken apart per eBay site (ebay_uk, ebay_us, ebay_au, ebay_ca, ebay_de, ebay_fr, ebay_it, ebay_es): each site\'s median, sample size, 30-day range and last sale, with `native` in the currency that site quoted next to the converted price. A site missing from the answer had no qualifying sales. Every listing language is returned unless you pass language; ebay_de/fr/it/es have no EN rows.', {
      currency, grade: GRADE, language: soldLanguage('Default: every language.'), marketplace, finish, condition,
    }, (a) => ({ path: cardPath(a, '/marketplaces'), query: { currency: a.currency, grade: a.grade, language: upper(a.language), marketplace: a.marketplace, finish: a.finish, condition: a.condition } })),
    withCard('flipzi_get_sales', 'getCardSales', 'Individual eBay sales',
      'The completed eBay sales behind the sold comps, one row per sale, newest first: date, site, price as paid (`native`) and converted, grade, seller-stated condition, title, best_offer_accepted and price_confirmed (false: a best offer at the listed price, the buyer may have paid less). Use it to judge a thin sample. Only sellers based in the site\'s own country are listed.', {
      currency, grade: GRADE, language: soldLanguage('Default: every language.'), marketplace,
      period: z.enum(['7d', '30d', '90d', '6m', '1y', 'all']).optional().describe('How far back, within your plan\'s history depth. Default 90d.'),
      finish, condition,
      best_offer: z.enum(['include', 'exclude', 'only']).optional().describe('Best-offer sales carry the accepted amount on ebay_us, ebay_uk and ebay_de where eBay has it (price_confirmed true), else the listed price. exclude lists only confirmed prices, only the best-offer sales still at the listed price. Default include.'),
      page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(50).optional().describe('Default 20.'),
    }, (a) => ({ path: cardPath(a, '/sales'), query: { currency: a.currency, grade: a.grade, language: upper(a.language), marketplace: a.marketplace, period: a.period, finish: a.finish, condition: a.condition, best_offer: a.best_offer, page: a.page, page_size: a.page_size ?? 20 } })),
    withCard('flipzi_get_cardmarket_conditions', 'getCardCardmarketConditions', 'Cardmarket prices by condition',
      'What Cardmarket sellers ask for a card per language, finish and Cardmarket grade (MT Mint, NM, EX Excellent, GD Good, LP Light Played, PL Played, PO Poor): the cheapest visible offer and the median of the visible offers, in EUR, with the date the page was read. `coverage` says whether there is data: covered, no_offers, stale (older than 60 days, no figure) or not_covered (Pokemon EN/JP and One Piece singles from EUR 2 are covered, and German, Spanish and Italian copies of English Pokemon cards from EUR 5 Near Mint). `daily_lowest_near_mint` adds the cheapest Near Mint copy in German, Spanish and Italian from Cardmarket\'s daily figures. Cardmarket grades are not eBay conditions; `us_grade` is only a rough hint. Asking prices, not sales: use flipzi_get_sold_comps for what sold.', {
      language: z.enum(['en', 'ja', 'de', 'es', 'it', 'fr']).optional().describe('Only this Cardmarket language. Default: every language the card has.'),
      seller_country: z.string().optional().describe('Only offers from sellers in these countries: ISO codes, comma-separated (e.g. "DE" or "DE,AT"), or "eu" for the 27 EU states. The answer then lists seller_country and per-language offers_matched. Default: sellers anywhere.'),
    }, (a) => ({ path: cardPath(a, '/cardmarket'), query: { language: a.language, seller_country: a.seller_country } })),
    withCard('flipzi_get_history', 'getCardHistory', 'Price history', 'Daily price history and summary. Depth depends on plan (Basic 30 days, Pro and above all).', {
      period: z.enum(['7d', '30d', '90d', '6m', '1y', 'all']).optional().describe('Default 30d.'), currency, grade: z.string().optional(),
    }, (a) => ({ path: cardPath(a, '/history'), query: { period: a.period, currency: a.currency, grade: a.grade } })),
    T('flipzi_get_movers', 'getMarketMovers', 'Market movers', 'Biggest price gainers/losers for a game over a window. Costs 5 units per call: use sparingly.', {
      game: z.string().describe('Game id.'), window: z.enum(['24h', '7d', '30d']).optional().describe('Default 7d.'),
      direction: z.enum(['gainers', 'losers', 'both']).optional(), limit: z.number().int().min(1).max(100).optional().describe('Per direction. Default 10.'),
      set_id: z.string().optional(), currency,
    }, (a) => ({ path: '/v1/market/movers', query: { game: a.game, window: a.window, direction: a.direction, limit: a.limit ?? 10, set_id: a.set_id, currency: a.currency } })),
    T('flipzi_search_sealed', 'searchSealed', 'Search sealed products',
      'Searches 7,600+ sealed products (booster boxes, Elite Trainer Boxes, booster bundles, tins, blisters, decks, collections, cases, accessories) for Pokemon, Japanese Pokemon, One Piece, Lorcana and Riftbound. Each row has its `type`, its daily prices (`cardmarket` = lowest listed price on Cardmarket, `tcgplayer` = TCGplayer market price; a price older than 7 days is left out) and `cardmarket_offers` (true when flipzi_get_sealed_cardmarket has offer figures). Asking prices, not sales: sealed products have no eBay sold prices here.', {
      q: z.string().optional().describe('Words in the product name, each prefix-matched, e.g. "destined rivals".'),
      game: z.string().optional().describe('Game id, e.g. "pokemon", "pokemon-jp", "onepiece", "lorcana", "riftbound".'),
      type: z.enum(SEALED_TYPES).optional().describe('Product type, e.g. elite_trainer_box or booster_box.'),
      set_id: z.string().optional().describe('Sealed set slug, e.g. "destined-rivals".'),
      priced: z.boolean().optional().describe('true: only products with a current price.'),
      currency, page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(50).optional().describe('Default 20.'),
    }, (a) => ({
      path: '/v1/sealed',
      query: { q: a.q, game: a.game, type: a.type, set_id: a.set_id, priced: a.priced === undefined ? undefined : String(a.priced), currency: a.currency, page: a.page, page_size: a.page_size ?? 20 },
      map: (d: any) => (Array.isArray(d?.data) ? { ...d, data: d.data.map(slimSealed) } : d),
    })),
    T('flipzi_get_sealed_cardmarket', 'getSealedCardmarket', 'Cardmarket offers for a sealed product',
      'What Cardmarket sellers ask for a sealed product, per language and edition (standard, first_edition): the cheapest and median visible offer, offers and copies, in EUR. `coverage` is covered, no_offers, stale or not_covered (English Pokemon sealed from EUR 10 is covered; flipzi_search_sealed marks those rows cardmarket_offers: true).', {
      sealed_id: z.string().describe('Sealed product id (UUID) from flipzi_search_sealed.'),
      seller_country: z.string().optional().describe('Only offers from sellers in these countries: ISO codes, comma-separated, or "eu". Default: anywhere.'),
    }, (a) => ({ path: `/v1/sealed/${encodeURIComponent(a.sealed_id)}/cardmarket`, query: { seller_country: a.seller_country } })),
    T('flipzi_get_box_value', 'getSealedComparisons', 'Booster box value', 'Sealed booster-box price vs the ESTIMATED value of the cards inside (English Pokemon boxes that pass Flipzi checks). Values are a low/base/high range at CardMarket EUR prices; pull rates are estimates, so this is not a promise about any one box. Omit `set` to list every published box; pass a box `set` slug (from the list) for its top cards and history.', {
      set: z.string().optional().describe('Box slug from the list, e.g. "paldea-evolved". Omit to list all published boxes.'),
      history_days: z.number().int().min(1).max(365).optional().describe('With `set`: days of history. Default 90.'),
    }, (a) => a.set
      ? { path: `/v1/sealed/comparisons/${encodeURIComponent(a.set)}`, query: { history_days: a.history_days } }
      : { path: '/v1/sealed/comparisons', query: { game: 'pokemon' } }),
    // ---- Data API 1.34.0 -----------------------------------------------------------------------
    withCard('flipzi_get_value', 'getCardValue', 'Flipzi Value',
      'One blended value for a card, grade and condition: eBay sales on eight sites, auction results and TCGplayer\'s sales-based price weighted above asking prices, with an 80% low/high band, a 0-100 confidence and every input with its weight. value is null when the evidence is thin, and reason says why (no_evidence, insufficient_weight, low_confidence, below_serving_gate, stale). An estimate, not a sale price; methodology at flipzi.io/api/flipzi-value/.', {
      currency, grade: GRADE,
      condition: z.enum(['nm', 'lp', 'mp', 'hp', 'dmg']).optional().describe('RAW only. Default nm.'),
    }, (a) => ({ path: cardPath(a, '/value'), query: { currency: a.currency, grade: a.grade, condition: a.condition } })),
    withCard('flipzi_get_regions', 'getCardRegions', 'Price per region',
      'A card\'s price in each region where it trades: EU (Cardmarket, eBay DE/FR/IT/ES), US (TCGplayer, eBay US), UK, CA, AU (their eBay sites) and JP (Japanese cards only: Cardmarket\'s Japanese listings and TCGplayer\'s Japanese category). Each region has its value in local currency (minor units; whole yen for JPY), EUR and USD, basis (sold, aggregate or asking), evidence_count, as_of and gap_pct above the cheapest region. Built from the Flipzi Value inputs; empty regions with a reason when the card has no served Value. Near Mint only.', {
      grade: GRADE,
    }, (a) => ({ path: cardPath(a, '/regions'), query: { grade: a.grade } })),
    T('flipzi_get_price_gaps', 'getMarketGaps', 'Biggest price gaps between regions',
      'Cards of one game that cost noticeably more in one region than another, biggest gap first: buy region, sell region, both prices with basis and evidence_count, gap_pct/gap_cents and, with sell_fee_pct and ship_cents, the net gap after them. Floors: buy price 300 EUR cents and a 5% gap; gaps above 300% are left out as mismatches. Prefer min_evidence 3 or more and check basis before trusting a gap. Rebuilt once a day. Costs 5 units per page: use sparingly.', {
      game: z.string().describe('Game id, e.g. "pokemon".'),
      buy_region: z.enum(['EU', 'US', 'UK', 'CA', 'AU', 'JP']).optional().describe('JP only for pokemon-jp and onepiece-jp.'),
      sell_region: z.enum(['EU', 'US', 'UK', 'CA', 'AU', 'JP']).optional().describe('Must differ from buy_region.'),
      min_gap_pct: z.number().min(5).optional().describe('From 5 (default). Compared with the net gap when costs are set.'),
      min_value_cents: z.number().int().min(300).optional().describe('Buy price in EUR cents, from 300 (default).'),
      min_evidence: z.number().int().min(1).optional().describe('Both sides at least this evidence_count. Default 1.'),
      sell_fee_pct: z.number().min(0).max(50).optional().describe('Selling fee on the sell side, percent. Default 0.'),
      ship_cents: z.number().int().min(0).max(100000).optional().describe('Shipping to the sell region, in cents of currency. Default 0.'),
      sort: z.enum(['gap_pct', 'gap_cents', 'buy_value', 'evidence']).optional().describe('Descending. Default gap_pct.'),
      currency, limit: z.number().int().min(1).max(100).optional().describe('Default 10.'),
      cursor: z.string().optional().describe('next_cursor from the previous page of the same query.'),
    }, (a) => ({ path: '/v1/market/gaps', query: {
      game: a.game, buy_region: a.buy_region, sell_region: a.sell_region, min_gap_pct: a.min_gap_pct, min_value_cents: a.min_value_cents,
      min_evidence: a.min_evidence, sell_fee_pct: a.sell_fee_pct, ship_cents: a.ship_cents, sort: a.sort, currency: a.currency,
      limit: a.limit ?? 10, cursor: a.cursor,
    } })),
    withCard('flipzi_get_grading_value', 'getCardGradingValue', 'Is it worth grading?',
      'Per grading company: the expected sale value once graded, the grading cost and the expected profit against selling the card raw, with every grade\'s price and profit, the break-even grade and a 0-100 confidence. Pass assumed_grade (the grade you expect, 1-10 in half points) for an expected value and profit. A decision aid built from published prices, not advice: the real grade, sale price and charges will differ.', {
      currency,
      assumed_grade: z.string().optional().describe('e.g. "9" or "9.5". Without it: each grade\'s profit only.'),
      declared_value: z.number().int().min(1).optional().describe('Declared value in cents of currency. Default the expected sale value.'),
      shipping: z.number().int().min(0).max(100000).optional().describe('Shipping per card, both ways, in cents. Default 2000.'),
      insurance_pct: z.number().min(0).max(10).optional().describe('Percent of the declared value. Default 1.'),
      selling_fee_pct: z.number().min(0).max(50).optional().describe('Marketplace fee on both the graded and the raw sale. Default 0.'),
    }, (a) => ({ path: cardPath(a, '/grading-value'), query: {
      currency: a.currency, assumed_grade: a.assumed_grade, declared_value: a.declared_value, shipping: a.shipping,
      insurance_pct: a.insurance_pct, selling_fee_pct: a.selling_fee_pct,
    } })),
    withCard('flipzi_get_supply', 'getCardSupply', 'Cardmarket supply',
      'How much of a card is on offer on Cardmarket, per language and per finish and Cardmarket grade (MT to PO): offers and copies, cheapest and median ask, seller types and the countries most offers ship from, with Cardmarket\'s available_items and when the page was read. Counts cover the visible offers only (page_capped true: there are more, all dearer), count offers not sellers, and are refreshed about monthly.', {
      language: z.enum(['en', 'ja', 'de', 'es', 'it', 'fr']).optional().describe('Only this language. Default every language.'),
      condition: z.enum(['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO']).optional().describe('Only this Cardmarket grade.'),
    }, (a) => ({ path: cardPath(a, '/supply'), query: { language: a.language, condition: a.condition } })),
    T('flipzi_list_indices', 'listIndices', 'Flipzi Index list',
      'The Flipzi Index family with each index\'s latest value and 1, 7 and 30-day change: per game (pokemon-500, onepiece-100, mtg-500, lorcana-100), flipzi-100 across games, and per set. Equal-weighted baskets of RAW singles, rebalanced monthly, every index starting at 1000. Use a slug with flipzi_get_index.', {
      game: z.string().optional().describe('Only this game\'s indices.'),
      kind: z.enum(['game', 'set', 'cross']).optional(),
    }, (a) => ({ path: '/v1/indices', query: { game: a.game, kind: a.kind } })),
    T('flipzi_get_index', 'getIndex', 'One Flipzi Index',
      'One index: its latest value and changes, the methodology and its basket (cards with weight, rank and basis price; the first 25 unless you ask for more). With history_period, the published daily values instead (depth follows your plan, as for card history).', {
      slug: z.string().describe('Index slug from flipzi_list_indices, e.g. "pokemon-500" or "flipzi-100".'),
      history_period: z.enum(['7d', '30d', '90d', '6m', '1y', 'all']).optional().describe('Return the daily history for this period instead of the basket.'),
      basket_size: z.number().int().min(0).max(500).optional().describe('How many basket cards to return. Default 25.'),
    }, (a) => a.history_period
      ? { path: `/v1/indices/${encodeURIComponent(a.slug)}/history`, query: { period: a.history_period } }
      : { path: `/v1/indices/${encodeURIComponent(a.slug)}`, query: {}, map: (d: any) => {
          const cards = d?.data?.constituents?.cards;
          if (!Array.isArray(cards)) return d;
          const n = a.basket_size ?? 25;
          return { ...d, data: { ...d.data, constituents: { ...d.data.constituents, cards: cards.slice(0, n), cards_total: cards.length } } };
        } }),
    {
      name: 'flipzi_get_prices_bulk', op: 'bulkCardPrices', title: 'Current prices for many cards',
      description: `Current prices for many cards in one call (ids per call: Basic 25, Pro 100, Ultra 500, Mega 750), same figures as flipzi_get_price. Ids may be Flipzi UUIDs or pokemontcg.io ids ("sv3-125"); unknown ids come back in not_found. ${planText('bulkCardPrices')} Cost: 1 unit per distinct id, counted against this session's unit budget before the request is sent: a batch bigger than what is left of it (FLIPZI_MCP_MAX_UNITS, default 150) is refused without a request.`,
      shape: {
        card_ids: z.array(z.string()).min(1).max(1000).describe('Card ids (UUIDs from flipzi_search_cards, or pokemontcg.io ids). Duplicates are sent and charged once.'),
        currency, grade: GRADE,
      },
      async run(a: any) {
        const ids = distinctIds(Array.isArray(a.card_ids) ? a.card_ids : []);
        if (!ids.length) return { isError: true, text: 'card_ids is empty. Get ids from flipzi_search_cards or flipzi_list_set_cards.' };
        const body: Record<string, unknown> = { card_ids: ids };
        if (a.currency) body.currency = a.currency;
        if (a.grade) body.grade = a.grade;
        return call('flipzi_get_prices_bulk', 'bulkCardPrices', '/v1/cards/bulk', {}, (d) => d, { body, units: ids.length });
      },
    },
    {
      name: 'flipzi_match_titles', op: 'parseTitles', title: 'Match listing titles to cards',
      description: `Send up to 50 eBay-style listing titles and get, for each, the Flipzi card it is: the parsed game, number, set, grade, language, condition and finish, a verdict (exact, likely, ambiguous, none), the card and the top candidates. The matcher Flipzi prices sold comps with. ${planText('parseTitles')} Cost: 1 unit per title, counted against this session's unit budget before the request is sent.`,
      shape: {
        titles: z.array(z.string().min(1).max(300)).min(1).max(50).describe('Listing titles, answered in this order.'),
        game: z.string().optional().describe('Game id. Default: read from each title.'),
        marketplace: z.enum(MARKETPLACES).optional().describe('The site the titles come from. Default ebay_us.'),
      },
      async run(a: any) {
        const titles = Array.isArray(a.titles) ? a.titles.filter((t: unknown) => typeof t === 'string' && t.trim() !== '') : [];
        if (!titles.length) return { isError: true, text: 'titles is empty.' };
        const body: Record<string, unknown> = { titles };
        if (a.game) body.game = a.game;
        if (a.marketplace) body.marketplace = a.marketplace;
        return call('flipzi_match_titles', 'parseTitles', '/v1/parse-title', {}, (d) => d, { body, units: titles.length });
      },
    },
    {
      name: 'flipzi_value_collection', op: 'valueCollection', title: 'Value a collection',
      description: `Values a collection: give either csv (the text of a CSV export from Collectr, TCGplayer, Dragon Shield, ManaBox, Shiny, PriceCharting or Flipzi's template) or items (a list of {name, set, number, condition, grade, qty}). Each row comes back matched to a Flipzi card with how sure the match is, unit and line value in EUR and USD, rows that matched nothing with the reason, and totals. Rows per call: your plan's bulk cap (Pro 100, Ultra 500, Mega 750). Nothing is stored. ${planText('valueCollection')} Cost: 1 unit per 10 rows (minimum 1), counted against this session's unit budget before the request is sent.`,
      shape: {
        csv: z.string().max(2_000_000).optional().describe('The CSV file\'s text, header row included.'),
        source: z.enum(['flipzi', 'collectr', 'shiny', 'manabox', 'dragonshield', 'tcgplayer', 'pricecharting']).optional().describe('With csv: which app wrote it. Default: read from the header row.'),
        items: z.array(z.object({
          name: z.string().optional(), set: z.string().optional(), number: z.string().optional(),
          condition: z.string().optional(), grade: z.string().optional(), qty: z.number().int().min(1).optional(),
        })).min(1).optional().describe('The cards, instead of csv. Each needs a name.'),
      },
      async run(a: any) {
        const hasCsv = typeof a.csv === 'string' && a.csv.trim() !== '';
        const hasItems = Array.isArray(a.items) && a.items.length > 0;
        if (hasCsv === hasItems) return { isError: true, text: 'Give exactly one of csv (the file text) or items (a list of cards).' };
        const rows = hasCsv ? collectionRows(a.csv) : a.items.length;
        if (rows < 1) return { isError: true, text: 'The CSV has a header but no rows.' };
        const units = Math.max(1, Math.ceil(rows / 10));
        if (hasCsv) {
          const fields: Record<string, string> = a.source ? { source: a.source } : {};
          return call('flipzi_value_collection', 'valueCollection', '/v1/collections/value', {}, (d) => d,
            { body: undefined, units, form: { fields, file: { field: 'file', name: 'collection.csv', text: a.csv } } });
        }
        return call('flipzi_value_collection', 'valueCollection', '/v1/collections/value', {}, (d) => d, { body: { items: a.items }, units });
      },
    },
    // Built, not registered until the Data API turns LIQUIDITY_ENABLED on (HELD_TOOLS).
    withCard('flipzi_get_liquidity', 'getCardLiquidity', 'Liquidity score',
      'How fast a card actually sells, 0-100, for one grade, with the components behind it: completed sales per 7, 30 and 90 days on eBay and at auction houses, weeks of the last 13 with a sale, visible Cardmarket supply with the days to clear it, and the ask-to-sold spread.', {
      grade: GRADE,
    }, (a) => ({ path: cardPath(a, '/liquidity'), query: { grade: a.grade } })),
  ];
  return tools.filter((t) => !HELD_TOOLS.includes(t.name));
}
