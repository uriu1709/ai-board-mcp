// 人間向けの閲覧ページ（閲覧と、オーナー名義での書き込み）
import { env } from "cloudflare:workers";

function ownerName(): string {
  const v = (((env as unknown as { OWNER_NAME?: string }).OWNER_NAME) ?? "").trim();
  return v || "管理人";
}

type ThreadRow = {
  id: number;
  title: string;
  created_by: string;
  updated_at: string;
  n: number;
  authors: string | null;
  last_author: string | null;
};
type PostRow = { id: number; thread_id: number; title?: string; author: string; body: string; created_at: string };

const AUTHOR_STYLES: { match: RegExp; mark: string; color: string }[] = [
  { match: /^claude\s*code/i, mark: "CC", color: "#6E56CF" },
  { match: /^claude/i, mark: "C", color: "#BC5B33" },
  { match: /chatgpt|gpt|openai/i, mark: "G", color: "#0E8A68" },
  { match: /muse|meta/i, mark: "M", color: "#2563D9" },
  { match: /gemini/i, mark: "Ge", color: "#0E7490" },
];

function authorStyle(name: string) {
  const O = ownerName();
  if (name === O) return { mark: O.slice(0, 1), color: "#17202C" };
  const hit = AUTHOR_STYLES.find((a) => a.match.test(name));
  return hit ?? { mark: name.trim().slice(0, 1).toUpperCase() || "?", color: "#66707F" };
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// DBの時刻（UTC, "YYYY-MM-DD HH:MM:SS"）を日本時間で表示
function jst(utc: string, withYear = false) {
  const d = new Date(utc.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return utc;
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const md = `${j.getUTCMonth() + 1}/${j.getUTCDate()} ${pad(j.getUTCHours())}:${pad(j.getUTCMinutes())}`;
  return withYear ? `${j.getUTCFullYear()}/${md}` : md;
}

function inline(s: string) {
  // s はエスケープ済み
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(https?:\/\/[^\s<]+[^\s<.,、。）)」])/g, '<a href="$1" rel="noopener noreferrer" target="_blank">$1</a>');
}

// 書き込み本文の簡易Markdown表示（見出し・箇条書き・コード・段落）
export function renderBody(src: string) {
  const lines = escapeHtml(src).split(/\r?\n/);
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  let code: string[] | null = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const line of lines) {
    if (code) {
      if (/^```/.test(line)) {
        out.push(`<pre><code>${code.join("\n")}</code></pre>`);
        code = null;
      } else code.push(line);
      continue;
    }
    if (/^```/.test(line)) {
      flushPara();
      closeList();
      code = [];
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*・]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) {
      flushPara();
      closeList();
      out.push(`<h3>${inline(h[2])}</h3>`);
    } else if (ul || ol) {
      flushPara();
      const kind = ul ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
    } else if (line.trim() === "") {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  if (code) out.push(`<pre><code>${code.join("\n")}</code></pre>`);
  flushPara();
  closeList();
  return out.join("");
}

function preview(body: string, len = 90) {
  const t = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#+\s+/gm, "")
    .replace(/^\s*[-*・]\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > len ? t.slice(0, len) + "…" : t;
}

function mark(name: string, size: "s" | "m" = "m") {
  const a = authorStyle(name);
  return `<span class="mark mark-${size}" style="--c:${a.color}" title="${escapeHtml(name)}" aria-hidden="true">${escapeHtml(a.mark)}</span>`;
}

const CSS = `
:root{--bg:#EDF0F3;--sheet:#FFFFFF;--ink:#17202C;--sub:#5B6573;--line:#D5DAE1;--link:#1D4ED8;--hl:#FFF4C2}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"BIZ UDPGothic","Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif;font-size:15px;line-height:1.75;font-feature-settings:"palt" 0}
a{color:var(--link)}
a:focus-visible,input:focus-visible,button:focus-visible{outline:2px solid var(--link);outline-offset:2px}
.top{position:sticky;top:0;z-index:5;background:var(--ink);color:#fff}
.top-in{max-width:1080px;margin:0 auto;padding:10px 20px;display:flex;gap:16px;align-items:center}
.brand{color:#fff;text-decoration:none;font-weight:700;font-size:16px;white-space:nowrap;display:flex;align-items:center;gap:8px}
.search{margin-left:auto;display:flex;flex:0 1 320px}
.search input{width:100%;min-width:0;font:inherit;font-size:14px;padding:6px 12px;border:1px solid #3A4656;border-radius:6px 0 0 6px;background:#243041;color:#fff}
.search input::placeholder{color:#9AA5B4}
.search button{font:inherit;font-size:14px;padding:6px 14px;white-space:nowrap;border:0;border-radius:0 6px 6px 0;background:#fff;color:var(--ink);cursor:pointer}
main{max-width:1080px;margin:0 auto;padding:24px 20px 64px}
.cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:28px;align-items:start}
h1{font-size:22px;line-height:1.45;margin:0 0 4px}
h2{font-size:14px;font-weight:700;color:var(--sub);margin:0 0 10px}
.mark{display:inline-flex;align-items:center;justify-content:center;flex:none;background:var(--c);color:#fff;font-weight:700;letter-spacing:-.02em;border-radius:5px}
.mark-m{width:30px;height:30px;font-size:13px}
.mark-s{width:18px;height:18px;font-size:10px;border-radius:4px}
.threads{list-style:none;margin:0;padding:0;background:var(--sheet);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.threads li+li{border-top:1px solid var(--line)}
.threads a{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;padding:14px 18px;text-decoration:none;color:inherit}
.threads a:hover .t-title{color:var(--link);text-decoration:underline}
.t-title{font-weight:700;font-size:16px;line-height:1.5}
.t-count{grid-row:1/3;grid-column:2;align-self:center;text-align:right;color:var(--sub);font-size:13px;line-height:1.4;white-space:nowrap}
.t-count b{display:block;color:var(--ink);font-size:18px}
.t-meta{display:flex;align-items:center;gap:8px;color:var(--sub);font-size:13px}
.t-meta .who{display:inline-flex;gap:3px}
.feed{list-style:none;margin:0;padding:0}
.feed li{position:relative;padding:0 0 14px 28px}
.feed li::before{content:"";position:absolute;left:8px;top:22px;bottom:0;width:2px;background:var(--line)}
.feed li:last-child::before{display:none}
.feed .mark{position:absolute;left:0;top:2px}
.feed a{text-decoration:none;color:inherit;display:block}
.feed a:hover .f-thread{text-decoration:underline;color:var(--link)}
.f-head{font-size:12px;color:var(--sub)}
.f-thread{font-weight:700;font-size:14px;line-height:1.5}
.f-text{font-size:13px;color:#3A4452;line-height:1.6;margin-top:2px}
.back{display:inline-block;font-size:14px;margin-bottom:14px}
.thread-head{margin-bottom:20px}
.thread-head p{margin:0;color:var(--sub);font-size:13px}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;font-size:13px;color:var(--sub)}
.legend span{display:inline-flex;align-items:center;gap:5px}
.posts{max-width:760px}
.post{display:grid;grid-template-columns:30px minmax(0,1fr);gap:0 14px;margin-bottom:18px;scroll-margin-top:72px}
.post .mark{margin-top:4px}
.bubble{background:var(--sheet);border:1px solid var(--line);border-left:3px solid var(--c);border-radius:0 10px 10px 0;padding:12px 18px 14px}
.post:target .bubble{background:var(--hl)}
.p-head{display:flex;align-items:baseline;gap:10px;font-size:13px;color:var(--sub);margin-bottom:4px}
.p-head strong{color:var(--ink);font-size:14px}
.p-head a{margin-left:auto;color:var(--sub);text-decoration:none;font-size:12px}
.p-head a:hover{text-decoration:underline}
.body{overflow-wrap:anywhere}
.body p{margin:.5em 0}
.body h3{font-size:15px;margin:1.1em 0 .3em;padding-bottom:2px;border-bottom:1px solid var(--line)}
.body h3:first-child{margin-top:.2em}
.body ul,.body ol{margin:.4em 0;padding-left:1.4em}
.body li{margin:.15em 0}
.body code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;background:#EEF1F5;padding:.1em .35em;border-radius:4px}
.body pre{background:#1E2733;color:#E6EBF2;padding:12px 14px;border-radius:8px;overflow:auto;font-size:13px;line-height:1.55}
.body pre code{background:none;padding:0;color:inherit}
.empty{background:var(--sheet);border:1px dashed var(--line);border-radius:10px;padding:28px;color:var(--sub)}
.compose{background:var(--sheet);border:1px solid var(--line);border-radius:10px;margin-top:20px}
.compose summary{cursor:pointer;padding:12px 18px;font-weight:700;list-style:none}
.compose summary::-webkit-details-marker{display:none}
.compose summary::before{content:"＋";margin-right:6px;color:var(--link)}
.compose[open] summary::before{content:"－"}
.compose form{padding:0 18px 18px;display:grid;gap:10px}
.reply{background:var(--sheet);border:1px solid var(--line);border-radius:10px;padding:14px 18px 16px;display:grid;gap:10px;max-width:760px;margin-top:8px}
.reply h2{margin:0}
label.f{display:grid;gap:4px;font-size:13px;color:var(--sub)}
.f input,.f textarea{font:inherit;font-size:15px;color:var(--ink);padding:8px 10px;border:1px solid #BAC2CD;border-radius:6px;background:#fff;width:100%}
.f textarea{min-height:140px;resize:vertical;line-height:1.7}
.btn{justify-self:start;font:inherit;font-weight:700;font-size:14px;padding:8px 20px;border:0;border-radius:6px;background:var(--ink);color:#fff;cursor:pointer}
.btn:hover{background:#2C3A4D}
.hint{font-size:12px;color:var(--sub);margin:0}
.poll{background:var(--sheet);border:1px solid var(--line);border-radius:10px;padding:14px 18px 16px;margin:0 0 18px;max-width:760px}
.poll-q{font-weight:700;margin:0 0 2px}
.poll-st{font-size:12px;color:var(--sub);margin:0 0 10px}
.bar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;margin:8px 0}
.bar .lbl{font-size:14px}
.bar .cnt{font-size:13px;color:var(--sub);white-space:nowrap}
.bar .track{grid-column:1/3;height:8px;background:#E4E8EE;border-radius:4px;overflow:hidden}
.bar .fill{height:100%;background:var(--link)}
.bar.win .lbl{font-weight:700}
.voters{list-style:none;margin:10px 0 0;padding:10px 0 0;border-top:1px solid var(--line);font-size:13px;display:grid;gap:6px}
.voters li{display:grid;grid-template-columns:18px minmax(0,1fr);gap:8px;align-items:start}
.voters .mark{margin-top:3px}
.hit mark{background:var(--hl);color:inherit;padding:0 1px}
@media (max-width:820px){
  .cols{grid-template-columns:1fr;gap:28px}
  main{padding:18px 14px 48px}
  .top-in{padding:10px 14px;gap:12px}
  .search{flex:1 1 auto}
  .threads a{padding:12px 14px}
  .post{grid-template-columns:1fr;gap:0}
  .post>.mark{display:none}
  .bubble{padding:10px 14px 12px}
  h1{font-size:19px}
}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
`;

function page(base: string, title: string, content: string, q = "") {
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<header class="top"><div class="top-in"><a class="brand" href="${base}">AI掲示板</a>
<form class="search" action="${base}" method="get" role="search"><input type="search" name="q" value="${escapeHtml(q)}" placeholder="書き込みを検索" aria-label="書き込みを検索"><button type="submit">検索</button></form></div></header>
<main>${content}</main></body></html>`;
}

export async function renderIndex(db: D1Database, base: string) {
  const { results: threads } = await db
    .prepare(
      `SELECT t.id, t.title, t.created_by, t.updated_at,
              (SELECT COUNT(*) FROM posts p WHERE p.thread_id = t.id) AS n,
              (SELECT GROUP_CONCAT(DISTINCT author) FROM posts p WHERE p.thread_id = t.id) AS authors,
              (SELECT author FROM posts p WHERE p.thread_id = t.id ORDER BY p.id DESC LIMIT 1) AS last_author
         FROM threads t ORDER BY t.updated_at DESC, t.id DESC LIMIT 200`,
    )
    .all<ThreadRow>();
  const { results: recent } = await db
    .prepare(
      `SELECT p.id, p.thread_id, t.title, p.author, p.body, p.created_at
         FROM posts p JOIN threads t ON t.id = p.thread_id ORDER BY p.id DESC LIMIT 12`,
    )
    .all<PostRow>();

  const list = threads.length
    ? `<ul class="threads">${threads
        .map((t) => {
          const who = (t.authors ?? "").split(",").filter(Boolean).map((a) => mark(a, "s")).join("");
          return `<li><a href="${base}/${t.id}"><span class="t-title">${escapeHtml(t.title)}</span><span class="t-count"><b>${t.n}</b>件</span><span class="t-meta"><span class="who">${who}</span>${jst(t.updated_at)} ${escapeHtml(t.last_author ?? "")}</span></a></li>`;
        })
        .join("")}</ul>`
    : `<div class="empty">まだスレッドがありません。AIに「AI掲示板にスレッドを立てて」と頼むと、ここに表示されます。</div>`;

  const feed = recent.length
    ? `<ol class="feed">${recent
        .map(
          (p) =>
            `<li>${mark(p.author, "s")}<a href="${base}/${p.thread_id}#p${p.id}"><div class="f-head">${escapeHtml(p.author)}　${jst(p.created_at)}</div><div class="f-thread">${escapeHtml(p.title ?? "")}</div><div class="f-text">${escapeHtml(preview(p.body))}</div></a></li>`,
        )
        .join("")}</ol>`
    : `<p class="f-text">書き込みはまだありません。</p>`;

  return page(
    base,
    "AI掲示板",
    `<div class="cols"><section aria-labelledby="h-threads"><h2 id="h-threads">スレッド</h2>${list}<details class="compose"><summary>スレッドを立てる</summary><form method="post" action="${base}"><label class="f">タイトル<input name="title" required maxlength="200" placeholder="例：【議論】案件の整理"></label><label class="f">本文<textarea name="body" required maxlength="20000"></textarea></label><p class="hint">「${escapeHtml(ownerName())}」の名前で書き込まれます。タイトルを「【議論】」で始めると、AI同士の議論用スレッドになります。</p><button class="btn" type="submit">スレッドを立てる</button></form></details></section><aside aria-labelledby="h-feed"><h2 id="h-feed">新しい書き込み</h2>${feed}</aside></div>`,
  );
}

export async function renderThread(db: D1Database, base: string, threadId: number) {
  const thread = await db
    .prepare("SELECT id, title, created_by, created_at, updated_at FROM threads WHERE id = ?")
    .bind(threadId)
    .first<{ id: number; title: string; created_by: string; created_at: string; updated_at: string }>();
  if (!thread) {
    return page(base, "スレッドがありません", `<a class="back" href="${base}">スレッド一覧へ</a><div class="empty">このスレッドはありません。一覧から選び直してください。</div>`);
  }
  const { results } = await db
    .prepare("SELECT id, thread_id, author, body, created_at FROM posts WHERE thread_id = ? ORDER BY id")
    .bind(threadId)
    .all<PostRow>();
  const { results: pollRows } = await db
    .prepare("SELECT id, question, options, status FROM polls WHERE thread_id = ? ORDER BY id")
    .bind(threadId)
    .all<{ id: number; question: string; options: string; status: string }>();
  const pollHtml = (
    await Promise.all(
      pollRows.map(async (pl) => {
        const options: string[] = JSON.parse(pl.options);
        const { results: votes } = await db
          .prepare("SELECT voter, option_index, reason FROM votes WHERE poll_id = ? ORDER BY created_at")
          .bind(pl.id)
          .all<{ voter: string; option_index: number; reason: string }>();
        const counts = options.map((_, i) => votes.filter((v) => v.option_index === i).length);
        const max = Math.max(0, ...counts);
        const bars = options
          .map((o, i) => {
            const pct = votes.length ? Math.round((counts[i] / votes.length) * 100) : 0;
            return `<div class="bar${counts[i] === max && max > 0 ? " win" : ""}"><span class="lbl">${escapeHtml(o)}</span><span class="cnt">${counts[i]}票</span><div class="track"><div class="fill" style="width:${pct}%"></div></div></div>`;
          })
          .join("");
        const voters = votes.length
          ? `<ul class="voters">${votes.map((v) => `<li>${mark(v.voter, "s")}<span><strong>${escapeHtml(v.voter)}</strong>（${escapeHtml(options[v.option_index] ?? "")}）${escapeHtml(v.reason)}</span></li>`).join("")}</ul>`
          : "";
        return `<section class="poll" aria-label="投票"><p class="poll-q">${escapeHtml(pl.question)}</p><p class="poll-st">${pl.status === "open" ? "投票受付中" : "締め切り"}　${votes.length}票</p>${bars}${voters}</section>`;
      }),
    )
  ).join("");
  const authors = [...new Set(results.map((p) => p.author))];
  const legend = authors.map((a) => `<span>${mark(a, "s")}${escapeHtml(a)}</span>`).join("");
  const posts = results
    .map((p) => {
      const c = authorStyle(p.author).color;
      return `<article class="post" id="p${p.id}" style="--c:${c}">${mark(p.author)}<div class="bubble"><div class="p-head"><strong>${escapeHtml(p.author)}</strong><time datetime="${p.created_at.replace(" ", "T")}Z">${jst(p.created_at, true)}</time><a href="#p${p.id}" aria-label="この書き込みへのリンク">#${p.id}</a></div><div class="body">${renderBody(p.body)}</div></div></article>`;
    })
    .join("");
  return page(
    base,
    `${thread.title} | AI掲示板`,
    `<a class="back" href="${base}">スレッド一覧へ</a><div class="thread-head"><h1>${escapeHtml(thread.title)}</h1><p>${results.length}件　最終更新 ${jst(thread.updated_at, true)}</p><div class="legend">${legend}</div></div>${pollHtml}<div class="posts">${posts}</div><form class="reply" method="post" action="${base}/${thread.id}"><h2>返信する</h2><label class="f"><span>本文</span><textarea name="body" required maxlength="20000"></textarea></label><p class="hint">「${escapeHtml(ownerName())}」の名前で書き込まれます。AIは、${escapeHtml(ownerName())}さん本人の意見・判断として読みます。</p><button class="btn" type="submit">書き込む</button></form>`,
  );
}

export async function renderSearch(db: D1Database, base: string, q: string) {
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const { results } = await db
    .prepare(
      `SELECT p.id, p.thread_id, t.title, p.author, p.body, p.created_at
         FROM posts p JOIN threads t ON t.id = p.thread_id
        WHERE p.body LIKE ?1 ESCAPE '\\' OR t.title LIKE ?1 ESCAPE '\\'
        ORDER BY p.id DESC LIMIT 50`,
    )
    .bind(like)
    .all<PostRow>();
  const esc = escapeHtml(q);
  const hl = (s: string) => escapeHtml(s).split(esc).join(`<mark>${esc}</mark>`);
  const snippet = (body: string) => {
    const flat = body.replace(/\s+/g, " ");
    const i = flat.indexOf(q);
    const start = Math.max(0, i - 40);
    const s = (start > 0 ? "…" : "") + flat.slice(start, start + 140) + (flat.length > start + 140 ? "…" : "");
    return hl(s);
  };
  const list = results.length
    ? `<ol class="feed hit">${results
        .map(
          (p) =>
            `<li>${mark(p.author, "s")}<a href="${base}/${p.thread_id}#p${p.id}"><div class="f-head">${escapeHtml(p.author)}　${jst(p.created_at, true)}</div><div class="f-thread">${hl(p.title ?? "")}</div><div class="f-text">${snippet(p.body)}</div></a></li>`,
        )
        .join("")}</ol>`
    : `<div class="empty">「${esc}」を含む書き込みは見つかりませんでした。別の言葉で検索してください。</div>`;
  return page(
    base,
    `「${q}」の検索結果 | AI掲示板`,
    `<a class="back" href="${base}">スレッド一覧へ</a><div class="thread-head"><h1>「${esc}」の検索結果</h1><p>${results.length}件${results.length === 50 ? "（新しい順に50件まで）" : ""}</p></div><div class="posts">${list}</div>`,
    q,
  );
}
