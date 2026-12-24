/* Nestling preview feedback layer v2 — preview-only, no vendors, no cards.
   Device mode (ENDPOINT empty): notes live in this browser's localStorage and are
   handed off as one WhatsApp message / copied text.
   Shared mode (ENDPOINT set to a Google Apps Script /exec URL): every note and
   reply is stored in a Google Sheet, everyone with the link sees the same
   comments, replies show under each note, and answered sections turn green. */
(function () {
  'use strict';

  var HOST_OK = /(^|\.)github\.io$/.test(location.hostname) ||
    location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!HOST_OK) return;

  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbyc-SldvBWCHrnmGGpsa5IfmNFnhJfKk2AvztCuRg8Z5Cu3EMtsc8vdyWOG77TV0uEJ/exec';
  var SHARED = !!ENDPOINT;

  var LS_NOTES = 'nestling_feedback_v1';
  var LS_OUTBOX = 'nestling_feedback_outbox';
  var LS_AUTHOR = 'nestling_feedback_author';
  var SEL = 'p, h1, h2, h3, h4, h5, li, blockquote, td, img';
  var EXCLUDE = '.site-nav, .footer, nav, #ndfb-root';
  var PINK = '#f0629e', INDIGO = '#4a5092', TEAL = '#33bfc9', GREEN = '#3a9d6e';

  /* ---------- storage ---------- */
  function lsGet(k) {
    try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  var notes = lsGet(LS_NOTES);      /* device-mode notes */
  var outbox = lsGet(LS_OUTBOX);    /* shared-mode events waiting to post */
  var shared = { notes: [], replies: {} }; /* fetched shared state */
  function getAuthor() {
    try { return localStorage.getItem(LS_AUTHOR) || ''; } catch (e) { return ''; }
  }
  function setAuthor(n) { try { localStorage.setItem(LS_AUTHOR, n); } catch (e) {} }

  /* ---------- helpers ---------- */
  function norm(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function snip(t, n) { t = norm(t); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  function esc(t) { return (t || '').replace(/</g, '&lt;'); }
  function blockText(el) {
    if (el.tagName === 'IMG') {
      var src = (el.getAttribute('src') || '').split('/').pop();
      return 'PHOTO: ' + (el.getAttribute('alt') || src || 'image');
    }
    return norm(el.textContent);
  }
  function nearestHeading(el) {
    var n = el;
    while (n && n !== document.body) {
      var p = n.previousElementSibling;
      while (p) {
        if (/^H[1-4]$/.test(p.tagName)) return snip(p.textContent, 70);
        var h = p.querySelector && p.querySelector('h1,h2,h3,h4');
        if (h) return snip(h.textContent, 70);
        p = p.previousElementSibling;
      }
      n = n.parentElement;
    }
    return '';
  }
  function pagePath() { return location.pathname.replace(/index\.html$/, ''); }
  function pageTitle() {
    return norm((document.title || pagePath()).replace(/\s*\|.*$/, ''));
  }
  function newId() { return Date.now() + '' + Math.floor(Math.random() * 999); }
  function stamp() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
  function activeNotes() {
    if (!SHARED) return notes;
    var pend = [];
    for (var i = 0; i < outbox.length; i++) {
      if (outbox[i].kind === 'note') pend.push(outbox[i]);
    }
    return shared.notes.concat(pend);
  }
  function repliesFor(id) { return shared.replies[id] || []; }

  /* ---------- networking (shared mode) ---------- */
  function postEv(ev) {
    if (!SHARED) return;
    try {
      fetch(ENDPOINT, {
        method: 'POST', mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(ev)
      }).catch(function () { queue(ev); });
    } catch (e) { queue(ev); }
  }
  function queue(ev) {
    if (outbox.indexOf(ev) === -1) outbox.push(ev);
    lsSet(LS_OUTBOX, outbox);
  }
  function flushOutbox() {
    if (!SHARED || !outbox.length) return;
    var pend = outbox.slice();
    outbox = [];
    lsSet(LS_OUTBOX, outbox);
    for (var i = 0; i < pend.length; i++) postEv(pend[i]);
  }
  function fetchShared(done) {
    if (!SHARED) { done(); return; }
    var cb = 'ndfbCb' + Math.floor(Math.random() * 99999);
    var t = setTimeout(function () { cleanup(); done(); }, 8000);
    function cleanup() {
      clearTimeout(t);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      if (s.parentNode) s.parentNode.removeChild(s);
    }
    window[cb] = function (data) {
      try {
        var evs = (data && data.events) || [];
        shared.notes = []; shared.replies = {};
        for (var i = 0; i < evs.length; i++) {
          var ev = evs[i];
          if (ev.kind === 'note') shared.notes.push(ev);
          else if (ev.kind === 'reply' && ev.noteId) {
            (shared.replies[ev.noteId] = shared.replies[ev.noteId] || []).push(ev);
          }
        }
      } catch (e) {}
      cleanup(); done();
    };
    var s = document.createElement('script');
    s.src = ENDPOINT + (ENDPOINT.indexOf('?') > -1 ? '&' : '?') +
      'callback=' + cb + '&_=' + Date.now();
    s.onerror = function () { cleanup(); done(); };
    document.head.appendChild(s);
  }

  /* ---------- styles ---------- */
  var css = '' +
    '#ndfb-root{font-family:inherit;font-size:16px;line-height:1.45}' +
    '.ndfb-pill{position:fixed;z-index:99990;border:none;border-radius:999px;' +
    'padding:12px 18px;font-weight:600;font-size:15px;cursor:pointer;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.22);color:#fff}' +
    '#ndfb-toggle{right:max(16px,env(safe-area-inset-right,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)));background:' + PINK + '}' +
    '#ndfb-toggle.ndfb-on{background:' + INDIGO + '}' +
    '#ndfb-page{right:max(16px,env(safe-area-inset-right,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)) + 58px);background:' + TEAL + ';display:none}' +
    '#ndfb-send{left:max(16px,env(safe-area-inset-left,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)));background:' + INDIGO + ';display:none}' +
    '.ndfb-marked{outline:2px dashed ' + PINK + ' !important;outline-offset:3px;position:relative}' +
    '.ndfb-marked.ndfb-done{outline-color:' + GREEN + ' !important}' +
    '.ndfb-marked::after{content:attr(data-ndfb);position:absolute;top:-11px;right:-8px;' +
    'background:' + PINK + ';color:#fff;font-size:12px;font-weight:700;line-height:1;' +
    'padding:4px 7px;border-radius:999px;z-index:5}' +
    '.ndfb-marked.ndfb-done::after{background:' + GREEN + '}' +
    'body.ndfb-mode p,body.ndfb-mode li,body.ndfb-mode h1,body.ndfb-mode h2,' +
    'body.ndfb-mode h3,body.ndfb-mode h4,body.ndfb-mode img,body.ndfb-mode blockquote{cursor:pointer}' +
    '#ndfb-toast{position:fixed;z-index:99995;top:max(16px,env(safe-area-inset-top,0px));' +
    'left:50%;transform:translateX(-50%);background:' + INDIGO + ';color:#fff;' +
    'padding:10px 16px;border-radius:10px;font-size:14px;max-width:88vw;text-align:center;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.25)}' +
    '#ndfb-back{position:fixed;inset:0;background:rgba(20,22,40,.45);z-index:99991}' +
    '#ndfb-sheet{position:fixed;left:0;right:0;bottom:0;z-index:99992;background:#fff;' +
    'color:#222;border-radius:18px 18px 0 0;box-shadow:0 -6px 30px rgba(0,0,0,.3);' +
    'max-height:78vh;overflow-y:auto;padding:18px max(16px,env(safe-area-inset-left,0px)) ' +
    'calc(18px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-right,0px))}' +
    '#ndfb-sheet h3{margin:0 0 10px;font-size:17px;color:' + INDIGO + '}' +
    '.ndfb-quote{background:#fdeef5;border-left:4px solid ' + PINK + ';border-radius:8px;' +
    'padding:10px 12px;margin:0 0 12px;font-size:14px;color:#444}' +
    '.ndfb-tabs{display:flex;gap:8px;margin-bottom:12px}' +
    '.ndfb-tab{flex:1;border:2px solid ' + INDIGO + ';background:#fff;color:' + INDIGO + ';' +
    'border-radius:10px;padding:10px 6px;font-weight:600;font-size:14px;cursor:pointer}' +
    '.ndfb-tab.ndfb-sel{background:' + INDIGO + ';color:#fff}' +
    '#ndfb-text{width:100%;box-sizing:border-box;min-height:96px;border:1.5px solid #c9cce4;' +
    'border-radius:10px;padding:10px;font:inherit;font-size:15px}' +
    '#ndfb-name{width:100%;box-sizing:border-box;border:1.5px solid #c9cce4;border-radius:10px;' +
    'padding:10px;font:inherit;font-size:15px;margin-bottom:10px}' +
    '.ndfb-row{display:flex;gap:10px;margin-top:12px}' +
    '.ndfb-btn{flex:1;border:none;border-radius:10px;padding:12px;font-weight:700;' +
    'font-size:15px;cursor:pointer}' +
    '.ndfb-btn-p{background:' + PINK + ';color:#fff}' +
    '.ndfb-btn-s{background:#eceef7;color:' + INDIGO + '}' +
    '.ndfb-item{border:1px solid #e3e5f0;border-radius:10px;padding:10px 12px;margin:8px 0;' +
    'font-size:14px;position:relative}' +
    '.ndfb-item b{color:' + INDIGO + '}' +
    '.ndfb-reply{background:#f1faf5;border-left:3px solid ' + GREEN + ';border-radius:6px;' +
    'padding:8px 10px;margin-top:8px;font-size:13px}' +
    '.ndfb-reply b{color:' + GREEN + '}' +
    '.ndfb-rbtn{border:none;background:none;color:' + INDIGO + ';font-weight:600;' +
    'font-size:13px;cursor:pointer;padding:6px 0 0;text-decoration:underline}' +
    '.ndfb-rbox{margin-top:8px}' +
    '.ndfb-rbox textarea{width:100%;box-sizing:border-box;min-height:64px;' +
    'border:1.5px solid #c9cce4;border-radius:8px;padding:8px;font:inherit;font-size:14px}' +
    '.ndfb-del{position:absolute;top:6px;right:8px;border:none;background:none;' +
    'color:#b55;font-size:16px;cursor:pointer;padding:4px}' +
    '.ndfb-pg{margin:14px 0 4px;font-weight:700;color:' + PINK + ';font-size:14px}' +
    '.ndfb-hint{font-size:13px;color:#666;margin-top:8px;text-align:center}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- UI skeleton ---------- */
  var root = document.createElement('div');
  root.id = 'ndfb-root';
  root.innerHTML =
    '<button class="ndfb-pill" id="ndfb-toggle" type="button">&#9999;&#65039; Give feedback</button>' +
    '<button class="ndfb-pill" id="ndfb-page" type="button">&#128172; Overall note</button>' +
    '<button class="ndfb-pill" id="ndfb-send" type="button"></button>';
  document.body.appendChild(root);

  var btnToggle = document.getElementById('ndfb-toggle');
  var btnPage = document.getElementById('ndfb-page');
  var btnSend = document.getElementById('ndfb-send');
  var mode = false;

  function toast(msg, ms) {
    var t = document.getElementById('ndfb-toast');
    if (t) t.remove();
    t = document.createElement('div');
    t.id = 'ndfb-toast';
    t.textContent = msg;
    root.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 3800);
  }

  function refreshSend() {
    var n = activeNotes().length;
    btnSend.style.display = n ? 'block' : 'none';
    btnSend.innerHTML = (SHARED ? '&#128172; Comments (' : '&#128232; Send notes (') + n + ')';
  }

  /* ---------- marking ---------- */
  function clearMarks() {
    var m = document.querySelectorAll('.ndfb-marked');
    for (var i = 0; i < m.length; i++) {
      m[i].classList.remove('ndfb-marked', 'ndfb-done');
      m[i].removeAttribute('data-ndfb');
    }
  }
  function markEl(el, done) {
    var c = (parseInt(el.getAttribute('data-ndfb') || '0', 10) || 0) + 1;
    el.classList.add('ndfb-marked');
    if (done && c === 1) el.classList.add('ndfb-done');
    if (!done) el.classList.remove('ndfb-done');
    el.setAttribute('data-ndfb', String(c));
  }
  function applyMarks() {
    clearMarks();
    var here = pagePath();
    var all = activeNotes();
    var blocks = document.querySelectorAll(SEL);
    for (var n = 0; n < all.length; n++) {
      if (all[n].page !== here) continue;
      var sig = all[n].osig;
      if (!sig) continue;
      var done = repliesFor(all[n].id).length > 0;
      for (var i = 0; i < blocks.length; i++) {
        var el = blocks[i];
        if (el.closest(EXCLUDE)) continue;
        if (norm(blockText(el)).slice(0, 80) === sig) { markEl(el, done); break; }
      }
    }
  }

  /* ---------- sheets ---------- */
  var back = null, sheet = null;
  function closeSheet() {
    if (back) back.remove(); back = null;
    if (sheet) sheet.remove(); sheet = null;
  }
  function openBack() {
    back = document.createElement('div');
    back.id = 'ndfb-back';
    back.addEventListener('click', closeSheet);
    root.appendChild(back);
    sheet = document.createElement('div');
    sheet.id = 'ndfb-sheet';
    root.appendChild(sheet);
  }
  function nameFieldHtml() {
    if (!SHARED || getAuthor()) return '';
    return '<input id="ndfb-name" type="text" placeholder="Your name (so we know who wrote this)">';
  }
  function takeName() {
    var inp = document.getElementById('ndfb-name');
    if (!inp) return getAuthor();
    var v = norm(inp.value);
    if (v) setAuthor(v);
    return v || getAuthor();
  }

  function saveNote(note) {
    if (SHARED) {
      note.kind = 'note';
      shared.notes.push(note);
      postEv(note);
    } else {
      notes.push(note);
      lsSet(LS_NOTES, notes);
    }
    refreshSend();
  }

  function openNoteSheet(el) {
    closeSheet();
    openBack();
    var original = blockText(el);
    var isImg = el.tagName === 'IMG';
    var kind = 'comment';
    sheet.innerHTML =
      '<h3>Your note on this part</h3>' +
      '<div class="ndfb-quote">&ldquo;' + esc(snip(original, 160)) + '&rdquo;</div>' +
      '<div class="ndfb-tabs">' +
      '<button type="button" class="ndfb-tab ndfb-sel" id="ndfb-tc">&#128172; Comment</button>' +
      (isImg ? '' : '<button type="button" class="ndfb-tab" id="ndfb-tr">&#9997;&#65039; Rewrite this text</button>') +
      '</div>' +
      nameFieldHtml() +
      '<textarea id="ndfb-text" placeholder="Type what you want changed here&hellip;"></textarea>' +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-cancel">Cancel</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-save">Save note</button>' +
      '</div>';
    var ta = document.getElementById('ndfb-text');
    var tc = document.getElementById('ndfb-tc');
    var tr = document.getElementById('ndfb-tr');
    if (tc) tc.addEventListener('click', function () {
      kind = 'comment';
      tc.classList.add('ndfb-sel'); if (tr) tr.classList.remove('ndfb-sel');
      ta.value = ''; ta.placeholder = 'Type what you want changed here…';
      ta.focus();
    });
    if (tr) tr.addEventListener('click', function () {
      kind = 'rewrite';
      tr.classList.add('ndfb-sel'); tc.classList.remove('ndfb-sel');
      ta.value = original;
      ta.placeholder = 'Edit this text the way you want it to read…';
      ta.focus();
    });
    document.getElementById('ndfb-cancel').addEventListener('click', closeSheet);
    document.getElementById('ndfb-save').addEventListener('click', function () {
      var text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      if (kind === 'rewrite' && norm(text) === norm(original)) { ta.focus(); return; }
      saveNote({
        id: newId(), page: pagePath(), title: pageTitle(),
        anchor: nearestHeading(el),
        osig: norm(original).slice(0, 80),
        original: snip(original, 220),
        type: kind, text: text, author: takeName(), ts: stamp()
      });
      markEl(el, false);
      closeSheet();
      toast('Saved ✓ — it’s marked in pink. Keep going, send all notes when done.');
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  function openOverallSheet() {
    closeSheet();
    openBack();
    var scope = 'page';
    sheet.innerHTML =
      '<h3>Overall note</h3>' +
      '<div class="ndfb-tabs">' +
      '<button type="button" class="ndfb-tab ndfb-sel" id="ndfb-sp">This page</button>' +
      '<button type="button" class="ndfb-tab" id="ndfb-ss">Whole website</button>' +
      '</div>' +
      nameFieldHtml() +
      '<textarea id="ndfb-text" placeholder="Layout, colours, look and feel, anything about this page as a whole&hellip;"></textarea>' +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-cancel">Cancel</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-save">Save note</button>' +
      '</div>';
    var ta = document.getElementById('ndfb-text');
    var sp = document.getElementById('ndfb-sp');
    var ss = document.getElementById('ndfb-ss');
    sp.addEventListener('click', function () {
      scope = 'page';
      sp.classList.add('ndfb-sel'); ss.classList.remove('ndfb-sel');
      ta.placeholder = 'Layout, colours, look and feel, anything about this page as a whole…';
      ta.focus();
    });
    ss.addEventListener('click', function () {
      scope = 'site';
      ss.classList.add('ndfb-sel'); sp.classList.remove('ndfb-sel');
      ta.placeholder = 'About the whole website: theme, colours, fonts, feel, anything…';
      ta.focus();
    });
    document.getElementById('ndfb-cancel').addEventListener('click', closeSheet);
    document.getElementById('ndfb-save').addEventListener('click', function () {
      var text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      saveNote({
        id: newId(),
        page: scope === 'site' ? '__site__' : pagePath(),
        title: scope === 'site' ? 'Whole website' : pageTitle(),
        anchor: '', osig: '', original: '',
        type: scope === 'site' ? 'site' : 'page',
        text: text, author: takeName(), ts: stamp()
      });
      closeSheet();
      toast('Saved ✓ — added as an overall note.');
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  /* ---------- review & send sheet ---------- */
  function typeLabel(t) {
    return t === 'rewrite' ? 'Rewrite' : t === 'page' ? 'Page overall' :
      t === 'site' ? 'Whole website' : 'Comment';
  }
  function groupNotes(list) {
    var byPage = {}, order = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i].page;
      if (!byPage[p]) { byPage[p] = []; order.push(p); }
      byPage[p].push(list[i]);
    }
    order = order.filter(function (p) { return p !== '__site__'; });
    if (byPage['__site__']) order.unshift('__site__');
    return { byPage: byPage, order: order };
  }
  function composeMessage() {
    var mine = activeNotes();
    if (SHARED && getAuthor()) {
      var me = getAuthor();
      mine = mine.filter(function (n) { return !n.author || n.author === me; });
    }
    var lines = ['Nestling website feedback — ' +
      new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })];
    var g = groupNotes(mine);
    for (var o = 0; o < g.order.length; o++) {
      var pg = g.order[o];
      lines.push('');
      lines.push('—— ' + g.byPage[pg][0].title);
      var k = 0;
      for (var j = 0; j < g.byPage[pg].length; j++) {
        var n = g.byPage[pg][j]; k++;
        var at = n.anchor ? ' (under “' + n.anchor + '”)' : '';
        if (n.type === 'rewrite') {
          lines.push(k + ') REWRITE' + at);
          lines.push('   from: “' + snip(n.original, 120) + '”');
          lines.push('   to: ' + n.text);
        } else if (n.type === 'page' || n.type === 'site') {
          lines.push(k + ') OVERALL');
          lines.push('   note: ' + n.text);
        } else {
          lines.push(k + ') COMMENT' + at);
          lines.push('   on: “' + snip(n.original, 100) + '”');
          lines.push('   note: ' + n.text);
        }
      }
    }
    return lines.join('\n');
  }

  function copyText(txt, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, function () { legacyCopy(txt, done); });
    } else legacyCopy(txt, done);
  }
  function legacyCopy(txt, done) {
    var ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
    done();
  }

  function openReviewSheet() {
    closeSheet();
    openBack();
    var all = activeNotes();
    var html = '<h3>' + (SHARED ? 'Comments' : 'Your notes') + ' (' + all.length + ')</h3>';
    var g = groupNotes(all);
    for (var o = 0; o < g.order.length; o++) {
      var pg = g.order[o];
      html += '<div class="ndfb-pg">' + esc(g.byPage[pg][0].title) + '</div>';
      for (var j = 0; j < g.byPage[pg].length; j++) {
        var n = g.byPage[pg][j];
        var reps = repliesFor(n.id);
        html += '<div class="ndfb-item" data-note="' + n.id + '">' +
          (!SHARED ? '<button type="button" class="ndfb-del" data-id="' + n.id + '">&#10005;</button>' : '') +
          '<b>' + typeLabel(n.type) + '</b>' +
          (SHARED && n.author ? ' &middot; ' + esc(n.author) : '') +
          (n.anchor ? ' &middot; under &ldquo;' + esc(n.anchor) + '&rdquo;' : '') +
          '<br>' + esc(n.text).replace(/\n/g, '<br>');
        for (var r = 0; r < reps.length; r++) {
          html += '<div class="ndfb-reply"><b>' + esc(reps[r].author || 'Reply') +
            ':</b> ' + esc(reps[r].text).replace(/\n/g, '<br>') + '</div>';
        }
        if (SHARED) {
          html += '<button type="button" class="ndfb-rbtn" data-reply="' + n.id + '">Reply</button>' +
            '<div class="ndfb-rbox" id="ndfb-rbox-' + n.id + '" hidden>' +
            '<textarea placeholder="Write a reply&hellip;"></textarea>' +
            '<div class="ndfb-row"><button type="button" class="ndfb-btn ndfb-btn-p" ' +
            'data-rsend="' + n.id + '">Send reply</button></div></div>';
        }
        html += '</div>';
      }
    }
    html += '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-copy">Copy all</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-wa">Send on WhatsApp</button>' +
      '</div>';
    if (!SHARED) {
      html += '<div class="ndfb-row">' +
        '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-clear">Clear all notes</button>' +
        '</div>';
    }
    html += '<div class="ndfb-hint">' +
      (SHARED ? 'Comments are saved with the preview; everyone with the link sees them. ' +
        'WhatsApp is just to tell Mehul a batch is ready.' :
        'WhatsApp opens with everything typed out &mdash; just pick the chat and press send.') +
      '</div>';
    sheet.innerHTML = html;

    var dels = sheet.querySelectorAll('.ndfb-del');
    for (var d = 0; d < dels.length; d++) {
      dels[d].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-id');
        notes = notes.filter(function (x) { return x.id !== id; });
        lsSet(LS_NOTES, notes);
        refreshSend(); applyMarks();
        if (notes.length) openReviewSheet(); else closeSheet();
      });
    }
    var rbtns = sheet.querySelectorAll('.ndfb-rbtn');
    for (var b = 0; b < rbtns.length; b++) {
      rbtns[b].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-reply');
        var box = document.getElementById('ndfb-rbox-' + id);
        if (box) { box.hidden = !box.hidden; if (!box.hidden) box.querySelector('textarea').focus(); }
      });
    }
    var rsends = sheet.querySelectorAll('[data-rsend]');
    for (var s = 0; s < rsends.length; s++) {
      rsends[s].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-rsend');
        var box = document.getElementById('ndfb-rbox-' + id);
        var text = box ? norm(box.querySelector('textarea').value) : '';
        if (!text) return;
        var author = getAuthor();
        var rep = { kind: 'reply', id: newId(), noteId: id, author: author || 'Reply', text: text, ts: stamp() };
        (shared.replies[id] = shared.replies[id] || []).push(rep);
        postEv(rep);
        applyMarks();
        openReviewSheet();
      });
    }
    document.getElementById('ndfb-wa').addEventListener('click', function () {
      var msg = composeMessage();
      var url = 'https://wa.me/?text=' + encodeURIComponent(msg);
      if (url.length > 7500) {
        toast('That’s a lot of notes for one WhatsApp message — use “Copy all” and paste it instead.', 6000);
        return;
      }
      window.open(url, '_blank');
    });
    document.getElementById('ndfb-copy').addEventListener('click', function () {
      copyText(composeMessage(), function () {
        toast('Copied ✓ — paste it in WhatsApp or anywhere.');
      });
    });
    var clearBtn = document.getElementById('ndfb-clear');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      if (!sheet.getAttribute('data-confirm')) {
        sheet.setAttribute('data-confirm', '1');
        clearBtn.textContent = 'Tap again to clear everything';
        return;
      }
      notes = []; lsSet(LS_NOTES, notes);
      refreshSend(); applyMarks(); closeSheet();
    });
  }

  /* ---------- mode + events ---------- */
  btnToggle.addEventListener('click', function () {
    mode = !mode;
    document.body.classList.toggle('ndfb-mode', mode);
    btnToggle.classList.toggle('ndfb-on', mode);
    btnToggle.innerHTML = mode ? '&#10003; Done' : '&#9999;&#65039; Give feedback';
    btnPage.style.display = mode ? 'block' : 'none';
    if (mode) toast('Tap any paragraph, heading or photo — or use “Overall note” for the whole page or website.');
    else closeSheet();
  });

  btnPage.addEventListener('click', openOverallSheet);
  btnSend.addEventListener('click', openReviewSheet);

  document.addEventListener('click', function (e) {
    if (!mode) return;
    if (e.target.closest('#ndfb-root')) return;
    var el = e.target.closest(SEL);
    if (!el || el.closest(EXCLUDE)) return;
    if (el.tagName !== 'IMG' && !norm(el.textContent)) return;
    e.preventDefault();
    e.stopPropagation();
    openNoteSheet(el);
  }, true);

  /* ---------- init ---------- */
  function init() {
    fetchShared(function () {
      applyMarks();
      refreshSend();
      flushOutbox();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
