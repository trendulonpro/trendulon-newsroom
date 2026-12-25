import { json, error, db, secrets } from '@appdeploy/sdk';
import type { RouterRoutes } from '@appdeploy/sdk';
import type { Helpers } from './part2';

type Rec = Record<string, unknown>;

const SLOTS = ['unassigned', 'opening', 'main', 'background', 'impact', 'ending'];
const KINDS = ['illustrative', 'archive', 'event'];
const PLATFORMS = ['tiktok', 'shorts', 'reels', 'x', 'substack', 'website', 'other'];
const HOOK_STYLES = ['weird_detail', 'okay_so', 'something_going_on', 'what_if', 'stakes', 'contrast', 'other'];
const UA = 'TrendulonNewsroom/1.0 (private editorial tool)';
const HOUR = 3600000;

function arr(x: unknown): unknown[] { return Array.isArray(x) ? x : []; }
function str(x: unknown): string { return typeof x === 'string' ? x.trim() : ''; }
function num(x: unknown): number | null { if (x === null || x === undefined || x === '') return null; const n = Number(x); return isFinite(n) && n >= 0 ? n : null; }
function errText(e: unknown): string { return (e as { message?: string }).message || 'unknown error'; }

function cyrb53(s: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function httpUrl(raw: string): string | null {
  try { const u = new URL(raw); return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null; } catch { return null; }
}

function licenseStatus(license: string): string {
  const l = license.toLowerCase();
  if (!l) return 'unknown';
  if (l.indexOf('cc0') >= 0 || l.indexOf('public domain') >= 0 || l === 'pd') return 'suitable';
  if (l.indexOf('cc by') >= 0) return 'attribution_required';
  if (l.indexOf('non-free') >= 0 || l.indexOf('fair use') >= 0) return 'restricted';
  return 'permission_required';
}

async function getJson(url: string, headers: Record<string, string>, ms: number): Promise<Rec> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()) as Rec;
  } finally { clearTimeout(t); }
}

function decodeHtml(s: string): string {
  return s.split('&amp;').join('&').split('&quot;').join('"').split('&#39;').join("'").split('&apos;').join("'").split('&lt;').join('<').split('&gt;').join('>');
}
function attr(tag: string, name: string): string {
  const lower = tag.toLowerCase();
  const at = lower.indexOf(name.toLowerCase() + '=');
  if (at < 0) return '';
  let i = at + name.length + 1;
  while (tag.charAt(i) === ' ') i++;
  const quote = tag.charAt(i);
  if (quote === '"' || quote === "'") {
    const e = tag.indexOf(quote, i + 1);
    return e < 0 ? '' : decodeHtml(tag.slice(i + 1, e));
  }
  let e = i;
  while (e < tag.length && tag.charAt(e) !== ' ' && tag.charAt(e) !== '>') e++;
  return decodeHtml(tag.slice(i, e));
}
function metaValue(html: string, keys: string[]): string {
  let from = 0;
  while (from < html.length) {
    const s = html.toLowerCase().indexOf('<meta', from);
    if (s < 0) break;
    const e = html.indexOf('>', s);
    if (e < 0) break;
    const tag = html.slice(s, e + 1);
    const key = (attr(tag, 'property') || attr(tag, 'name')).toLowerCase();
    if (keys.indexOf(key) >= 0) {
      const value = attr(tag, 'content');
      if (value) return value;
    }
    from = e + 1;
  }
  return '';
}
function videoEmbed(raw: string): string {
  const safe = httpUrl(raw);
  if (!safe) return '';
  try {
    const u = new URL(safe);
    const host = u.hostname.toLowerCase().replace('www.', '');
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const id = u.pathname === '/watch' ? u.searchParams.get('v') : (u.pathname.indexOf('/embed/') === 0 ? u.pathname.slice(7) : '');
      return id ? 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) : '';
    }
    if (host === 'youtu.be') return 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(u.pathname.slice(1));
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const bits = u.pathname.split('/').filter(Boolean);
      const id = bits[bits.length - 1] || '';
      return /^\d+$/.test(id) ? 'https://player.vimeo.com/video/' + id : '';
    }
  } catch { /* invalid URL */ }
  return '';
}
export async function articleVideoResults(storyId: string): Promise<Rec[]> {
  const out: Rec[] = [];
  const [story] = await db.get<{ articles?: Array<{ title?: string; url?: string; publisher?: string }> }>('stories', [storyId]);
  const articles = arr(story ? story.articles : []).slice().reverse().slice(0, 5) as Array<{ title?: string; url?: string; publisher?: string }>;
  for (const article of articles) {
    const articleUrl = httpUrl(str(article.url));
    if (!articleUrl) continue;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6500);
      let html = '';
      try {
        const response = await fetch(articleUrl, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: ctrl.signal });
        if (!response.ok) continue;
        html = (await response.text()).slice(0, 800000);
      } finally { clearTimeout(timer); }
      const rawVideo = metaValue(html, ['og:video:secure_url', 'og:video', 'og:video:url', 'twitter:player:stream']);
      const rawPlayer = metaValue(html, ['twitter:player']);
      const direct = rawVideo ? httpUrl(new URL(rawVideo, articleUrl).toString()) : '';
      let embed = videoEmbed(rawPlayer);
      if (!embed && direct) embed = videoEmbed(direct);
      if (!embed) {
        const low = html.toLowerCase();
        const at = low.indexOf('<iframe');
        if (at >= 0) {
          const close = html.indexOf('>', at);
          if (close > at) embed = videoEmbed(attr(html.slice(at, close + 1), 'src'));
        }
      }
      let videoUrl = direct || embed;
      if (!videoUrl) {
        const at = html.toLowerCase().indexOf('<video');
        const close = at >= 0 ? html.indexOf('>', at) : -1;
        if (close > at) {
          const src = attr(html.slice(at, close + 1), 'src');
          if (src) videoUrl = httpUrl(new URL(src, articleUrl).toString()) || '';
        }
      }
      const imageRaw = metaValue(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
      const thumb = imageRaw ? httpUrl(new URL(imageRaw, articleUrl).toString()) : '';
      if (thumb) {
        out.push({
          provider: 'article_og', mediaType: 'image', title: str(article.title) || 'Article image from ' + str(article.publisher),
          thumb, url: thumb, pageUrl: articleUrl, creator: str(article.publisher),
          license: 'Article preview image; reuse rights not verified', licenseStatus: 'permission_required',
          attributionRequired: true, rightsNote: 'Article preview only. Confirm permission before publishing or republishing.'
        });
      }
      if (!videoUrl) continue;
      out.push({
        provider: 'article_video', mediaType: 'video', title: str(article.title) || 'Video from ' + str(article.publisher),
        thumb: thumb || 'https://placehold.co/640x360/171717/ffffff?text=Publisher+video',
        url: videoUrl, embedUrl: embed, pageUrl: articleUrl, creator: str(article.publisher),
        license: 'Publisher-hosted video; reuse rights not verified', licenseStatus: 'permission_required',
        attributionRequired: true, rightsNote: 'Use the publisher player where available. Do not download or republish without permission.'
      });
    } catch { /* blocked or unsupported article pages are skipped */ }
  }
  return out;
}
const JUNK_URL = /(logo|icon|sprite|avatar|favicon|placeholder|blank|pixel|spacer|1x1|tracking|badge|banner|advert|[/]ads?[/]|share|facebook|twitter|whatsapp|button|emoji|byline|profile|gravatar|loading|default-image|noimage|no-image)/i;
const JUNK_ALT = /(logo|icon|avatar|advert|sponsored)/i;
const TOPIC_STOP = ['this', 'that', 'with', 'from', 'have', 'after', 'about', 'their', 'which', 'were', 'been', 'into', 'what', 'when', 'will', 'says', 'said', 'over', 'than', 'more', 'also', 'just', 'amid', 'near'];

export function topicTokens(s: string): string[] {
  const out: string[] = [];
  for (const w of s.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').split(' ')) {
    if (w.length >= 4 && TOPIC_STOP.indexOf(w) < 0 && out.indexOf(w) < 0) out.push(w);
  }
  return out;
}

export function topicOverlap(tokens: string[], text: string): number {
  const t = text.toLowerCase();
  let n = 0;
  for (const k of tokens) if (t.indexOf(k) >= 0) n++;
  return n;
}

function mediaKey(u: string): string {
  try { const x = new URL(u); return x.hostname + x.pathname.toLowerCase().replace(/[-_][0-9]{2,4}x[0-9]{2,4}(?=[.])/, ''); } catch { return u; }
}

function bestSrcset(srcset: string): { url: string; w: number } {
  let best = { url: '', w: 0 };
  for (const part of srcset.split(',')) {
    const bits = part.replace(/[ \n\r\t]+/g, ' ').trim().split(' ').filter((x) => x.length > 0);
    if (!bits[0]) continue;
    const w = bits[1] && /w$/.test(bits[1]) ? parseInt(bits[1], 10) : 0;
    if (!best.url || w > best.w) best = { url: bits[0], w: w || 0 };
  }
  return best;
}

function textOf(html: string): string {
  return decodeHtml(html.replace(/<[^>]*>/g, ' ')).replace(/[ \n\r\t]+/g, ' ').trim();
}

interface LdMedia { mediaType: string; url: string; embedUrl: string; thumb: string; caption: string }

function ldMedia(html: string, abs: (r: string) => string): LdMedia[] {
  const out: LdMedia[] = [];
  const low = html.toLowerCase();
  let from = 0;
  let guard = 0;
  const imgUrl = (v: unknown): string => {
    if (typeof v === 'string') return abs(v);
    if (Array.isArray(v)) return v.length > 0 ? imgUrl(v[0]) : '';
    if (v && typeof v === 'object') { const o = v as Rec; return imgUrl(o.url || o.contentUrl); }
    return '';
  };
  const walk = (node: unknown, depth: number): void => {
    if (depth > 6 || !node) return;
    if (Array.isArray(node)) { for (const n of node.slice(0, 40)) walk(n, depth + 1); return; }
    if (typeof node !== 'object') return;
    const o = node as Rec;
    const type = JSON.stringify(o['@type'] || '').toLowerCase();
    if (type.indexOf('videoobject') >= 0) {
      const embed = videoEmbed(str(o.embedUrl)) || videoEmbed(str(o.contentUrl));
      const url = abs(str(o.contentUrl)) || embed;
      if (url) out.push({ mediaType: 'video', url, embedUrl: embed, thumb: imgUrl(o.thumbnailUrl), caption: str(o.name) || str(o.description) });
    } else if (type.indexOf('imageobject') >= 0) {
      const u = imgUrl(o.contentUrl || o.url);
      if (u) out.push({ mediaType: 'image', url: u, embedUrl: '', thumb: u, caption: str(o.caption) || str(o.description) || str(o.name) });
    } else if (type.indexOf('article') >= 0 && o.image) {
      const u = imgUrl(o.image);
      if (u) out.push({ mediaType: 'image', url: u, embedUrl: '', thumb: u, caption: '' });
    }
    for (const key of Object.keys(o)) if (key !== '@context') walk(o[key], depth + 1);
  };
  while (guard++ < 12) {
    const k = low.indexOf('application/ld+json', from);
    if (k < 0) break;
    const open = html.indexOf('>', k);
    const close = low.indexOf('</script>', k);
    if (open < 0 || close < 0) break;
    from = close + 9;
    let data: unknown = null;
    try { data = JSON.parse(html.slice(open + 1, close)); } catch { continue; }
    walk(data, 0);
  }
  return out;
}

interface PubItem { mediaType: string; url: string; embedUrl: string; thumb: string; caption: string; alt: string; width: number; height: number; from: string }

function pubItems(html: string, pageUrl: string): PubItem[] {
  const out: PubItem[] = [];
  const abs = (raw: string): string => { try { return raw ? httpUrl(new URL(raw, pageUrl).toString()) || '' : ''; } catch { return ''; } };
  const lead = abs(metaValue(html, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']));
  if (lead) out.push({ mediaType: 'image', url: lead, embedUrl: '', thumb: lead, caption: metaValue(html, ['og:image:alt', 'twitter:image:alt']), alt: '', width: Number(metaValue(html, ['og:image:width'])) || 0, height: Number(metaValue(html, ['og:image:height'])) || 0, from: 'lead' });
  for (const m of ldMedia(html, abs)) out.push({ mediaType: m.mediaType, url: m.url, embedUrl: m.embedUrl, thumb: m.thumb || lead, caption: m.caption, alt: '', width: 0, height: 0, from: m.mediaType === 'video' ? 'video' : 'ld' });
  const low = html.toLowerCase();
  let region = html;
  const a0 = low.indexOf('<article');
  if (a0 >= 0) { const a1 = low.indexOf('</article>', a0); region = html.slice(a0, a1 > a0 ? a1 : a0 + 300000); }
  else { const m0 = low.indexOf('<main'); if (m0 >= 0) { const m1 = low.indexOf('</main>', m0); region = html.slice(m0, m1 > m0 ? m1 : m0 + 300000); } }
  const rl = region.toLowerCase();
  const addImg = (tag: string, caption: string, from: string): void => {
    const ss = attr(tag, 'srcset') || attr(tag, 'data-srcset');
    const best = ss ? bestSrcset(ss) : { url: '', w: 0 };
    const raw = best.url || attr(tag, 'data-src') || attr(tag, 'data-lazy-src') || attr(tag, 'data-original') || attr(tag, 'src');
    const url = raw && raw.indexOf('data:') !== 0 ? abs(raw) : '';
    if (!url || /[.](svg|gif)([?]|$)/i.test(url) || JUNK_URL.test(url)) return;
    const w = Number(attr(tag, 'width')) || best.w || 0;
    const ht = Number(attr(tag, 'height')) || 0;
    if ((w > 0 && w < 300) || (ht > 0 && ht < 180)) return;
    const alt = attr(tag, 'alt');
    if (JUNK_ALT.test(alt)) return;
    out.push({ mediaType: 'image', url, embedUrl: '', thumb: url, caption, alt, width: w, height: ht, from });
  };
  let pos = 0;
  let guard = 0;
  while (guard++ < 40) {
    const f0 = rl.indexOf('<figure', pos);
    if (f0 < 0) break;
    const f1 = rl.indexOf('</figure>', f0);
    const end = f1 > f0 ? f1 : f0 + 4000;
    pos = end;
    const block = region.slice(f0, end);
    const bl = block.toLowerCase();
    const i0 = bl.indexOf('<img');
    if (i0 < 0) continue;
    const i1 = block.indexOf('>', i0);
    const cap0 = bl.indexOf('<figcaption');
    let caption = '';
    if (cap0 >= 0) { const cs = block.indexOf('>', cap0); const ce = bl.indexOf('</figcaption>', cap0); if (cs > 0) caption = textOf(block.slice(cs + 1, ce > cs ? ce : undefined)).slice(0, 220); }
    addImg(block.slice(i0, i1 > i0 ? i1 + 1 : i0 + 600), caption, 'figure');
  }
  pos = 0;
  guard = 0;
  while (guard++ < 80) {
    const i0 = rl.indexOf('<img', pos);
    if (i0 < 0) break;
    const i1 = region.indexOf('>', i0);
    pos = i0 + 4;
    addImg(region.slice(i0, i1 > i0 ? i1 + 1 : i0 + 600), '', 'body');
  }
  let vpos = 0;
  let vguard = 0;
  while (vguard++ < 10) {
    const v0 = low.indexOf('<iframe', vpos);
    if (v0 < 0) break;
    const v1 = html.indexOf('>', v0);
    vpos = v0 + 7;
    if (v1 < 0) break;
    const tag = html.slice(v0, v1 + 1);
    const embed = videoEmbed(abs(attr(tag, 'src')));
    if (embed) out.push({ mediaType: 'video', url: embed, embedUrl: embed, thumb: lead, caption: attr(tag, 'title'), alt: '', width: 0, height: 0, from: 'video' });
  }
  const rawVideo = abs(metaValue(html, ['og:video:secure_url', 'og:video', 'og:video:url', 'twitter:player:stream']));
  const embedMeta = videoEmbed(abs(metaValue(html, ['twitter:player'])));
  if (rawVideo || embedMeta) out.push({ mediaType: 'video', url: rawVideo || embedMeta, embedUrl: embedMeta || videoEmbed(rawVideo), thumb: lead, caption: metaValue(html, ['og:title']), alt: '', width: 0, height: 0, from: 'video' });
  const vt = low.indexOf('<video');
  if (vt >= 0) {
    const vc = html.indexOf('>', vt);
    const vtag = html.slice(vt, vc > vt ? vc + 1 : vt + 400);
    let src = attr(vtag, 'src');
    if (!src) { const s0 = low.indexOf('<source', vt); if (s0 >= 0) { const s1 = html.indexOf('>', s0); src = attr(html.slice(s0, s1 > s0 ? s1 + 1 : s0 + 300), 'src'); } }
    const vu = abs(src);
    if (vu) out.push({ mediaType: 'video', url: vu, embedUrl: '', thumb: abs(attr(vtag, 'poster')) || lead, caption: '', alt: '', width: 0, height: 0, from: 'video' });
  }
  return out;
}

export async function publisherMedia(storyId: string): Promise<{ items: Rec[]; notes: string[] }> {
  const notes: string[] = [];
  const [story] = await db.get<{ h?: string; articles?: Array<{ title?: string; url?: string; publisher?: string }> }>('stories', [storyId]);
  const arts = arr(story ? story.articles : []).slice().reverse().slice(0, 8) as Array<{ title?: string; url?: string; publisher?: string }>;
  if (arts.length === 0) return { items: [], notes: ['This story has no articles to read media from.'] };
  const tokens = topicTokens(str(story ? story.h : '') + ' ' + arts.map((a) => str(a.title)).join(' '));
  const placeholder = 'https://placehold.co/640x360/171717/ffffff?text=Publisher+video';
  const pages = await Promise.all(arts.map(async (a) => {
    const u = httpUrl(str(a.url)) || '';
    if (!u) return { a, u, html: '' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: ctrl.signal });
      if (!r.ok) return { a, u, html: '' };
      return { a, u, html: (await r.text()).slice(0, 900000) };
    } catch { return { a, u, html: '' }; } finally { clearTimeout(timer); }
  }));
  const seen = new Set<string>();
  const items: Rec[] = [];
  let unread = 0;
  for (const p of pages) {
    if (!p.html) { unread++; continue; }
    const pub = str(p.a.publisher) || 'the publisher';
    const list: Rec[] = [];
    for (const it of pubItems(p.html, p.u)) {
      const key = mediaKey(it.url);
      if (seen.has(key)) continue;
      const fname = (it.url.split('/').pop() || '').split('?')[0].replace(/[-_.]/g, ' ');
      const ov = topicOverlap(tokens, it.caption + ' ' + it.alt + ' ' + fname);
      const base = it.mediaType === 'video' ? 8 : it.from === 'lead' ? 6 : it.from === 'figure' ? 3 : it.from === 'ld' ? 2 : 1;
      if (it.from === 'body' && ov === 0 && it.width < 700) continue;
      seen.add(key);
      list.push({
        provider: 'news_source', mediaType: it.mediaType, title: (it.caption || it.alt || str(p.a.title)).slice(0, 200), caption: (it.caption || it.alt).slice(0, 220),
        thumb: it.thumb || (it.mediaType === 'video' ? placeholder : it.url), url: it.url, embedUrl: it.embedUrl, pageUrl: p.u, creator: pub, articleTitle: str(p.a.title),
        license: 'Publisher media; reuse rights not verified', licenseStatus: 'permission_required', attributionRequired: true,
        rightsNote: 'Preview only. Get permission or a licence from the publisher before using this in a video.', width: it.width, height: it.height, score: base + ov * 2, from: it.from,
      });
    }
    list.sort((x, y) => Number(y.score) - Number(x.score));
    for (const x of list.slice(0, 6)) items.push(x);
  }
  items.sort((x, y) => Number(y.score) - Number(x.score));
  notes.push('Read ' + (pages.length - unread) + ' of ' + pages.length + ' article pages. ' + (unread > 0 ? unread + ' could not be read (blocked, paywalled or too slow). ' : '') + 'Only media published with the story is shown. Reuse rights are not verified.');
  return { items: items.slice(0, 36), notes };
}

function visualQueryVariants(q: string): string[] {
  const stop = ['the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'into', 'says', 'said', 'will', 'have', 'has', 'are', 'was', 'were', 'its', 'new', 'just', 'what', 'how', 'why', 'news'];
  const words = q.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2 && stop.indexOf(w) < 0);
  const out: string[] = [q];
  if (words.length > 3) out.push(words.slice(0, 3).join(' '));
  if (words.length > 2) out.push(words.slice(-2).join(' '));
  if (words.length > 0) out.push(words[0]);
  const seen = new Set<string>();
  return out.filter((x) => { const k = x.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
}

async function searchVisualsMany(h: Helpers, q: string, storyId: string): Promise<{ results: Rec[]; notes: string[] }> {
  const variants = visualQueryVariants(q);
  const empty = { results: [] as Rec[], notes: [] as string[] };
  const parts = await Promise.all(variants.map((v, i) => searchVisuals(h, v, storyId, i > 0).catch(() => empty)));
  const seen = new Set<string>();
  const out: Rec[] = [];
  const push = (it: Rec) => { const k = str(it.url); if (!k || seen.has(k)) return; seen.add(k); out.push(it); };
  for (const it of parts[0].results) if (str(it.provider) === 'youtube') push(it);
  const longest = Math.max(0, ...parts.map((p) => p.results.length));
  for (let i = 0; i < longest; i++) for (const p of parts) { const it = p.results[i]; if (it) push(it); }
  const notes = parts[0].notes.slice();
  if (variants.length > 1) notes.push('Stock and archive searched with ' + variants.length + ' wordings: ' + variants.map((v) => '"' + v + '"').join(', ') + '.');
  return { results: out.slice(0, 40), notes };
}

async function searchVisuals(h: Helpers, q: string, storyId: string, skipYt = false): Promise<{ results: Rec[]; notes: string[] }> {
  const results: Rec[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const add = (item: Rec) => {
    const url = httpUrl(str(item.url));
    const thumb = httpUrl(str(item.thumb));
    if (!url || !thumb || seen.has(url)) return;
    seen.add(url);
    results.push({ ...item, url, thumb });
  };
  void storyId;
  notes.push('Stock and archive results are illustrative only. They do not show the real event. Publisher photos and videos are in the Publisher media panel.');

  const names = await secrets.listSecretNames();
  const ytKey = names.indexOf('YOUTUBE_API_KEY') >= 0 ? await secrets.readSecret('YOUTUBE_API_KEY') : '';
  if (skipYt) {
    // YouTube is searched once, with the first wording only, to save quota
  } else if (ytKey) {
    try {
      const ytBase = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=moderate&maxResults=10&order=relevance&q=' + encodeURIComponent(q + ' news') + '&key=' + encodeURIComponent(ytKey);
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      let yr = await getJson(ytBase + '&publishedAfter=' + encodeURIComponent(since), {}, 12000);
      let yitems = arr(yr.items);
      let wide = false;
      if (yitems.length === 0) { yr = await getJson(ytBase, {}, 12000); yitems = arr(yr.items); wide = true; }
      const clean = (s: string) => s.split('&amp;').join('&').split('&#39;').join("'").split('&quot;').join('"');
      let n = 0;
      for (const x of yitems) {
        const o = x as Rec;
        const vid = str(((o.id || {}) as Rec).videoId);
        const sn = (o.snippet || {}) as Rec;
        const th = (sn.thumbnails || {}) as Rec;
        const thumb = httpUrl(str(((th.medium || th.high || th.default || {}) as Rec).url));
        if (!vid || !thumb) continue;
        add({ provider: 'youtube', mediaType: 'video', title: clean(str(sn.title)) || 'YouTube video', thumb, url: 'https://www.youtube.com/watch?v=' + vid, embedUrl: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(vid), pageUrl: 'https://www.youtube.com/watch?v=' + vid, creator: clean(str(sn.channelTitle)), license: 'Standard YouTube licence (owner keeps rights)', licenseStatus: 'permission_required', attributionRequired: true, rightsNote: 'Real footage, but not free to reuse. Embed it with credit or ask the owner for permission before using it in your own video.' });
        n++;
      }
      notes.push('YouTube returned ' + n + ' embeddable video(s)' + (wide ? ' (nothing in the last 30 days, so older ones are shown)' : ' from the last 30 days') + '.');
    } catch (e) { notes.push('YouTube search failed (' + errText(e) + ').'); }
  } else notes.push('YouTube is not configured. Add YOUTUBE_API_KEY to enable news videos.');
  const pixabayKey = names.indexOf('PIXABAY_API_KEY') >= 0 ? await secrets.readSecret('PIXABAY_API_KEY') : '';
  if (pixabayKey) {
    try {
      const r = await getJson('https://pixabay.com/api/?key=' + encodeURIComponent(pixabayKey) + '&q=' + encodeURIComponent(q) + '&image_type=photo&per_page=8&safesearch=true', {}, 12000);
      let n = 0;
      for (const x of arr(r.hits)) {
        const o = x as Rec;
        const thumb = httpUrl(str(o.previewURL) || str(o.webformatURL));
        const full = httpUrl(str(o.largeImageURL) || str(o.webformatURL));
        if (!thumb || !full) continue;
        add({ provider: 'pixabay', mediaType: 'image', title: str(o.tags) || 'Pixabay photo', thumb, url: full, pageUrl: str(o.pageURL), creator: str(o.user), license: 'Pixabay Content License', licenseStatus: 'suitable', attributionRequired: false });
        n++;
      }
      notes.push('Pixabay returned ' + n + ' stock image(s).');
    } catch (e) { notes.push('Pixabay image search failed (' + errText(e) + ').'); }
    try {
      const r = await getJson('https://pixabay.com/api/videos/?key=' + encodeURIComponent(pixabayKey) + '&q=' + encodeURIComponent(q) + '&per_page=8&safesearch=true', {}, 12000);
      let n = 0;
      for (const x of arr(r.hits)) {
        const o = x as Rec;
        const videos = (o.videos || {}) as Rec;
        const medium = (videos.medium || videos.small || videos.large || {}) as Rec;
        const url = httpUrl(str(medium.url));
        const thumb = httpUrl(str(o.picture_id) ? 'https://i.vimeocdn.com/video/' + str(o.picture_id) + '_640x360.jpg' : '');
        if (!url || !thumb) continue;
        add({ provider: 'pixabay_video', mediaType: 'video', title: str(o.tags) || 'Pixabay stock video', thumb, url, pageUrl: str(o.pageURL), creator: str(o.user), license: 'Pixabay Content License', licenseStatus: 'suitable', attributionRequired: false });
        n++;
      }
      notes.push('Pixabay returned ' + n + ' stock video(s).');
    } catch (e) { notes.push('Pixabay video search failed (' + errText(e) + ').'); }
  } else notes.push('Pixabay is not configured. Add PIXABAY_API_KEY to enable stock images and videos.');

  const unsplashKey = names.indexOf('UNSPLASH_ACCESS_KEY') >= 0 ? await secrets.readSecret('UNSPLASH_ACCESS_KEY') : '';
  if (unsplashKey) {
    try {
      const r = await getJson('https://api.unsplash.com/search/photos?query=' + encodeURIComponent(q) + '&per_page=8', { Authorization: 'Client-ID ' + unsplashKey, 'Accept-Version': 'v1' }, 12000);
      let n = 0;
      for (const x of arr(r.results)) {
        const o = x as Rec;
        const urls = (o.urls || {}) as Rec;
        const user = (o.user || {}) as Rec;
        const thumb = httpUrl(str(urls.small));
        const full = httpUrl(str(urls.regular) || str(urls.full));
        if (!thumb || !full) continue;
        add({ provider: 'unsplash', mediaType: 'image', title: str(o.alt_description) || 'Unsplash photo', thumb, url: full, pageUrl: str(((o.links || {}) as Rec).html), creator: str(user.name), license: 'Unsplash License; API attribution required', licenseStatus: 'attribution_required', attributionRequired: true });
        n++;
      }
      notes.push('Unsplash returned ' + n + ' stock image(s). Credit the photographer and Unsplash.');
    } catch (e) { notes.push('Unsplash search failed (' + errText(e) + ').'); }
  }

  try {
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiurlwidth=480&iiprop=' + encodeURIComponent('url|extmetadata|mime') + '&iiextmetadatafilter=' + encodeURIComponent('Artist|LicenseShortName|AttributionRequired') + '&gsrsearch=' + encodeURIComponent(q);
    const r = await getJson(url, { 'User-Agent': UA }, 10000);
    const pages = ((r.query || {}) as Rec).pages as Record<string, Rec> | undefined;
    for (const k of Object.keys(pages || {})) {
      const p = (pages as Record<string, Rec>)[k];
      const info = arr(p.imageinfo)[0] as Rec | undefined;
      if (!info || str(info.mime).indexOf('image/') !== 0) continue;
      const meta = (info.extmetadata || {}) as Record<string, Rec>;
      const lic = str((meta.LicenseShortName || {}).value);
      const thumb = httpUrl(str(info.thumburl));
      const full = httpUrl(str(info.url));
      if (!thumb || !full) continue;
      add({ provider: 'wikimedia_commons', mediaType: 'image', title: str(p.title).replace('File:', ''), thumb, url: full, pageUrl: str(info.descriptionurl), creator: h.stripTags(str((meta.Artist || {}).value)).slice(0, 120), license: lic, licenseStatus: licenseStatus(lic), attributionRequired: str((meta.AttributionRequired || {}).value) === 'true' || licenseStatus(lic) === 'attribution_required' });
    }
    notes.push('Wikimedia Commons remains an additional licensed-image source.');
  } catch (e) { notes.push('Wikimedia Commons search failed (' + errText(e) + ').'); }

  if (!skipYt) {
    const first = (x: unknown): string => str(Array.isArray(x) ? x[0] : x);
    const commonsVideo = async (): Promise<number> => {
      const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiurlwidth=480&iiprop=' + encodeURIComponent('url|extmetadata|mime') + '&iiextmetadatafilter=' + encodeURIComponent('Artist|LicenseShortName|AttributionRequired') + '&gsrsearch=' + encodeURIComponent(q + ' filetype:video');
      const r = await getJson(url, { 'User-Agent': UA }, 10000);
      const pages = ((r.query || {}) as Rec).pages as Record<string, Rec> | undefined;
      let n = 0;
      for (const k of Object.keys(pages || {})) {
        const p = (pages as Record<string, Rec>)[k];
        const info = arr(p.imageinfo)[0] as Rec | undefined;
        if (!info || str(info.mime).indexOf('video/') !== 0) continue;
        const meta = (info.extmetadata || {}) as Record<string, Rec>;
        const lic = str((meta.LicenseShortName || {}).value);
        const thumb = httpUrl(str(info.thumburl));
        const full = httpUrl(str(info.url));
        if (!thumb || !full) continue;
        add({ provider: 'wikimedia_commons', mediaType: 'video', title: str(p.title).replace('File:', ''), thumb, url: full, pageUrl: str(info.descriptionurl), creator: h.stripTags(str((meta.Artist || {}).value)).slice(0, 120), license: lic, licenseStatus: licenseStatus(lic), attributionRequired: str((meta.AttributionRequired || {}).value) === 'true' || licenseStatus(lic) === 'attribution_required', rightsNote: 'Free to download. Often in webm format; if your editor will not open it, convert it with a free converter.' });
        n++;
      }
      return n;
    };
    const archiveVideo = async (): Promise<number> => {
      const qq = '(' + q.replace(/[^a-zA-Z0-9 ]+/g, ' ').trim() + ') AND mediatype:movies AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)';
      const url = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(qq) + '&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=licenseurl&rows=8&output=json';
      const r = await getJson(url, { 'User-Agent': UA }, 10000);
      const docs = arr(((r.response || {}) as Rec).docs) as Rec[];
      const top = docs.slice(0, 5);
      const metas = await Promise.all(top.map((d) => getJson('https://archive.org/metadata/' + encodeURIComponent(str(d.identifier)), { 'User-Agent': UA }, 8000).catch(() => ({} as Rec))));
      let n = 0;
      top.forEach((d, i) => {
        const id = str(d.identifier);
        const files = arr((metas[i] as Rec).files) as Rec[];
        const mp4 = files.find((f) => /\.mp4$/i.test(str(f.name)) && str(f.name).indexOf('_thumb') < 0);
        if (!id || !mp4) return;
        const lu = first(d.licenseurl).toLowerCase();
        const pd = lu.indexOf('publicdomain') >= 0 || lu.indexOf('/zero/') >= 0;
        const restricted = /-n[cd]/.test(lu);
        const status = pd ? 'suitable' : restricted ? 'permission_required' : 'attribution_required';
        const name = str(mp4.name).split('/').map((s) => encodeURIComponent(s)).join('/');
        add({ provider: 'internet_archive', mediaType: 'video', title: first(d.title) || id, thumb: 'https://archive.org/services/img/' + encodeURIComponent(id), url: 'https://archive.org/download/' + encodeURIComponent(id) + '/' + name, pageUrl: 'https://archive.org/details/' + encodeURIComponent(id), creator: first(d.creator).slice(0, 120), license: lu || 'Creative Commons or public domain', licenseStatus: status, attributionRequired: !pd, rightsNote: restricted ? 'This licence is non-commercial or no-edits, so it is not safe for a monetised video. Ask the owner first.' : 'Free to download. Check the licence on the page and credit the creator if it asks.' });
        n++;
      });
      return n;
    };
    const dvidsKey = names.indexOf('DVIDS_API_KEY') >= 0 ? await secrets.readSecret('DVIDS_API_KEY') : '';
    const dvidsVideo = async (): Promise<number> => {
      if (!dvidsKey) return -1;
      const r = await getJson('https://api.dvidshub.net/search?type=video&max_results=6&q=' + encodeURIComponent(q) + '&api_key=' + encodeURIComponent(dvidsKey), { 'User-Agent': UA }, 10000);
      const rows = (arr(r.results) as Rec[]).slice(0, 5);
      let n = 0;
      await Promise.all(rows.map(async (o) => {
        const aid = str(o.id);
        const num = aid.split(':')[1] || '';
        let src = '';
        try {
          const a = await getJson('https://api.dvidshub.net/asset?id=' + encodeURIComponent(aid) + '&api_key=' + encodeURIComponent(dvidsKey), { 'User-Agent': UA }, 8000);
          const rr = a.results;
          const res = (Array.isArray(rr) ? rr[0] : rr || {}) as Rec;
          const files = (arr(res.files) as Rec[]).filter((f) => str(f.src) !== '');
          files.sort((x, y) => Number(y.height || 0) - Number(x.height || 0));
          if (files.length > 0) src = httpUrl(str(files[0].src));
        } catch { /* fall back to the DVIDS page */ }
        const page = httpUrl(str(o.url)) || (num ? 'https://www.dvidshub.net/video/' + num : '');
        const thumb = httpUrl(str(o.thumbnail));
        if (!thumb || !(src || page)) return;
        add({ provider: 'dvids', mediaType: 'video', title: str(o.title).slice(0, 200) || 'DVIDS video', thumb, url: src || page, pageUrl: page, creator: 'DVIDS ' + (str(o.unit_name) || str(o.branch)), license: 'US government public media', licenseStatus: 'suitable', attributionRequired: true, rightsNote: 'US military public media. Credit DVIDS and the unit, and check the page for any restriction.' });
        n++;
      }));
      return n;
    };
    const freeOut = await Promise.all([
      commonsVideo().catch((e) => { notes.push('Commons video search failed (' + errText(e) + ').'); return 0; }),
      archiveVideo().catch((e) => { notes.push('Internet Archive search failed (' + errText(e) + ').'); return 0; }),
      dvidsVideo().catch((e) => { notes.push('DVIDS search failed (' + errText(e) + ').'); return 0; }),
    ]);
    notes.push('Free video found: Wikimedia Commons ' + freeOut[0] + ', Internet Archive ' + freeOut[1] + (freeOut[2] < 0 ? ', DVIDS is off (add DVIDS_API_KEY to switch it on).' : ', DVIDS ' + freeOut[2] + '.'));
  }
  return { results, notes };
}
interface Meas { at: number; label: string; collectedAt: number; views: number | null; reach: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; avgWatchSec: number | null; avgPctWatched: number | null; completionRate: number | null; rewatches: number | null; follows: number | null; linkClicks: number | null; corrections: number | null; notes: string; by: string }

function pickMeasurement(p: Rec): Meas | null {
  const ms = arr(p.measurements) as Meas[];
  if (ms.length === 0) return null;
  const target = Number(p.publishedAt || 0) + 48 * HOUR;
  const exact = ms.filter((m) => m.label === '48h');
  if (exact.length) return exact[exact.length - 1];
  return ms.slice().sort((a, b) => Math.abs(a.collectedAt - target) - Math.abs(b.collectedAt - target))[0];
}

function metricsOf(m: Meas) {
  const views = m.views;
  const per1k = (x: number | null) => (views && views > 0 && x !== null ? (x / views) * 1000 : null);
  const parts = [m.likes, m.comments, m.shares, m.saves].filter((x): x is number => x !== null);
  const retention = m.avgPctWatched !== null ? m.avgPctWatched : m.completionRate;
  return { views, retention, engagement: views && views > 0 && parts.length ? (parts.reduce((a, b) => a + b, 0) / views) * 1000 : null, shares1k: per1k(m.shares), saves1k: per1k(m.saves), comments1k: per1k(m.comments), corrections: m.corrections || 0 };
}

function avg(xs: Array<number | null>): number | null {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

export function part3Routes(h: Helpers): RouterRoutes {
  return {
    'GET /api/schedule': h.guarded('read', async () => {
      const [cfg] = await db.get<Rec>('settings', ['schedule']);
      const [runs] = await db.get<{ runs: Rec[] }>('meta', ['schedule_runs']);
      return json({ enabled: !!(cfg && cfg.enabled), updatedBy: cfg ? cfg.updatedBy : null, updatedAt: cfg ? cfg.updatedAt : null, runs: runs ? runs.runs : [] });
    }),

    'PUT /api/schedule': h.guarded('settings', async (ctx, a) => {
      const enabled = h.bodyOf(ctx).enabled === true;
      await db.tx.update('settings', [{ id: 'schedule', record: { enabled, updatedAt: Date.now(), updatedBy: a.member.email } }]);
      await h.audit(a.member.email, 'schedule_changed', { enabled });
      return json({ ok: true, enabled });
    }),

    'GET /api/stories/:id/publisher-media': h.guarded('read', async (ctx) => {
      const [c] = await db.get<Rec>('publisher_media', [ctx.params.id]);
      return json({ media: c || null });
    }),

    'POST /api/stories/:id/publisher-media': h.guarded('act', async (ctx) => {
      const r = await publisherMedia(ctx.params.id);
      const rec = { storyId: ctx.params.id, items: r.items, notes: r.notes, fetchedAt: Date.now() };
      await db.tx.update('publisher_media', [{ id: ctx.params.id, record: rec }]);
      return json({ media: rec });
    }),

    'GET /api/stories/:id/visuals': h.guarded('read', async (ctx) => {
      const [v] = await db.get<{ assets: Rec[] }>('visuals', [ctx.params.id]);
      return json({ assets: v ? v.assets : [], slots: SLOTS });
    }),

    'POST /api/stories/:id/visuals/search': h.guarded('act', async (ctx) => {
      const q = str(h.bodyOf(ctx).query).slice(0, 120);
      if (q.length < 3) return error('Enter at least 3 characters to search', 400);
      return json(await searchVisualsMany(h, q, ctx.params.id));
    }),

    'POST /api/stories/:id/visuals': h.guarded('act', async (ctx, a) => {
      const id = ctx.params.id;
      const x = (h.bodyOf(ctx).asset || {}) as Rec;
      const thumb = httpUrl(str(x.thumb));
      const url = httpUrl(str(x.url));
      if (!str(x.title) || !thumb || !url) return error('Asset needs a title, a thumbnail URL and a file URL', 400);
      const [cur] = await db.get<{ assets: Rec[] }>('visuals', [id], { consistent: true });
      const assets = cur ? cur.assets : [];
      if (assets.length >= 40) return error('A story can hold up to 40 assets', 409);
      if (assets.some((s) => s.url === url)) return error('This asset is already saved for the story', 409);
      assets.push({ aid: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), provider: str(x.provider), mediaType: str(x.mediaType) || 'image', embedUrl: httpUrl(str(x.embedUrl)) || '', title: str(x.title).slice(0, 200), thumb, url, pageUrl: str(x.pageUrl), creator: str(x.creator), license: str(x.license), licenseStatus: str(x.licenseStatus) || 'unknown', attributionRequired: x.attributionRequired === true, rightsNote: str(x.rightsNote), kind: 'illustrative', slot: 'unassigned', status: 'candidate', notes: '', retrievedAt: Date.now(), addedBy: a.member.email });
      await db.tx.update('visuals', [{ id, record: { storyId: id, assets } }]);
      return json({ assets });
    }),

    'PUT /api/stories/:id/visuals/:aid': h.guarded('act', async (ctx) => {
      const id = ctx.params.id;
      const b = h.bodyOf(ctx);
      const [cur] = await db.get<{ assets: Rec[] }>('visuals', [id], { consistent: true });
      const assets = cur ? cur.assets : [];
      const i = assets.findIndex((s) => s.aid === ctx.params.aid);
      if (i < 0) return error('Asset not found', 404);
      const s = assets[i];
      if (b.slot !== undefined) { if (SLOTS.indexOf(str(b.slot)) < 0) return error('Invalid slot', 400); s.slot = str(b.slot); }
      if (b.kind !== undefined) { if (KINDS.indexOf(str(b.kind)) < 0) return error('Invalid kind', 400); s.kind = str(b.kind); }
      if (b.status !== undefined) { if (['candidate', 'selected', 'rejected'].indexOf(str(b.status)) < 0) return error('Invalid status', 400); s.status = str(b.status); }
      if (b.notes !== undefined) s.notes = str(b.notes).slice(0, 400);
      if (b.move === 'up' && i > 0) { assets[i] = assets[i - 1]; assets[i - 1] = s; }
      if (b.move === 'down' && i < assets.length - 1) { assets[i] = assets[i + 1]; assets[i + 1] = s; }
      await db.tx.update('visuals', [{ id, record: { storyId: id, assets } }]);
      return json({ assets });
    }),

    'DELETE /api/stories/:id/visuals/:aid': h.guarded('act', async (ctx) => {
      const id = ctx.params.id;
      const [cur] = await db.get<{ assets: Rec[] }>('visuals', [id], { consistent: true });
      const assets = (cur ? cur.assets : []).filter((s) => s.aid !== ctx.params.aid);
      await db.tx.update('visuals', [{ id, record: { storyId: id, assets } }]);
      return json({ assets });
    }),

    'POST /api/publications': h.guarded('act', async (ctx, a) => {
      const b = h.bodyOf(ctx);
      const storyId = str(b.storyId);
      const platform = str(b.platform);
      const version = Number(b.scriptVersion);
      const url = httpUrl(str(b.url));
      if (PLATFORMS.indexOf(platform) < 0) return error('Choose a platform', 400);
      if (!url) return error('Enter the real URL of the published post', 400);
      const when = typeof b.publishedAt === 'number' ? b.publishedAt : Date.parse(str(b.publishedAt));
      if (!isFinite(when) || when > Date.now() + 3600000) return error('Enter the real publication time (not in the future)', 400);
      const [set] = await db.get<{ versions: Rec[]; headline: string }>('script_sets', [storyId]);
      const ver = set ? set.versions[version - 1] : undefined;
      if (!set || !ver) return error('Script version not found', 404);
      if (ver.status !== 'approved') return error('Only an approved script version can be recorded as published', 409);
      const [story] = await db.get<{ cat?: string; h?: string }>('stories', [storyId]);
      const hs = str(b.hookStyle);      const q = (ver.quality || {}) as Rec;
      const id = 'p_' + cyrb53(storyId + '|' + platform + '|' + url, 1) + cyrb53(url, 2);
      const rec: Rec = {
        storyId, headline: story ? story.h : set.headline, category: story ? story.cat : '', scriptVersion: version, platform, url, publishedAt: when,
        caption: str(b.caption).slice(0, 500), format: str(b.format) || (ver.platform as string), hookStyle: HOOK_STYLES.indexOf(hs) >= 0 ? hs : 'other', durationSec: num(b.durationSec) || ver.estSeconds || null,
        wordCount: ver.wordCount || null, endingType: ver.endingType || '', hook: ver.hook || '', qualityTotal: typeof q.total === 'number' ? q.total : null, researchVersion: ver.researchVersion || null,
        recordedBy: a.member.email, recordedAt: Date.now(), measurements: [],
      };
      const [added] = await db.tx.add('publications', [{ id, ...rec }]);
      if (!added) return error('This post is already recorded', 409);
      await h.audit(a.member.email, 'publication_recorded', { storyId, platform });
      return json({ id, publication: rec }, 201);
    }),

    'GET /api/publications': h.guarded('read', async (ctx) => {
      const l = await db.list<Rec>('publications', { limit: 100 });
      const sid = ctx.query.storyId || '';
      const items = l.items.filter((p) => !sid || p.storyId === sid).sort((a, b) => Number(b.publishedAt) - Number(a.publishedAt));
      return json({ items: items.map((p) => { const m = pickMeasurement(p); return { ...p, latest: m ? { ...m, ...metricsOf(m) } : null }; }) });
    }),

    'POST /api/publications/:id/measurements': h.guarded('act', async (ctx, a) => {
      const b = h.bodyOf(ctx);
      const [p] = await db.get<Rec>('publications', [ctx.params.id], { consistent: true });
      if (!p) return error('Publication not found', 404);
      const label = str(b.label) || 'custom';
      if (['48h', '24h', '7d', '30d', 'custom'].indexOf(label) < 0) return error('Invalid measurement label', 400);
      const pct = num(b.avgPctWatched);
      const comp = num(b.completionRate);
      if ((pct !== null && pct > 100) || (comp !== null && comp > 100)) return error('Percentages must be between 0 and 100', 400);
      const m: Meas = { at: Date.now(), label, collectedAt: typeof b.collectedAt === 'number' ? b.collectedAt : Date.now(), views: num(b.views), reach: num(b.reach), likes: num(b.likes), comments: num(b.comments), shares: num(b.shares), saves: num(b.saves), avgWatchSec: num(b.avgWatchSec), avgPctWatched: pct, completionRate: comp, rewatches: num(b.rewatches), follows: num(b.follows), linkClicks: num(b.linkClicks), corrections: num(b.corrections), notes: str(b.notes).slice(0, 300), by: a.member.email };
      if ([m.views, m.reach, m.likes, m.comments, m.shares, m.saves, m.avgWatchSec, pct, comp, m.rewatches, m.follows, m.linkClicks, m.corrections].every((x) => x === null)) return error('Enter at least one metric', 400);
      const ms = arr(p.measurements) as Meas[];
      if (ms.length >= 30) return error('Measurement limit reached for this post', 409);
      ms.push(m);
      await db.tx.update('publications', [{ id: ctx.params.id, record: { ...p, measurements: ms } }]);
      return json({ measurements: ms });
    }),

    'GET /api/learning': h.guarded('read', async () => {
      const l = await db.list<Rec>('publications', { limit: 100 });
      const decisions = await db.list<Rec>('learning_decisions', { limit: 200 });
      const dec: Record<string, Rec> = {};
      for (const d of decisions.items) dec[String(d.id)] = d;
      const rows = l.items.map((p) => { const m = pickMeasurement(p); return m ? { p, x: metricsOf(m) } : null; }).filter((r): r is { p: Rec; x: ReturnType<typeof metricsOf> } => r !== null);
      const dur = (p: Rec) => { const s = Number(p.durationSec || 0); return s === 0 ? 'unknown' : s <= 30 ? 'up to 30s' : s <= 60 ? '31 to 60s' : 'over 60s'; };
      const dims: Record<string, (p: Rec) => string> = { platform: (p) => str(p.platform), category: (p) => str(p.category) || 'unknown', hookStyle: (p) => str(p.hookStyle) || 'other', length: dur, ending: (p) => str(p.endingType) || 'unknown' };
      const overallRet = avg(rows.map((r) => r.x.retention));
      const overallEng = avg(rows.map((r) => r.x.engagement));
      const retN = rows.filter((r) => r.x.retention !== null).length;
      const useRet = retN >= 3 && overallRet !== null;
      const groups: Record<string, Rec[]> = {};
      const recs: Rec[] = [];
      for (const d of Object.keys(dims)) {
        const by: Record<string, typeof rows> = {};
        for (const r of rows) { const g = dims[d](r.p); (by[g] = by[g] || []).push(r); }
        groups[d] = Object.keys(by).map((g) => ({ group: g, n: by[g].length, avgViews: avg(by[g].map((r) => r.x.views)), avgRetention: avg(by[g].map((r) => r.x.retention)), avgEngagementPer1k: avg(by[g].map((r) => r.x.engagement)), corrections: by[g].reduce((a, r) => a + r.x.corrections, 0) }));
        for (const g of groups[d]) {
          const n = Number(g.n);
          const val = useRet ? (g.avgRetention as number | null) : (g.avgEngagementPer1k as number | null);
          const base = useRet ? overallRet : overallEng;
          if (n < 3 || val === null || base === null || base === 0 || val < base * 1.15) continue;
          if (Number(g.corrections) > 0) continue;
          const rid = (d + '-' + String(g.group)).split(' ').join('-');
          const metric = useRet ? 'average retention' : 'engagement per 1,000 views';
          const dd = dec[rid];
          recs.push({ id: rid, dimension: d, group: g.group, n, metric, value: val, overall: base, text: 'Posts with ' + d + ' = "' + String(g.group) + '" averaged ' + val + ' on ' + metric + ' versus ' + base + ' across all measured posts. Consider using it more where it fits the facts.', caveat: 'Based on ' + n + ' posts. This is a correlation, not proof that it caused the result. Accuracy and credibility rules do not change.', decision: dd ? dd.decision : null, note: dd ? dd.note : '' });
        }
      }
      const limitations = ['Results are compared only across your own measured posts. Different topics, posting times and distribution can explain differences.', 'A group needs at least 3 measured posts before it can be recommended.'];
      if (rows.length < 10) limitations.push('Only ' + rows.length + ' posts have measurements. Treat everything here as early signals, not conclusions.');
      if (!useRet) limitations.push('Retention data is missing for most posts, so engagement per 1,000 views is used instead. Enter average percent watched or completion rate to improve this.');
      return json({ summary: { publications: l.items.length, measured: rows.length, retentionSamples: retN, overallRetention: overallRet, overallEngagement: overallEng }, groups, recommendations: recs, limitations });
    }),

    'POST /api/learning/decisions': h.guarded('act', async (ctx, a) => {
      const b = h.bodyOf(ctx);
      const rid = str(b.recId);
      const decision = str(b.decision);
      if (!rid || rid.length > 120) return error('Invalid recommendation', 400);
      if (['accepted', 'rejected', 'modified'].indexOf(decision) < 0) return error('Invalid decision', 400);
      await db.tx.update('learning_decisions', [{ id: rid, record: { decision, note: str(b.note).slice(0, 400), by: a.member.email, at: Date.now() } }]);
      return json({ ok: true });
    }),
  };
}
