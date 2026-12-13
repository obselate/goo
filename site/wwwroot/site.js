import { highlight } from './snippets.js'

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const root = document.documentElement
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
const guide = location.pathname.split('/').pop().split('.')[0]
const inlineLanguage = LANGS[guide] ? guide : location.pathname.includes('/api/') ? 'csharp' : 'gsharp'
for (const code of $$('.prose :not(pre) > code')) {
  highlight(code, inlineLanguage)
}
for (const code of $$('.prose pre > code')) {
  const pre = code.parentElement, lang = code.className.match(/language-(\S+)/)?.[1] || '', text = code.textContent.replace(/\n$/, '');
  const rows = /^(sh|bash)$/.test(lang) && !/\\$|^[\s#]/m.test(text);
  const wrapper = document.createElement('div')
  wrapper.innerHTML = rows
    ? `<div class="cmds">${text.split('\n').filter(Boolean).map(c => `<div class="cmd copyable" data-text="${esc(c).replace(/"/g, '&quot;')}"><code>${esc(c)}</code>${COPY}</div>`).join('')}</div>`
    : `<div class="codebox copyable"><div class="bar"><span>${LANGS[lang] || lang || 'text'}</span>${COPY}</div><pre class="src" tabindex="0"><code>${esc(text)}</code></pre></div>`;
  for (const snippet of $$('code', wrapper)) highlight(snippet, lang, !rows)
  pre.replaceWith(wrapper.firstElementChild)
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
  marks = $$(':scope > h2[id], :scope > .members', content);
  const members = $$('.members', content)
  if (members.length) {
    follow.classList.add('member-index')
    for (const group of marks) {
      const item = document.createElement('li')
      const heading = $('summary', group).textContent
      item.innerHTML = `<a href="#${group.id}">${esc(heading)}</a><ul></ul>`
      const list = $('ul', item)
      const links = new Set()
      for (const section of $$('section', group)) {
        const name = section.dataset.name
        if (!links.has(name)) {
          const row = document.createElement('li')
          const label = name.startsWith('op_') ? $('code', section).textContent.split('operator ').pop().split('(')[0] : name
          row.innerHTML = `<a href="#${section.id}">${esc(label)}</a>`
          list.append(row)
          links.add(name)
        }
      }
      for (const link of $$('div > a', group)) {
        const row = document.createElement('li')
        row.append(link.cloneNode(true))
        list.append(row)
      }
      outline.append(item)
    }
    const filter = document.createElement('input')
    filter.type = 'search'
    filter.placeholder = 'Filter members'
    filter.setAttribute('aria-label', filter.placeholder)
    const empty = document.createElement('p')
    empty.hidden = true
    empty.textContent = 'No matching members'
    outline.before(filter)
    outline.after(empty)
    filter.oninput = () => {
      const query = filter.value.trim().toLowerCase()
      for (const group of outline.children) {
        for (const row of $$('li', group)) row.hidden = !row.textContent.toLowerCase().includes(query)
        group.hidden = !group.querySelector('li:not([hidden])')
      }
      empty.hidden = !!outline.querySelector('li:not([hidden])')
      outline.scrollTop = 0
    }
  } else {
    outline.innerHTML = marks.map(h => `<li><a href="#${h.id}">${esc(h.textContent)}</a></li>`).join('')
  }
  follow.hidden = !members.length && marks.length < 2
  article.classList.toggle('wide', follow.hidden);
  const search = $('.side input'), nav = $('#nav-groups')
  let saved
  const groups = $$('details', nav)
  const current = $('[aria-current]', nav)
  const previous = JSON.parse(sessionStorage.getItem('goo-sidebar'))
  sessionStorage.removeItem('goo-sidebar')
  const restored = previous?.path === location.pathname
  for (const [i, group] of groups.entries()) {
    if (restored) group.open = previous.open.includes(i)
    if (group.contains(current)) group.open = true
  }
  if (restored) nav.scrollTop = previous.scroll
  if (current) {
    const bounds = nav.getBoundingClientRect()
    const row = current.getBoundingClientRect()
    if (row.top < bounds.top || row.bottom > bounds.bottom)
      nav.scrollTop += row.top - bounds.top - (bounds.height - row.height) / 2
    if (restored && previous.height && row.height) {
      current.style.setProperty('--from', (previous.top - current.getBoundingClientRect().top) + 'px')
      current.style.setProperty('--stretch', previous.height / row.height)
      current.classList.add('moving')
      current.addEventListener('animationend', e => { if (e.animationName === 'select-row') current.classList.remove('moving') })
    }
  }
  nav.addEventListener('click', e => {
    const link = e.target.closest('a')
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const row = current?.getBoundingClientRect()
    const open = groups.flatMap((group, i) => (saved?.open[i] ?? group.open) ? [i] : [])
    sessionStorage.setItem('goo-sidebar', JSON.stringify({
      path: link.pathname, open, scroll: saved?.scroll ?? nav.scrollTop, top: row?.top, height: row?.height
    }))
  })
  function openTopic() {
    const topic = document.getElementById(location.hash.slice(1))
    const group = topic?.closest('details')
    if (group) group.open = true
  }
  openTopic()
  addEventListener('hashchange', openTopic)
  const branches = [...groups, ...$$('.catalog details')]
  const items = $$('li', nav).map(item => {
    const labels = groups.filter(group => group.contains(item)).map(group => group.firstElementChild.textContent)
    const text = [item.textContent, item.dataset.members, ...labels].join(' ').toLowerCase()
    return { item, text }
  })
  search.oninput = () => {
    const query = search.value.trim().toLowerCase()
    if (query && !saved) saved = { open: branches.map(d => d.open), scroll: nav.scrollTop }
    const matches = new Set()
    for (const { item, text } of items) {
      item.hidden = !text.includes(query)
      if (!item.hidden) matches.add($('a', item).href)
    }
    for (const item of $$('.catalog li')) item.hidden = !matches.has($('a', item).href)
    const list = $('.type-list')
    if (list) list.classList.toggle('empty', !list.querySelector('li:not([hidden])'))
    for (const [i, group] of branches.entries()) {
      group.hidden = !group.querySelector('li:not([hidden])')
      if (query) group.open = !group.hidden
      else if (saved) group.open = saved.open[i]
    }
    $('.side p').hidden = !!matches.size
    nav.scrollTop = query ? 0 : saved?.scroll || 0
    if (!query) saved = null
  }
  addEventListener('keydown', e => { if (e.key === '/' && !e.target.closest('input, [contenteditable]')) { e.preventDefault(); search.focus(); } });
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
  $$(':scope > li > a', outline).forEach((a, i) => i === cur ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current'));
}
addEventListener('scroll', req, { passive: true });
addEventListener('resize', req);
req()
