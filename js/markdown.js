// Markdown mínimo y seguro: todo se escapa antes de dar formato.
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(src) {
  const keep = [];
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`;
  let s = src.replace(/\u0000/g, '');
  s = s.replace(/(`+)([\s\S]+?)\1/g, (_, t, code) => hold(`<code>${esc(code.trim())}</code>`));
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_, text, url) =>
    hold(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`));
  s = s.replace(/https?:\/\/[^\s<>()\u0000]+[^\s<>().,;:!?\u0000]/g, (url) =>
    hold(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`));
  s = esc(s)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?![\w_])/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/ {2,}\n|\n/g, '<br>');
  while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
  return s;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEAD = /^(#{1,6})\s+(.*?)\s*#*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TSEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const width = (s) => s.replace(/\t/g, '    ').length;
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

function codeBlock(lang, code) {
  const see = /^(html|svg)$/i.test(lang) ? '<button type="button" data-act="preview">Ver resultado</button>' : '';
  return `<figure class="code"><figcaption><span>${esc(lang || 'texto')}</span>${see}<button type="button" data-act="copy-code">Copiar</button></figcaption><pre tabindex="0"><code>${esc(code)}</code></pre></figure>`;
}

function list(lines, i) {
  const [, pad, mark] = lines[i].match(ITEM);
  const base = width(pad);
  const ordered = /\d/.test(mark);
  const items = [];
  while (i < lines.length) {
    const m = lines[i].match(ITEM);
    if (!m || width(m[1]) !== base || /\d/.test(m[2]) !== ordered) break;
    const body = [m[3]];
    i++;
    while (i < lines.length) {
      const l = lines[i];
      const n = l.match(ITEM);
      if (n && width(n[1]) <= base) break;
      if (!l.trim()) {
        const next = lines.slice(i + 1).find((x) => x.trim());
        if (next === undefined || width(next.match(/^\s*/)[0]) <= base) break;
      } else if (!n && width(l.match(/^\s*/)[0]) <= base && (HEAD.test(l) || FENCE.test(l) || RULE.test(l))) break;
      body.push(l);
      i++;
    }
    const min = Math.min(...body.slice(1).filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length), 99);
    const inner = blocks([body[0], ...body.slice(1).map((l) => l.slice(min))]);
    items.push(`<li>${inner.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`);
    // Una línea en blanco entre elementos no corta la lista.
    let j = i;
    while (j < lines.length && !lines[j].trim()) j++;
    const n = j < lines.length && lines[j].match(ITEM);
    if (n && width(n[1]) === base && /\d/.test(n[2]) === ordered) i = j;
  }
  const start = ordered ? parseInt(mark, 10) : 1;
  return [ordered ? `<ol${start !== 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`, i];
}

function blocks(lines) {
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m = l.match(FENCE);
    if (m) {
      const end = new RegExp(`^\\s*${m[1][0]}{${m[1].length},}\\s*$`);
      const code = [];
      i++;
      while (i < lines.length && !end.test(lines[i])) code.push(lines[i++]);
      i++;
      html += codeBlock(m[2], code.join('\n'));
      continue;
    }
    if ((m = l.match(HEAD))) { const n = Math.min(m[1].length + 1, 5); html += `<h${n}>${inline(m[2])}</h${n}>`; i++; continue; }
    if (RULE.test(l)) { html += '<hr>'; i++; continue; }
    if (/^\s*>/.test(l)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*> ?/, ''));
      html += `<blockquote>${blocks(q)}</blockquote>`;
      continue;
    }
    if (l.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TSEP.test(lines[i + 1]) && cells(l).length === cells(lines[i + 1]).length) {
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      html += `<div class="table" tabindex="0"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    if (ITEM.test(l)) { const [h, n] = list(lines, i); html += h; i = n; continue; }
    const p = [l.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !HEAD.test(lines[i]) && !RULE.test(lines[i]) && !/^\s*>/.test(lines[i]) && !ITEM.test(lines[i])) p.push(lines[i++].trimStart());
    html += `<p>${inline(p.join('\n'))}</p>`;
  }
  return html;
}

export const markdown = (src) => blocks(String(src).replace(/\r\n?/g, '\n').split('\n'));

// Separa el razonamiento (<think>…</think>) de la respuesta, también a mitad de la escritura.
export function splitThink(raw) {
  const end = raw.indexOf('</think>');
  if (end >= 0) return { think: raw.slice(0, end).replace(/^\s*<think>/, '').trim(), text: raw.slice(end + 8).trimStart() };
  const s = raw.trimStart();
  if (s.startsWith('<think>')) return { think: s.slice(7).trim(), text: '' };
  if (s && '<think>'.startsWith(s)) return { think: '', text: '' };
  return { think: '', text: raw };
}
