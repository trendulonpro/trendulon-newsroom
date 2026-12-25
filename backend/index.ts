import {
  router,
  json,
  error,
  requireAuth,
  db,
  increment,
} from '@appdeploy/sdk';
import type {
  AuthUser,
  RouterContext,
  RouterMiddleware,
  RouterResponse,
} from '@appdeploy/sdk';

type Role = 'owner' | 'editor' | 'contributor';
type Rec = Record<string, unknown>;
interface Member {
  email: string;
  role: Role;
  status: string;
  userId?: string;
  name?: string;
  invitedAt?: number;
  joinedAt?: number;
  lastActiveAt?: number;
}
interface Access {
  id: string;
  member: Member;
}
interface Entry {
  title: string;
  url: string;
  description: string;
  publishedAt: number | null;
}
interface Source {
  name: string;
  url: string;
  type: string;
  categories: string[];
  enabled: boolean;
  status: string;
  articleCount: number;
  createdAt: number;
}
interface Result {
  sourceId: string;
  name: string;
  status: string;
  httpStatus?: number;
  entries: number;
  inWindow: number;
  durationMs: number;
  error?: string;
  items: Entry[];
}
interface Card {
  id: string;
  h: string;
  cat: string;
  c: number[];
  pubs: string[];
  ac: number;
  first: number;
  last: number;
  chg: number;
  chgText: string;
  upd: number;
  t: string;
}
interface Art {
  id: string;
  title: string;
  url: string;
  publisher: string;
  publishedAt: number | null;
}
interface StoryDoc extends Card {
  articles: Art[];
}
interface ArticleDoc {
  id: string;
  sourceId: string;
  publisher: string;
  title: string;
  url: string;
  description: string;
  publishedAt: number | null;
  retrievedAt: number;
  storyId: string;
}
interface State {
  status: string;
  updatedAt: number;
  updatedBy: string;
  history: Array<{ at: number; by: string; action: string }>;
}
interface Ranking {
  weights: Record<string, number>;
  minScore: number;
  updatedAt?: number;
  updatedBy?: string;
}
interface Work {
  card: Card;
  set: Set<string>;
  isNew: boolean;
  touched: boolean;
  fresh: ArticleDoc[];
  newPubs: string[];
  novel: boolean;
  bumped: boolean;
}

const OWNERS = ['charlesdom009@gmail.com'];
const HOUR = 3600000;
const MAX_BYTES = 3000000;
const TOP_N = 15;
const GDELT_Q =
  '(war OR election OR earthquake OR flood OR protest OR ceasefire OR outbreak OR sanctions OR economy) sourcelang:english';
const WKEYS = [
  'significance',
  'human',
  'freshness',
  'evidence',
  'audience',
  'underreported',
  'explainer',
  'visual',
];
const WLABELS: Record<string, string> = {
  significance: 'Global or regional significance',
  human: 'Human impact and public importance',
  freshness: 'Freshness and urgency',
  evidence: 'Evidence strength',
  audience: 'Audience relevance',
  underreported: 'Underreported value and originality',
  explainer: 'Explainer potential',
  visual: 'Visual storytelling potential',
};
const DEFAULT_WEIGHTS: Record<string, number> = {
  significance: 20,
  human: 20,
  freshness: 15,
  evidence: 15,
  audience: 10,
  underreported: 10,
  explainer: 5,
  visual: 5,
};
const CATEGORIES = [
  'World',
  'Africa',
  'Nigeria',
  'Politics',
  'Conflicts',
  'Disasters',
  'Security',
  'Technology',
  'Artificial intelligence',
  'Business',
  'Economics',
  'Science',
  'Health',
  'Climate',
  'Environment',
  'Gaming',
  'Entertainment',
  'Sports',
];

const SEED: Array<[string, string, string, string, string[]]> = [
  [
    'bbc_world',
    'BBC News World',
    'rss',
    'https://feeds.bbci.co.uk/news/world/rss.xml',
    ['World'],
  ],
  [
    'aljazeera',
    'Al Jazeera',
    'rss',
    'https://www.aljazeera.com/xml/rss/all.xml',
    ['World'],
  ],
  [
    'guardian_world',
    'The Guardian World',
    'rss',
    'https://www.theguardian.com/world/rss',
    ['World'],
  ],
  ['dw', 'DW', 'rss', 'https://rss.dw.com/rdf/rss-en-all', ['World']],
  [
    'france24',
    'France 24',
    'rss',
    'https://www.france24.com/en/rss',
    ['World'],
  ],
  [
    'sky_world',
    'Sky News World',
    'rss',
    'https://feeds.skynews.com/feeds/rss/world.xml',
    ['World'],
  ],
  [
    'africanews',
    'Africanews',
    'rss',
    'https://www.africanews.com/feed/rss',
    ['Africa'],
  ],
  [
    'premium_times',
    'Premium Times',
    'rss',
    'https://www.premiumtimesng.com/feed',
    ['Nigeria'],
  ],
  [
    'channels',
    'Channels Television',
    'rss',
    'https://www.channelstv.com/feed/',
    ['Nigeria'],
  ],
  [
    'un_news',
    'UN News',
    'rss',
    'https://news.un.org/feed/subscribe/en/news/all/rss.xml',
    ['World', 'Health'],
  ],
  [
    'who',
    'World Health Organization',
    'rss',
    'https://www.who.int/rss-feeds/news-english.xml',
    ['Health'],
  ],
  [
    'techcrunch',
    'TechCrunch',
    'rss',
    'https://techcrunch.com/feed/',
    ['Technology'],
  ],
  ['nasa', 'NASA', 'rss', 'https://www.nasa.gov/feed/', ['Science']],
  ['gdelt', 'GDELT global monitor', 'gdelt', GDELT_Q, ['World']],
];

const STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'after',
  'over',
  'into',
  'amid',
  'says',
  'say',
  'said',
  'will',
  'have',
  'has',
  'are',
  'was',
  'were',
  'its',
  'their',
  'his',
  'her',
  'new',
  'news',
  'what',
  'how',
  'why',
  'who',
  'when',
  'about',
  'more',
  'than',
  'just',
  'can',
  'could',
  'would',
  'not',
  'but',
  'out',
  'all',
  'one',
  'two',
  'you',
  'your',
  'they',
  'them',
  'been',
  'being',
  'also',
]);
const PREFIX = ['live', 'watch', 'video', 'breaking', 'analysis', 'opinion'];
const ALIAS: Record<string, string> = {
  'bbc.com': 'bbc.co.uk',
  'bbci.co.uk': 'bbc.co.uk',
};
const OFFICIAL = ['un.org', 'who.int', 'nasa.gov', 'europa.eu'];
const TIER1 = [
  'bbc.co.uk',
  'reuters.com',
  'apnews.com',
  'theguardian.com',
  'aljazeera.com',
  'dw.com',
  'france24.com',
];
const SIG_WORDS = [
  'war',
  'attack',
  'election',
  'president',
  'prime minister',
  'earthquake',
  'tsunami',
  'hurricane',
  'flood',
  'outbreak',
  'pandemic',
  'ceasefire',
  'sanction',
  'coup',
  'summit',
  'missile',
  'invasion',
  'treaty',
  'parliament',
  'verdict',
  'inflation',
  'recession',
  'crash',
  'nuclear',
  'hostage',
  'resign',
  'collapse',
];
const HUMAN_WORDS = [
  'killed',
  'dead',
  'death',
  'dies',
  'injur',
  'wounded',
  'hospital',
  'evacuat',
  'displaced',
  'famine',
  'hunger',
  'rescue',
  'missing',
  'victim',
  'homeless',
  'refugee',
  'poverty',
  'rent',
  'housing',
  'wages',
  'prices',
  'school',
  'children',
  'strike',
  'protest',
];
const EXPLAIN_WORDS = [
  'law',
  'ban',
  'policy',
  'rules',
  'explained',
  'why',
  'how',
  'tax',
  'budget',
  'vote',
  'court',
  'bill',
  'decree',
  'reform',
  'regulation',
];
const VISUAL_WORDS = [
  'storm',
  'flood',
  'fire',
  'launch',
  'protest',
  'crash',
  'rescue',
  'satellite',
  'rocket',
  'volcano',
  'wildfire',
  'explosion',
  'rally',
  'march',
  'landslide',
];
const YOUTH_WORDS = [
  'student',
  'young',
  'youth',
  'tiktok',
  'social media',
  'gaming',
  'music',
  'football',
  'jobs',
  'university',
  'phone',
];
const CAT_RULES: Array<[string, string[]]> = [
  ['Nigeria', ['nigeria', 'lagos', 'abuja', 'tinubu', 'naira']],
  [
    'Disasters',
    [
      'earthquake',
      'tsunami',
      'hurricane',
      'flood',
      'wildfire',
      'volcano',
      'landslide',
      'cyclone',
      'typhoon',
    ],
  ],
  [
    'Conflicts',
    [
      'war',
      'missile',
      'ceasefire',
      'airstrike',
      'invasion',
      'troops',
      'hostage',
      'gaza',
      'ukraine',
      'militia',
    ],
  ],
  [
    'Politics',
    [
      'election',
      'minister',
      'president',
      'parliament',
      'senate',
      'congress',
      'vote',
      'government',
      'coalition',
    ],
  ],
  [
    'Health',
    [
      'outbreak',
      'virus',
      'vaccine',
      'hospital',
      'disease',
      'cholera',
      'measles',
    ],
  ],
  ['Climate', ['climate', 'emissions', 'heatwave', 'carbon', 'global warming']],
  [
    'Artificial intelligence',
    [
      ' ai ',
      'openai',
      'chatgpt',
      'anthropic',
      'artificial intelligence',
      'chatbot',
    ],
  ],
  [
    'Technology',
    [
      'tech',
      'apple',
      'google',
      'microsoft',
      'cyber',
      'software',
      'smartphone',
      'startup',
    ],
  ],
  [
    'Business',
    [
      'company',
      'shares',
      'stocks',
      'bank',
      'profit',
      'merger',
      'market',
      'economy',
    ],
  ],
  ['Science', ['scientist', 'research', 'nasa', 'space', 'telescope']],
  ['Gaming', ['gaming', 'playstation', 'xbox', 'nintendo', 'esports']],
  [
    'Entertainment',
    [
      'film',
      'movie',
      'album',
      'celebrity',
      'netflix',
      'box office',
      'concert',
      'singer',
    ],
  ],
  [
    'Sports',
    [
      'football',
      'premier league',
      'fifa',
      'nba',
      'olympic',
      'tennis',
      'cricket',
      'champions league',
    ],
  ],
  [
    'Africa',
    [
      'africa',
      'kenya',
      'ghana',
      'ethiopia',
      'sudan',
      'senegal',
      'uganda',
      'egypt',
      'zimbabwe',
      'tanzania',
      'zambia',
      'malawi',
      'mozambique',
      'somalia',
      'rwanda',
      'burundi',
      'cameroon',
      'congo',
      'libya',
      'tunisia',
      'algeria',
      'morocco',
      'angola',
      'namibia',
      'botswana',
      'sahel',
      'nairobi',
      'kampala',
      'accra',
      'dakar',
      'addis ababa',
      'khartoum',
      'mogadishu',
      'kinshasa',
      'harare',
      'lusaka',
      'kigali',
      'johannesburg',
      'cape town',
      'pretoria',
      'south africa',
    ],
  ],
];

class FeedError extends Error {
  kind: string;
  constructor(kind: string, msg: string) {
    super(msg);
    this.kind = kind;
  }
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function cyrb53(str: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function idFor(s: string): string {
  return cyrb53(s, 1) + cyrb53(s, 2);
}

function randomToken(bytes: number): string {
  const g = globalThis as unknown as {
    crypto: { getRandomValues(a: Uint8Array): Uint8Array };
  };
  const arr = g.crypto.getRandomValues(new Uint8Array(bytes));
  let out = '';
  for (let i = 0; i < arr.length; i++)
    out += (arr[i] < 16 ? '0' : '') + arr[i].toString(16);
  return out;
}

function bodyOf(ctx: RouterContext): Rec {
  return ctx.body && typeof ctx.body === 'object' ? (ctx.body as Rec) : {};
}

async function audit(by: string, action: string, details: Rec): Promise<void> {
  try {
    await db.add('audit', [{ at: Date.now(), by, action, details }]);
  } catch {
    console.warn('audit write failed');
  }
}

// ---------- access control ----------
async function resolveAccess(user: AuthUser): Promise<Access | null> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) return null;
  const id = idFor(email);
  const [found] = await db.get<Member>('members', [id], { consistent: true });
  let member = found;
  if (!member && OWNERS.indexOf(email) >= 0) {
    member = {
      email,
      role: 'owner',
      status: 'active',
      userId: user.userId,
      name: user.name || '',
      joinedAt: Date.now(),
      lastActiveAt: Date.now(),
    };
    await db.tx.add('members', [{ id, ...member }]);
  }
  if (!member || member.status !== 'active') return null;
  if (Date.now() - (member.lastActiveAt || 0) > 600000) {
    member.lastActiveAt = Date.now();
    await db.tx.update(
      'members',
      [
        {
          id,
          record: {
            lastActiveAt: member.lastActiveAt,
            userId: user.userId,
            name: user.name || member.name || '',
          },
        },
      ],
      { patch: true }
    );
  }
  return { id, member };
}

type Perm = 'read' | 'act' | 'scan' | 'sources' | 'team' | 'settings';
const PERMS: Record<Perm, Role[]> = {
  read: ['owner', 'editor', 'contributor'],
  act: ['owner', 'editor'],
  scan: ['owner', 'editor'],
  sources: ['owner'],
  team: ['owner'],
  settings: ['owner'],
};

function guarded(
  perm: Perm,
  fn: (ctx: RouterContext, a: Access) => Promise<RouterResponse>
): RouterMiddleware[] {
  return [
    requireAuth(),
    async ctx => {
      const a = await resolveAccess(ctx.user as AuthUser);
      if (!a) return error('This account has no newsroom access', 403);
      if (PERMS[perm].indexOf(a.member.role) < 0)
        return error('Your role cannot do this', 403);
      return fn(ctx, a);
    },
  ];
}

// ---------- safe fetching ----------
function validateUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('Invalid URL');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:')
    throw new Error('Only http and https URLs are allowed');
  if (u.username || u.password)
    throw new Error('URLs with credentials are not allowed');
  const host = u.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.indexOf('.') < 0
  )
    throw new Error('Private or local hosts are not allowed');
  const parts = host.split('.');
  const allNum =
    parts.length === 4 &&
    parts.every(p => p.length > 0 && p.length < 4 && !isNaN(Number(p)));
  if (allNum || host.indexOf(':') >= 0 || host.charAt(0) === '[')
    throw new Error('IP addresses are not allowed');
  if (u.port && u.port !== '80' && u.port !== '443')
    throw new Error('Custom ports are not allowed');
  return u;
}

async function safeFetch(
  rawUrl: string,
  timeoutMs: number
): Promise<{ status: number; text: string }> {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const u = validateUrl(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(u.toString(), {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'TrendulonNewsroom/1.0 (private editorial tool)',
          Accept:
            'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*',
        },
      });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, u).toString();
        continue;
      }
      if (Number(res.headers.get('content-length') || 0) > MAX_BYTES)
        throw new Error('Response too large');
      const text = (await res.text()).slice(0, MAX_BYTES);
      return { status: res.status, text };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

// ---------- feed parsing (no regex, defensive) ----------
function rep(s: string, a: string, b: string): string {
  return s.split(a).join(b);
}

function isWs(ch: string): boolean {
  return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t';
}

function decode(s: string): string {
  let o = rep(rep(s, '<![CDATA[', ''), ']]>', '');
  o = rep(o, '&lt;', '<');
  o = rep(o, '&gt;', '>');
  o = rep(o, '&quot;', String.fromCharCode(34));
  o = rep(o, '&#39;', String.fromCharCode(39));
  o = rep(o, '&apos;', String.fromCharCode(39));
  o = rep(o, '&nbsp;', ' ');
  o = rep(o, '&#8217;', String.fromCharCode(8217));
  return rep(o, '&amp;', '&');
}

function stripTags(s: string): string {
  const d = decode(s);
  let out = '';
  let depth = 0;
  for (let i = 0; i < d.length; i++) {
    const ch = d.charAt(i);
    if (ch === '<') depth++;
    else if (ch === '>') {
      if (depth > 0) depth--;
      out += ' ';
    } else if (depth === 0) out += isWs(ch) ? ' ' : ch;
  }
  return out.replace(/[\u2600-\u27BF\u2B50\u2B55\uFE0F\u200D\u{1F000}-\u{1FAFF}]/gu, '').split(' ').filter(Boolean).join(' ');
}

function blocksOf(xml: string, name: string): string[] {
  const lower = xml.toLowerCase();
  const open = '<' + name;
  const close = '</' + name + '>';
  const out: string[] = [];
  let from = 0;
  while (out.length < 300) {
    const s = lower.indexOf(open, from);
    if (s < 0) break;
    const next = lower.charAt(s + open.length);
    const e = lower.indexOf(close, s);
    if (e < 0) break;
    if (next === '>' || isWs(next)) out.push(xml.slice(s, e));
    from = e + close.length;
  }
  return out;
}

function tag(block: string, name: string): string {
  const lower = block.toLowerCase();
  const open = '<' + name.toLowerCase();
  let from = 0;
  while (true) {
    const s = lower.indexOf(open, from);
    if (s < 0) return '';
    const next = lower.charAt(s + open.length);
    if (next === '>' || isWs(next) || next === '/') {
      const gt = lower.indexOf('>', s);
      if (gt < 0) return '';
      if (lower.charAt(gt - 1) === '/') return '';
      const e = lower.indexOf('</' + name.toLowerCase() + '>', gt);
      return e < 0 ? '' : block.slice(gt + 1, e);
    }
    from = s + open.length;
  }
}

function attrOf(piece: string, name: string): string {
  const i = piece.indexOf(name + '=');
  if (i < 0) return '';
  const q = piece.charAt(i + name.length + 1);
  const e = piece.indexOf(q, i + name.length + 2);
  return e < 0 ? '' : piece.slice(i + name.length + 2, e);
}

function linkOf(block: string): string {
  const t = stripTags(tag(block, 'link'));
  if (t) return t;
  const parts = block.split('<link');
  for (let i = 1; i < parts.length; i++) {
    const piece = parts[i].slice(0, parts[i].indexOf('>') + 1);
    const rel = attrOf(piece, 'rel');
    if (!rel || rel === 'alternate') {
      const h = attrOf(piece, 'href');
      if (h) return h;
    }
  }
  return '';
}

function parseFeed(xml: string): Entry[] | null {
  let blocks = blocksOf(xml, 'item');
  if (blocks.length === 0) blocks = blocksOf(xml, 'entry');
  if (blocks.length === 0) {
    const l = xml.slice(0, 2000).toLowerCase();
    return l.indexOf('<rss') >= 0 ||
      l.indexOf('<feed') >= 0 ||
      l.indexOf('<rdf:rdf') >= 0
      ? []
      : null;
  }
  const out: Entry[] = [];
  for (const b of blocks) {
    const title = stripTags(tag(b, 'title'));
    const url = linkOf(b);
    if (!title || !url) continue;
    const desc = stripTags(
      tag(b, 'description') || tag(b, 'summary') || tag(b, 'content')
    ).slice(0, 400);
    const d =
      tag(b, 'pubDate') ||
      tag(b, 'published') ||
      tag(b, 'updated') ||
      tag(b, 'dc:date');
    const ts = Date.parse(stripTags(d));
    out.push({
      title,
      url,
      description: desc,
      publishedAt: isNaN(ts) ? null : ts,
    });
  }
  return out;
}

function parseGdelt(text: string): Entry[] {
  let data: {
    articles?: Array<{ url?: string; title?: string; seendate?: string }>;
  };
  try {
    data = JSON.parse(text);
  } catch {
    throw new FeedError(
      text.toLowerCase().indexOf('limit') >= 0 ? 'rate_limited' : 'parse_error',
      text.slice(0, 120)
    );
  }
  const out: Entry[] = [];
  for (const a of data.articles || []) {
    if (!a.url || !a.title) continue;
    const s = a.seendate || '';
    const ts =
      s.length >= 15
        ? Date.UTC(
            Number(s.slice(0, 4)),
            Number(s.slice(4, 6)) - 1,
            Number(s.slice(6, 8)),
            Number(s.slice(9, 11)),
            Number(s.slice(11, 13)),
            Number(s.slice(13, 15))
          )
        : NaN;
    out.push({
      title: a.title,
      url: a.url,
      description: '',
      publishedAt: isNaN(ts) ? null : ts,
    });
  }
  return out;
}

async function fetchSource(
  src: Source & { id: string },
  hours: number
): Promise<{ r: Result; all: Entry[] }> {
  const started = Date.now();
  const cutoff = started - hours * HOUR;
  const base = {
    sourceId: src.id,
    name: src.name,
    entries: 0,
    inWindow: 0,
    items: [] as Entry[],
  };
  const fail = (status: string, msg: string, http?: number) => ({
    r: {
      ...base,
      status,
      httpStatus: http,
      durationMs: Date.now() - started,
      error: msg,
    },
    all: [] as Entry[],
  });
  try {
    let url = src.url;
    if (src.type === 'gdelt')
      url =
        'https://api.gdeltproject.org/api/v2/doc/doc?query=' +
        encodeURIComponent(src.url) +
        '&mode=artlist&maxrecords=75&format=json&sort=datedesc&timespan=' +
        hours +
        'h';
    const { status, text } = await safeFetch(
      url,
      src.type === 'gdelt' ? 12000 : 9000
    );
    if (status === 429)
      return fail('rate_limited', 'Rate limited by the provider', status);
    if (status === 401 || status === 403)
      return fail('access_denied', 'Access denied by the publisher', status);
    if (status >= 400) return fail('http_error', 'HTTP ' + status, status);
    let entries: Entry[];
    if (src.type === 'gdelt') entries = parseGdelt(text);
    else {
      const parsed = parseFeed(text);
      if (parsed === null)
        return fail(
          'invalid_feed',
          'Response is not an RSS or Atom feed',
          status
        );
      entries = parsed;
    }
    const inWin = entries.filter(
      e => e.publishedAt === null || e.publishedAt >= cutoff
    );
    return {
      r: {
        ...base,
        status: entries.length ? 'ok' : 'ok_empty',
        httpStatus: status,
        entries: entries.length,
        inWindow: inWin.length,
        durationMs: Date.now() - started,
        items: entries.slice(0, 8),
      },
      all: inWin,
    };
  } catch (e) {
    if (e instanceof FeedError) return fail(e.kind, e.message);
    const err = e as { name?: string; message?: string };
    if (err.name === 'AbortError') return fail('timeout', 'Request timed out');
    return fail('network_error', err.message || 'Network error');
  }
}

// ---------- text, clustering, scoring ----------
function cleanTitle(t: string): string {
  let s = t.trim();
  const colon = s.indexOf(':');
  if (
    colon > 0 &&
    colon < 12 &&
    PREFIX.indexOf(s.slice(0, colon).toLowerCase()) >= 0
  )
    s = s.slice(colon + 1).trim();
  const bar = s.lastIndexOf(' | ');
  if (bar > 0 && s.length - bar < 40) s = s.slice(0, bar);
  return s;
}

function tokenize(title: string): string[] {
  const norm = cleanTitle(title).normalize('NFD').toLowerCase();
  let buf = '';
  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    if (code >= 768 && code <= 879) continue;
    const ch = norm.charAt(i);
    buf += (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') ? ch : ' ';
  }
  const out: string[] = [];
  for (const w of buf.split(' ')) {
    if (w.length < 3 || STOP.has(w)) continue;
    const s = w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w;
    if (out.indexOf(s) < 0) out.push(s);
  }
  return out;
}

function canon(raw: string): string {
  try {
    const u = new URL(raw);
    const keep: string[] = [];
    u.searchParams.forEach((v, k) => {
      if (
        k.indexOf('utm_') !== 0 &&
        k.indexOf('at_') !== 0 &&
        k !== 'ocid' &&
        k !== 'xtor' &&
        k !== 'cmp'
      )
        keep.push(k + '=' + v);
    });
    keep.sort();
    let p = u.pathname;
    while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    return (
      u.hostname.toLowerCase() + p + (keep.length ? '?' + keep.join('&') : '')
    );
  } catch {
    return raw;
  }
}

function pubKey(raw: string): string {
  try {
    let h = new URL(raw).hostname.toLowerCase();
    if (h.indexOf('www.') === 0) h = h.slice(4);
    if (ALIAS[h]) return ALIAS[h];
    const p = h.split('.');
    if (p.length <= 2) return h;
    const sl = p[p.length - 2];
    const n =
      sl === 'co' || sl === 'com' || sl === 'org' || sl === 'gov' || sl === 'ac'
        ? 3
        : 2;
    return p.slice(-n).join('.');
  } catch {
    return 'unknown';
  }
}

function hits(text: string, list: string[]): number {
  let n = 0;
  for (const w of list) if (text.indexOf(w) >= 0) n++;
  return n;
}

// Whole-word matching for categories. Words of 3 letters or fewer must match exactly (so war does not match software or award);
// longer words match from the start of a word (so ghana also matches ghanaian). Entries with spaces match as plain text.
function hitsWord(text: string, list: string[]): number {
  let n = 0;
  for (const w of list) {
    if (/^[a-z0-9]+$/.test(w)) {
      const re = new RegExp('\\b' + w + (w.length <= 3 ? '(s|es|ed|ing)?\\b' : ''));
      if (re.test(text)) n++;
    } else if (text.indexOf(w) >= 0) n++;
  }
  return n;
}

// A regional feed must never decide a story's region by itself: with no keyword in the text, these fall back to World.
const REGION_ONLY = ['Africa', 'Nigeria'];

function detectCategory(text: string, fallback: string): string {
  const t = ' ' + text.toLowerCase() + ' ';
  for (const [cat, words] of CAT_RULES) if (hitsWord(t, words) > 0) return cat;
  const fb = fallback || 'World';
  return REGION_ONLY.indexOf(fb) >= 0 ? 'World' : fb;
}

function computeCrit(text: string, cat: string, pubs: string[]): number[] {
  const catSig: Record<string, number> = {
    Conflicts: 15,
    Disasters: 12,
    Politics: 8,
    World: 5,
    Security: 8,
    Economics: 6,
    Business: 4,
  };
  const sig = clamp(
    25 +
      9 * Math.min(pubs.length, 6) +
      8 * hits(text, SIG_WORDS) +
      (catSig[cat] || 0)
  );
  const human = clamp(
    15 +
      12 * hits(text, HUMAN_WORDS) +
      (['Disasters', 'Conflicts', 'Health', 'Security'].indexOf(cat) >= 0
        ? 15
        : 0)
  );
  const official = pubs.some(p => OFFICIAL.indexOf(p) >= 0) ? 12 : 0;
  const tier = pubs.some(p => TIER1.indexOf(p) >= 0) ? 8 : 0;
  const evid = clamp(4 + 16 * pubs.length + official + tier);
  const aud = clamp(
    40 +
      ([
        'Africa',
        'Nigeria',
        'Technology',
        'Artificial intelligence',
        'Gaming',
        'Entertainment',
        'Sports',
        'Climate',
      ].indexOf(cat) >= 0
        ? 25
        : 0) +
      10 * hits(text, YOUTH_WORDS)
  );
  const under = clamp(
    80 -
      12 * (pubs.length - 1) +
      ([
        'Africa',
        'Nigeria',
        'Health',
        'Climate',
        'Science',
        'Environment',
      ].indexOf(cat) >= 0
        ? 15
        : 0) -
      (evid < 30 ? 10 : 0)
  );
  const expl = clamp(35 + 15 * hits(text, EXPLAIN_WORDS));
  const vis = clamp(
    35 + 12 * hits(text, VISUAL_WORDS) + (cat === 'Disasters' ? 10 : 0)
  );
  return [sig, human, evid, aud, under, expl, vis];
}

function freshScore(last: number, now: number): number {
  const h = Math.max(0, (now - last) / HOUR);
  if (h <= 1) return 100;
  return clamp(100 - ((h - 1) * 100) / 47);
}

function breakdown(c: Card, fresh: number, w: Record<string, number>) {
  const v: Record<string, number> = {
    significance: c.c[0],
    human: c.c[1],
    freshness: fresh,
    evidence: c.c[2],
    audience: c.c[3],
    underreported: c.c[4],
    explainer: c.c[5],
    visual: c.c[6],
  };
  return WKEYS.map(k => ({
    key: k,
    label: WLABELS[k],
    weight: w[k],
    score: v[k],
    contribution: Math.round(((v[k] * w[k]) / 100) * 10) / 10,
  }));
}

function rowOf(c: Card, st: State | null, rk: Ranking, now: number) {
  const fresh = freshScore(c.last, now);
  const parts = breakdown(c, fresh, rk.weights);
  const score = Math.round(parts.reduce((a, p) => a + p.contribution, 0));
  const ageFirst = (now - c.first) / HOUR;
  const ageLast = (now - c.last) / HOUR;
  const pc = c.pubs.length;
  const breaking =
    ageFirst <= 8 &&
    ageLast <= 4 &&
    (pc >= 3 || (pc >= 2 && c.c[0] >= 70)) &&
    (c.c[0] >= 55 || c.c[1] >= 55);
  const developing = !breaking && c.upd > 0 && now - c.chg <= 24 * HOUR;
  const status = st ? st.status : 'discovered';
  return {
    id: c.id,
    headline: c.h,
    category: c.cat,
    score,
    provisional: pc < 2,
    sig: c.c[0],
    human: c.c[1],
    fresh,
    publisherCount: pc,
    articleCount: c.ac,
    publishers: c.pubs.slice(0, 4),
    firstReportedAt: c.first,
    lastArticleAt: c.last,
    changeAt: c.chg,
    changeText: c.chgText,
    updateCount: c.upd,
    breaking,
    developing,
    status,
    newDevelopment:
      !!st && st.status === 'rejected' && c.upd > 0 && c.chg > st.updatedAt,
  };
}

async function getRanking(): Promise<Ranking> {
  const [r] = await db.get<Ranking>('settings', ['ranking']);
  return r && r.weights ? r : { weights: DEFAULT_WEIGHTS, minScore: 25 };
}

// ---------- scan pipeline ----------
async function runScan(hours: number, email: string): Promise<Rec> {
  const startedAt = Date.now();
  const srcList = await db.list<Source>('sources', { limit: 200 });
  const byId: Record<string, Source> = {};
  for (const s of srcList.items) byId[s.id] = s;
  const active = srcList.items.filter(s => s.enabled);
  const fetched = await Promise.all(active.map(s => fetchSource(s, hours)));
  const results = fetched.map(f => f.r);

  const cand: ArticleDoc[] = [];
  const seen = new Set<string>();
  let retrieved = 0;
  for (const f of fetched) {
    retrieved += f.all.length;
    for (const e of f.all) {
      const id = idFor(canon(e.url));
      if (seen.has(id)) continue;
      seen.add(id);
      cand.push({
        id,
        sourceId: f.r.sourceId,
        publisher: pubKey(e.url),
        title: e.title,
        url: e.url,
        description: e.description,
        publishedAt: e.publishedAt,
        retrievedAt: startedAt,
        storyId: '',
      });
    }
  }

  let error: string | undefined;
  let newCount = 0;
  let newStories = 0;
  let updatedStories = 0;
  const perSource: Record<string, number> = {};
  try {
    const fresh: ArticleDoc[] = [];
    for (let i = 0; i < cand.length; i += 400) {
      const chunk = cand.slice(i, i + 400);
      const found = await db.get<ArticleDoc>(
        'articles',
        chunk.map(a => a.id)
      );
      chunk.forEach((a, j) => {
        if (!found[j]) fresh.push(a);
      });
    }
    const [idx] = await db.get<{ entries: Card[] }>('meta', ['story_index']);
    const works: Work[] = (idx ? idx.entries : []).map(card => ({
      card,
      set: new Set(card.t.split(' ').filter(Boolean)),
      isNew: false,
      touched: false,
      fresh: [],
      newPubs: [],
      novel: false,
      bumped: false,
    }));
    fresh.sort(
      (a, b) => (a.publishedAt || startedAt) - (b.publishedAt || startedAt)
    );
    for (const a of fresh) {
      const toks = tokenize(a.title);
      const when = a.publishedAt || startedAt;
      let best: Work | null = null;
      let bestShared = 0;
      if (toks.length >= 3) {
        for (const w of works) {
          let shared = 0;
          for (const t of toks) if (w.set.has(t)) shared++;
          if (
            shared >= 3 &&
            shared / Math.min(toks.length, w.set.size) >= 0.5 &&
            shared > bestShared
          ) {
            best = w;
            bestShared = shared;
          }
        }
      }
      if (best) {
        const c = best.card;
        a.storyId = c.id;
        best.touched = true;
        best.fresh.push(a);
        if (c.pubs.indexOf(a.publisher) < 0) {
          if (c.pubs.length < 16) c.pubs.push(a.publisher);
          best.newPubs.push(a.publisher);
        }
        let novel = 0;
        for (const t of toks)
          if (!best.set.has(t)) {
            novel++;
            if (best.set.size < 16) best.set.add(t);
          }
        if (novel >= 2) best.novel = true;
        c.ac += 1;
        c.first = Math.min(c.first, when);
        c.last = Math.max(c.last, when);
      } else {
        const src = byId[a.sourceId];
        const card: Card = {
          id: 's_' + a.id,
          h: cleanTitle(a.title) || a.title,
          cat: detectCategory(
            a.title + ' ' + a.description,
            src && src.categories[0] ? src.categories[0] : 'World'
          ),
          c: [0, 0, 0, 0, 0, 0, 0],
          pubs: [a.publisher],
          ac: 1,
          first: when,
          last: when,
          chg: startedAt,
          chgText: '',
          upd: 0,
          t: '',
        };
        a.storyId = card.id;
        works.push({
          card,
          set: new Set(toks.slice(0, 16)),
          isNew: true,
          touched: true,
          fresh: [a],
          newPubs: [],
          novel: false,
          bumped: false,
        });
      }
    }

    const touched = works.filter(w => w.touched);
    const docs: Record<string, StoryDoc | null> = {};
    const oldIds = touched.filter(w => !w.isNew).map(w => w.card.id);
    for (let i = 0; i < oldIds.length; i += 200) {
      const part = oldIds.slice(i, i + 200);
      const got = await db.get<StoryDoc>('stories', part);
      part.forEach((id, j) => {
        docs[id] = got[j];
      });
    }
    const writes: StoryDoc[] = [];
    for (const w of touched) {
      const c = w.card;
      if (!w.isNew && (w.newPubs.length > 0 || w.novel)) {
        c.upd += 1;
        c.chg = startedAt;
        c.chgText =
          w.fresh.length +
          ' new report' +
          (w.fresh.length === 1 ? '' : 's') +
          (w.newPubs.length
            ? ' from ' + w.newPubs.slice(0, 3).join(', ')
            : '') +
          (w.novel ? '; wording suggests new details' : '');
        w.bumped = true;
        updatedStories++;
      }
      if (w.isNew) newStories++;
      c.t = Array.from(w.set).join(' ');
      const prev = docs[c.id];
      const arts: Art[] = w.fresh.map(a => ({
        id: a.id,
        title: a.title,
        url: a.url,
        publisher: a.publisher,
        publishedAt: a.publishedAt,
      }));
      const all = (prev ? prev.articles : []).concat(arts).slice(-40);
      const text =
        ' ' +
        all.map(a => a.title).join(' ') +
        ' ' +
        w.fresh.map(a => a.description).join(' ') +
        ' ';
      c.c = computeCrit(text.toLowerCase(), c.cat, c.pubs);
      writes.push({ ...c, articles: all });
    }
    for (let i = 0; i < writes.length; i += 40) {
      await db.tx.update(
        'stories',
        writes
          .slice(i, i + 40)
          .map(d => ({ id: d.id, record: d as unknown as Rec }))
      );
    }

    const arts = fresh.filter(a => a.storyId);
    for (let i = 0; i < arts.length; i += 150) {
      const res = await db.tx.add(
        'articles',
        arts.slice(i, i + 150).map(a => a as unknown as Rec)
      );
      res.forEach((r, j) => {
        if (r) {
          newCount++;
          const s = arts[i + j].sourceId;
          perSource[s] = (perSource[s] || 0) + 1;
        }
      });
    }

    works.sort((a, b) => b.card.last - a.card.last);
    let keep = works.slice(0, 220).map(w => w.card);
    const rest = works.slice(220, 420).map(w => w.card.id);
    if (rest.length) {
      const sts = await db.get<State>('story_state', rest);
      const extra: Card[] = [];
      works.slice(220, 420).forEach((w, j) => {
        const s = sts[j];
        if (
          s &&
          ['selected', 'saved', 'research_queued'].indexOf(s.status) >= 0 &&
          extra.length < 40
        )
          extra.push(w.card);
      });
      keep = keep.concat(extra);
    }
    // Repair: a story tagged with a region its headline does not support goes back to what the headline says.
    for (const kc of keep) {
      if (REGION_ONLY.indexOf(kc.cat) >= 0) {
        const fixed = detectCategory(kc.h, '');
        if (fixed !== kc.cat) kc.cat = fixed;
      }
    }
    while (JSON.stringify(keep).length > 230000 && keep.length > 50) keep.pop();
    await db.tx.update('meta', [
      { id: 'story_index', record: { updatedAt: Date.now(), entries: keep } },
    ]);
  } catch (e) {
    error =
      'Scan stopped before finishing: ' +
      ((e as { message?: string }).message || 'database error') +
      '. Results already saved were kept.';
    console.error(error);
  }

  const ok = results.filter(
    r => r.status === 'ok' || r.status === 'ok_empty'
  ).length;
  const scan = {
    startedAt,
    completedAt: Date.now(),
    status: error ? 'partial' : ok === results.length ? 'completed' : 'partial',
    windowHours: hours,
    articlesRetrieved: retrieved,
    newArticles: newCount,
    newStories,
    updatedStories,
    sourcesOk: ok,
    sourcesFailed: results.length - ok,
    results: results.map(r => ({
      sourceId: r.sourceId,
      name: r.name,
      status: r.status,
      httpStatus: r.httpStatus,
      entries: r.entries,
      inWindow: r.inWindow,
      durationMs: r.durationMs,
      error: r.error,
    })),
    error,
    by: email,
  };
  const patches = results.map(r => {
    const good = r.status === 'ok' || r.status === 'ok_empty';
    const rec: Rec = {
      lastAttemptAt: startedAt,
      status: r.status,
      lastError: r.error || null,
      lastHttpStatus: r.httpStatus || null,
      lastEntries: r.entries,
      lastDurationMs: r.durationMs,
      lastSample: r.items,
      articleCount: increment(perSource[r.sourceId] || 0),
    };
    if (good) rec.lastSuccessAt = startedAt;
    return { id: r.sourceId, record: rec };
  });
  try {
    if (patches.length) await db.tx.update('sources', patches, { patch: true });
    await db.tx.update('meta', [
      { id: 'latest_scan', record: scan as unknown as Rec },
    ]);
    await db.add('scans', [{ ...scan, results: [] }]);
  } catch (e) {
    console.error(
      'scan bookkeeping failed',
      (e as { message?: string }).message
    );
  }
  return scan as unknown as Rec;
}

const SEED2: Array<[string, string, string, string, string[]]> = [
  ['bbc_africa', 'BBC News Africa', 'rss', 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', ['Africa']],
  ['allafrica', 'AllAfrica', 'rss', 'https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf', ['Africa']],
  ['punch_ng', 'Punch Nigeria', 'rss', 'https://punchng.com/feed/', ['Nigeria']],
  ['vanguard_ng', 'Vanguard Nigeria', 'rss', 'https://www.vanguardngr.com/feed/', ['Nigeria']],
  ['thecable_ng', 'TheCable Nigeria', 'rss', 'https://www.thecable.ng/feed', ['Nigeria']],
  ['mg_za', 'Mail and Guardian South Africa', 'rss', 'https://mg.co.za/feed/', ['Africa']],
  ['news24_za', 'News24 South Africa', 'rss', 'https://feeds.news24.com/articles/news24/TopStories/rss', ['Africa']],
  ['myjoy_gh', 'MyJoyOnline Ghana', 'rss', 'https://www.myjoyonline.com/feed/', ['Africa']],
  ['npr_world', 'NPR World', 'rss', 'https://feeds.npr.org/1004/rss.xml', ['World']],
  ['nyt_world', 'The New York Times World', 'rss', 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', ['World']],
  ['abc_intl', 'ABC News International', 'rss', 'https://abcnews.go.com/abcnews/internationalheadlines', ['World']],
  ['cbs_world', 'CBS News World', 'rss', 'https://www.cbsnews.com/latest/rss/world', ['World']],
  ['cnbc_world', 'CNBC World', 'rss', 'https://www.cnbc.com/id/100727362/device/rss/rss.html', ['Business']],
];

async function ensureSeedV2(): Promise<void> {
  const [made] = await db.tx.add('meta', [{ id: 'seeded_v2', at: Date.now() }]);
  if (!made) return;
  await db.tx.add(
    'sources',
    SEED2.map(([id, name, type, url, cats]) => ({
      id,
      name,
      type,
      url,
      categories: cats,
      enabled: true,
      status: 'untested',
      articleCount: 0,
      createdAt: Date.now(),
      createdBy: 'system',
    }))
  );
}

async function ensureSeed(): Promise<void> {
  const [made] = await db.tx.add('meta', [{ id: 'seeded_v1', at: Date.now() }]);
  if (!made) {
    await ensureSeedV2();
    return;
  }
  await db.tx.add(
    'sources',
    SEED.map(([id, name, type, url, cats]) => ({
      id,
      name,
      type,
      url,
      categories: cats,
      enabled: true,
      status: 'untested',
      articleCount: 0,
      createdAt: Date.now(),
      createdBy: 'system',
    }))
  );
  await ensureSeedV2();
}

const EMAIL_OK = (e: string) =>
  e.length < 200 &&
  e.indexOf('@') > 0 &&
  e.indexOf('.', e.indexOf('@')) > 0 &&
  e.indexOf(' ') < 0;

import { allPart2Routes, runVoiceFixtures, runBackgroundJobs } from './scriptlab';

export const voiceTest = async () => {
  try {
    await runVoiceFixtures();
  } catch (e) {
    console.log('VOICETEST ERROR ' + ((e as { message?: string }).message || 'unknown'));
  }
  return { statusCode: 200 };
};

async function recordRun(entry: Record<string, unknown>): Promise<void> {
  try {
    const [cur] = await db.get<{ runs: Array<Record<string, unknown>> }>('meta', ['schedule_runs']);
    const runs = [entry].concat(cur ? cur.runs : []).slice(0, 20);
    await db.tx.update('meta', [{ id: 'schedule_runs', record: { runs } }]);
  } catch {
    console.warn('could not record scheduled run');
  }
}

export const bgWorker = async () => {
  try {
    await runBackgroundJobs();
  } catch (e) {
    console.log('BGWORKER ERROR ' + ((e as { message?: string }).message || 'unknown'));
  }
  return { statusCode: 200 };
};

export const scheduledScan = async (event: { type: string; name: string; payload?: { windowHours?: number } }) => {
  const started = Date.now();
  try {
    const [cfg] = await db.get<{ enabled?: boolean }>('settings', ['schedule']);
    if (!cfg || !cfg.enabled) return { statusCode: 200 };
    const [lock] = await db.get<{ startedAt: number }>('meta', ['scan_lock'], { consistent: true });
    if (lock && lock.startedAt && started - lock.startedAt < 180000) {
      await recordRun({ at: started, status: 'skipped', note: 'Another scan was already running' });
      return { statusCode: 200 };
    }
    await ensureSeed();
    await db.tx.update('meta', [{ id: 'scan_lock', record: { startedAt: started } }]);
    try {
      const scan = (await runScan((event.payload && event.payload.windowHours) || 3, 'scheduler')) as Record<string, unknown>;
      await recordRun({ at: started, status: String(scan.status), newArticles: scan.newArticles, newStories: scan.newStories, updatedStories: scan.updatedStories, sourcesOk: scan.sourcesOk, sourcesFailed: scan.sourcesFailed, note: scan.error || '' });
    } finally {
      await db.tx.update('meta', [{ id: 'scan_lock', record: { startedAt: 0 } }]);
    }
  } catch (e) {
    await recordRun({ at: started, status: 'failed', note: (e as { message?: string }).message || 'unknown error' });
  }
  return { statusCode: 200 };
};

export const handler = router({
  ...allPart2Routes({ guarded, safeFetch, stripTags, bodyOf, audit, tokenize, detectCategory, computeCrit, cleanTitle, pubKey }),
  'GET /api/me': [
    requireAuth(),
    async ctx => {
      const u = ctx.user as AuthUser;
      const a = await resolveAccess(u);
      if (!a) return json({ access: false, email: u.email || '' });
      return json({
        access: true,
        email: a.member.email,
        role: a.member.role,
        name: a.member.name || u.name || '',
      });
    },
  ],

  'POST /api/invites/accept': [
    requireAuth(),
    async ctx => {
      const u = ctx.user as AuthUser;
      const email = (u.email || '').trim().toLowerCase();
      const token = String(bodyOf(ctx).token || '');
      if (!email)
        return error(
          'Your account did not share a verified email address',
          403
        );
      if (token.length < 20) return error('Invalid invitation', 400);
      const [inv] = await db.get<Rec>('invites', [token], { consistent: true });
      if (!inv || inv.status !== 'pending')
        return error('This invitation is no longer valid', 410);
      if (Number(inv.expiresAt) < Date.now())
        return error('This invitation has expired', 410);
      if (String(inv.email) !== email)
        return error(
          'This invitation was issued to a different email address',
          403
        );
      const id = idFor(email);
      const rec = {
        email,
        role: inv.role,
        status: 'active',
        userId: u.userId,
        name: u.name || '',
        invitedAt: inv.createdAt,
        joinedAt: Date.now(),
        lastActiveAt: Date.now(),
      };
      const [added] = await db.tx.add('members', [{ id, ...rec }]);
      if (!added)
        await db.tx.update('members', [{ id, record: rec }], { patch: true });
      await db.tx.update(
        'invites',
        [{ id: token, record: { status: 'accepted', acceptedAt: Date.now() } }],
        { patch: true }
      );
      await audit(email, 'invite_accepted', { role: inv.role });
      return json({ ok: true });
    },
  ],

  'GET /api/team': guarded('team', async () => {
    const m = await db.list<Member>('members', { limit: 100 });
    const i = await db.list<Rec>('invites', { limit: 100 });
    const now = Date.now();
    const invites = i.items.map(x => ({
      token: x.id,
      email: x.email,
      role: x.role,
      status:
        x.status === 'pending' && Number(x.expiresAt) < now
          ? 'expired'
          : x.status,
      createdAt: x.createdAt,
      expiresAt: x.expiresAt,
    }));
    return json({ members: m.items, invites });
  }),

  'POST /api/team/invites': guarded('team', async (ctx, a) => {
    const b = bodyOf(ctx);
    const email = String(b.email || '')
      .trim()
      .toLowerCase();
    const role = String(b.role || '');
    if (!EMAIL_OK(email)) return error('Enter a valid email address', 400);
    if (role !== 'editor' && role !== 'contributor')
      return error('Role must be editor or contributor', 400);
    const [m] = await db.get<Member>('members', [idFor(email)]);
    if (m && m.status === 'active')
      return error('This person already has access', 409);
    const DURS: Record<string, number> = { '7d': 7, '30d': 30, '180d': 180, '365d': 365 };
    const days = DURS[String(b.duration || '7d')];
    if (!days) return error('Invalid invitation duration', 400);
    const lifeMs = days * 24 * HOUR;
    const token = randomToken(24);
    const now = Date.now();
    await db.tx.add('invites', [
      {
        id: token,
        email,
        role,
        status: 'pending',
        createdAt: now,
        expiresAt: now + lifeMs,
        createdBy: a.member.email,
      },
    ]);
    await audit(a.member.email, 'invite_created', { email, role });
    return json({ token, email, role, expiresAt: now + lifeMs }, 201);
  }),

  'POST /api/team/invites/:token/revoke': guarded('team', async (ctx, a) => {
    const ok = await db.tx.update(
      'invites',
      [{ id: ctx.params.token, record: { status: 'revoked' } }],
      { patch: true }
    );
    await audit(a.member.email, 'invite_revoked', {});
    return ok[0] ? json({ ok: true }) : error('Invitation not found', 404);
  }),

  'POST /api/team/members/:id/revoke': guarded('team', async (ctx, a) => {
    const [m] = await db.get<Member>('members', [ctx.params.id], {
      consistent: true,
    });
    if (!m) return error('Member not found', 404);
    if (m.role === 'owner' || ctx.params.id === a.id)
      return error('Owners cannot be revoked', 400);
    await db.tx.update(
      'members',
      [{ id: ctx.params.id, record: { status: 'revoked' } }],
      { patch: true }
    );
    await audit(a.member.email, 'member_revoked', { email: m.email });
    return json({ ok: true });
  }),

  'GET /api/settings/ranking': guarded('read', async () =>
    json({ ...(await getRanking()), labels: WLABELS })
  ),

  'PUT /api/settings/ranking': guarded('settings', async (ctx, a) => {
    const b = bodyOf(ctx);
    const w = (b.weights || {}) as Record<string, unknown>;
    const weights: Record<string, number> = {};
    let total = 0;
    for (const k of WKEYS) {
      const n = Number(w[k]);
      if (!isFinite(n) || n < 0 || n > 100 || Math.round(n) !== n)
        return error('Each weight must be a whole number from 0 to 100', 400);
      weights[k] = n;
      total += n;
    }
    if (total !== 100)
      return error(
        'Weights must total exactly 100 (currently ' + total + ')',
        400
      );
    const minScore = Number(b.minScore);
    if (!isFinite(minScore) || minScore < 0 || minScore > 100)
      return error('Minimum score must be 0 to 100', 400);
    await db.tx.update('settings', [
      {
        id: 'ranking',
        record: {
          weights,
          minScore,
          updatedAt: Date.now(),
          updatedBy: a.member.email,
        },
      },
    ]);
    await audit(a.member.email, 'ranking_changed', { weights, minScore });
    return json({ ok: true });
  }),

  'GET /api/sources': guarded('read', async () => {
    await ensureSeed();
    const l = await db.list<Source>('sources', { limit: 200 });
    return json({ sources: l.items, categories: CATEGORIES });
  }),

  'POST /api/sources': guarded('sources', async (ctx, a) => {
    const b = bodyOf(ctx);
    const name = String(b.name || '').trim();
    const url = String(b.url || '').trim();
    if (!name) return error('Name is required', 400);
    try {
      validateUrl(url);
    } catch (e) {
      return error((e as Error).message, 400);
    }
    const cats = Array.isArray(b.categories)
      ? (b.categories as unknown[])
          .map(String)
          .filter(c => CATEGORIES.indexOf(c) >= 0)
      : [];
    const [id] = await db.add('sources', [
      {
        name,
        url,
        type: 'rss',
        categories: cats.length ? cats : ['World'],
        enabled: true,
        status: 'untested',
        articleCount: 0,
        createdAt: Date.now(),
        createdBy: a.member.email,
      },
    ]);
    await audit(a.member.email, 'source_added', { name, url });
    return json({ id }, 201);
  }),

  'PUT /api/sources/:id': guarded('sources', async (ctx, a) => {
    const b = bodyOf(ctx);
    const rec: Rec = {};
    if (b.name !== undefined) {
      const n = String(b.name).trim();
      if (!n) return error('Name is required', 400);
      rec.name = n;
    }
    if (b.url !== undefined) {
      try {
        validateUrl(String(b.url));
      } catch (e) {
        return error((e as Error).message, 400);
      }
      rec.url = String(b.url).trim();
    }
    if (b.enabled !== undefined) rec.enabled = !!b.enabled;
    if (Array.isArray(b.categories))
      rec.categories = (b.categories as unknown[])
        .map(String)
        .filter(c => CATEGORIES.indexOf(c) >= 0);
    if (!Object.keys(rec).length) return error('Nothing to update', 400);
    const ok = await db.tx.update(
      'sources',
      [{ id: ctx.params.id, record: rec }],
      { patch: true }
    );
    await audit(a.member.email, 'source_updated', { id: ctx.params.id });
    return ok[0] ? json({ ok: true }) : error('Source not found', 404);
  }),

  'DELETE /api/sources/:id': guarded('sources', async (ctx, a) => {
    await db.delete('sources', [ctx.params.id]);
    await audit(a.member.email, 'source_deleted', { id: ctx.params.id });
    return json({ ok: true });
  }),

  'POST /api/sources/:id/test': guarded('scan', async ctx => {
    const [s] = await db.get<Source>('sources', [ctx.params.id]);
    if (!s) return error('Source not found', 404);
    const f = await fetchSource({ ...s, id: ctx.params.id }, 24);
    const good = f.r.status === 'ok' || f.r.status === 'ok_empty';
    const rec: Rec = {
      lastAttemptAt: Date.now(),
      status: f.r.status,
      lastError: f.r.error || null,
      lastHttpStatus: f.r.httpStatus || null,
      lastEntries: f.r.entries,
      lastDurationMs: f.r.durationMs,
      lastSample: f.r.items,
    };
    if (good) rec.lastSuccessAt = Date.now();
    await db.tx.update('sources', [{ id: ctx.params.id, record: rec }], {
      patch: true,
    });
    return json({ result: f.r });
  }),

  'POST /api/scans': guarded('scan', async (ctx, a) => {
    const hrs = Number(bodyOf(ctx).windowHours || 24);
    const hours = isFinite(hrs) && hrs >= 1 && hrs <= 72 ? Math.round(hrs) : 24;
    const [lock] = await db.get<{ startedAt: number }>('meta', ['scan_lock'], {
      consistent: true,
    });
    if (lock && lock.startedAt && Date.now() - lock.startedAt < 180000)
      return error('A scan is already running. Try again in a minute.', 409);
    await ensureSeed();
    await db.tx.update('meta', [
      { id: 'scan_lock', record: { startedAt: Date.now() } },
    ]);
    try {
      const scan = await runScan(hours, a.member.email);
      return json({ scan });
    } finally {
      await db.tx.update('meta', [
        { id: 'scan_lock', record: { startedAt: 0 } },
      ]);
    }
  }),

  'GET /api/scans/latest': guarded('read', async () => {
    const [s] = await db.get<Rec>('meta', ['latest_scan']);
    return json({ scan: s || null });
  }),

  'GET /api/stories': guarded('read', async ctx => {
    const section = ctx.query.section || 'top';
    const q = (ctx.query.q || '').toLowerCase();
    const cat = ctx.query.category || '';
    const [idx] = await db.get<{ entries: Card[] }>('meta', ['story_index']);
    const entries = idx ? idx.entries : [];
    const states = entries.length
      ? await db.get<State>(
          'story_state',
          entries.map(e => e.id)
        )
      : [];
    const rk = await getRanking();
    const now = Date.now();
    const rows = entries.map((c, i) => rowOf(c, states[i], rk, now));
    const shown = rows.filter(
      r =>
        (r.status !== 'rejected' && r.status !== 'archived') || r.newDevelopment
    );
    const FRESH_MS = 48 * 3600 * 1000;
    const isFresh = (r: { lastArticleAt: number; newDevelopment: boolean }) =>
      r.newDevelopment || now - r.lastArticleAt <= FRESH_MS;
    const above = shown.filter(r => r.score >= rk.minScore && isFresh(r));
    const top = above
      .slice()
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_N);
    const topIds = new Set(top.map(r => r.id));
    const breaking = shown.filter(r => r.breaking && isFresh(r));
    const developing = shown.filter(r => r.developing && isFresh(r));
    const other = above.filter(
      r => !topIds.has(r.id) && !r.breaking && !r.developing
    );
    const saved = rows.filter(
      r => ['saved', 'selected', 'research_queued'].indexOf(r.status) >= 0
    );
    const counts = {
      top: top.length,
      breaking: breaking.length,
      developing: developing.length,
      other: other.length,
      hidden: shown.length - above.length,
      saved: saved.length,
      selected: rows.filter(
        r => r.status === 'selected' || r.status === 'research_queued'
      ).length,
    };
    let pick = top;
    if (section === 'breaking') pick = breaking;
    else if (section === 'developing') pick = developing;
    else if (section === 'other') pick = other;
    else if (section === 'saved') pick = saved;
    else if (section === 'selected')
      pick = rows.filter(
        r => r.status === 'selected' || r.status === 'research_queued'
      );
    else if (section === 'rejected')
      pick = rows.filter(
        r => r.status === 'rejected' || r.status === 'archived'
      );
    else if (section === 'all') pick = shown;
    pick = pick.filter(
      r =>
        (!q || r.headline.toLowerCase().indexOf(q) >= 0) &&
        (!cat || r.category === cat)
    );
    pick = pick
      .slice()
      .sort(
        section === 'breaking' || section === 'developing' || section === 'selected'
          ? (a, b) => b.lastArticleAt - a.lastArticleAt
          : (a, b) => b.score - a.score
      );
    return json({ rows: pick.slice(0, 100), counts, minScore: rk.minScore });
  }),

  'GET /api/stories/:id': guarded('read', async ctx => {
    const [doc] = await db.get<StoryDoc>('stories', [ctx.params.id]);
    if (!doc) return error('Story not found', 404);
    const [st] = await db.get<State>('story_state', [ctx.params.id]);
    const rk = await getRanking();
    const now = Date.now();
    const row = rowOf(doc, st, rk, now);
    return json({
      story: row,
      breakdown: breakdown(doc, row.fresh, rk.weights),
      articles: doc.articles.slice().reverse(),
      history: st ? st.history : [],
    });
  }),

  'POST /api/stories/:id/action': guarded('act', async (ctx, a) => {
    const map: Record<string, string> = {
      select: 'selected',
      save: 'saved',
      reject: 'rejected',
      research: 'research_queued',
      archive: 'archived',
      reopen: 'discovered',
    };
    const action = String(bodyOf(ctx).action || '');
    if (!map[action]) return error('Unknown action', 400);
    const [doc] = await db.get<StoryDoc>('stories', [ctx.params.id]);
    if (!doc) return error('Story not found', 404);
    const [prev] = await db.get<State>('story_state', [ctx.params.id], {
      consistent: true,
    });
    const history = (prev ? prev.history : [])
      .concat([{ at: Date.now(), by: a.member.email, action }])
      .slice(-25);
    await db.tx.update('story_state', [
      {
        id: ctx.params.id,
        record: {
          status: map[action],
          updatedAt: Date.now(),
          updatedBy: a.member.email,
          history,
        },
      },
    ]);
    return json({ ok: true, status: map[action] });
  }),
});
