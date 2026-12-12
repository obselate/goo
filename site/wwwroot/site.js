const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const root = document.documentElement
const TOKENS = /("[^"]*")|\b(package|import|class|struct|data|enum|interface|private|public|internal|shared|var|let|override|func|init|return|if|else|for|in|switch|case|nil|true|false|new|using|guard)\b|\b(int32|int64|float32|float64|bool|string|[A-Z]\w*)\b|\b(\d+(?:\.\d+)?)\b|(\/\/.*)/g;
const ICONS = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  reset: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v5h5"/></svg>',
  theme: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};
const COPY = `<button class="icon-btn copy" type="button" aria-label="Copy" title="Copy">${ICONS.copy}</button>`;
const LANGS = { gsharp: 'G#', gs: 'G#', csharp: 'C#', cs: 'C#', fsharp: 'F#', vb: 'Visual Basic', 'visual-basic': 'Visual Basic', powershell: 'PowerShell' };
for (const el of $$('[data-icon]')) el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon]);
const highlight = (src, gsharp) => esc(src).split('\n').map(line => '<span class="line">' + (gsharp ? line.replace(TOKENS, (m, s, k, t, n, c) => {
  return `<span class="${s ? 's' : k ? 'k' : t ? 't' : n ? 'n' : 'c'}">${m}</span>`;
}) : line) + '</span>').join('\n');
for (const code of $$('.prose pre > code')) {
  const pre = code.parentElement, lang = code.className.match(/language-(\S+)/)?.[1] || '', text = code.textContent.replace(/\n$/, '');
  const rows = /^(sh|bash)$/.test(lang) && !/\\$|^[\s#]/m.test(text);
  pre.outerHTML = rows
    ? `<div class="cmds">${text.split('\n').filter(Boolean).map(c => `<div class="cmd copyable" data-text="${esc(c).replace(/"/g, '&quot;')}"><code>${esc(c)}</code>${COPY}</div>`).join('')}</div>`
    : `<div class="codebox copyable"><div class="bar"><span>${LANGS[lang] || lang || 'text'}</span>${COPY}</div><pre class="src" tabindex="0"><code>${highlight(text, LANGS[lang] === 'G#')}</code></pre></div>`;
}
for (const table of $$('.prose table')) table.outerHTML = `<div class="table" tabindex="0">${table.outerHTML}</div>`;
const status = $('#status');
const copied = (b, box) => {
  clearTimeout(b.timer);
  b.dataset.label ??= b.getAttribute('aria-label');
  b.setAttribute('aria-label', 'Copied');
  b.classList.add('ok');
  box.classList.add('copied');
  status.textContent = 'Copied';
  b.timer = setTimeout(() => {
    b.classList.remove('ok');
    b.setAttribute('aria-label', b.dataset.label);
    box.classList.remove('copied');
    status.textContent = '';
  }, 1500);
};
document.addEventListener('click', e => {
  const b = e.target.closest('.copy');
  if (b) {
    const box = b.closest('.copyable'), c = $('code', box).cloneNode(true);
    for (const h of $$('.hint', c)) h.remove();
    const text = box.dataset.text ?? c.textContent, area = document.createElement('textarea');
    const fallback = () => {
      area.value = text;
      area.style.cssText = 'position:fixed;top:0;opacity:0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      b.focus();
      ok ? copied(b, box) : status.textContent = 'Copy failed';
    };
    navigator.clipboard ? navigator.clipboard.writeText(text).then(() => copied(b, box), fallback) : fallback();
  }
  if (e.target.closest('.nav a, .side a')) document.body.classList.remove('open');
});
$('#theme').onclick = () => {
  const t = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = t;
  localStorage.setItem('goo-theme', t);
};
$('#menu').onclick = e => e.currentTarget.setAttribute('aria-expanded', document.body.classList.toggle('open'));
const article = $('.article'), outline = $('.outline'), follow = $('.follow');
let marks = [];
if (article) {
  const content = $('#steps');
  marks = $$(':scope > h2[id]', content);
  outline.innerHTML = marks.map(h => `<li><a href="#${h.id}">${esc(h.textContent)}</a></li>`).join('');
  follow.hidden = marks.length < 2;
  article.classList.toggle('wide', follow.hidden);
  const search = $('.side input');
  search.oninput = () => {
    $('.side').scrollTop = 0;
    const query = search.value.trim().toLowerCase();
    for (const ul of $$('#nav-groups ul')) {
      let shown = 0;
      for (const li of ul.children) shown += !(li.hidden = !(li.textContent + ' ' + (li.dataset.members || '')).toLowerCase().includes(query));
      ul.hidden = ul.previousElementSibling.hidden = !shown;
    }
    $('.side p').hidden = !!$('#nav-groups li:not([hidden])');
  };
  addEventListener('keydown', e => { if (e.key === '/' && !e.target.closest('input, [contenteditable]')) { e.preventDefault(); search.focus(); } });
  const current = $('#nav-groups [aria-current]'), side = $('.side');
  if (current) side.scrollTop = current.offsetTop - side.clientHeight / 2;
}

let q = 0;
const req = () => q || (q = requestAnimationFrame(tick));
function tick() {
  q = 0;
  if (!marks.length) return;
  const top = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0, max = root.scrollHeight - innerHeight;
  const line = top + (innerHeight - top) * (.25 + .75 * (max > 0 ? clamp(scrollY / max) : 1));
  const cur = Math.max(0, marks.findLastIndex(s => s.getBoundingClientRect().top < line));
  follow.dataset.focus = cur;
  $$('a', outline).forEach((a, i) => i === cur ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current'));
}
addEventListener('scroll', req, { passive: true });
addEventListener('resize', req);
req()
