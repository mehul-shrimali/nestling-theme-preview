/* Nestling preview feedback layer — preview-only, no accounts, no servers.
   Notes live in the reviewer's browser (localStorage) and are handed off
   as one consolidated WhatsApp message or copied text. */
(function () {
  'use strict';

  var HOST_OK = /(^|\.)github\.io$/.test(location.hostname) ||
    location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!HOST_OK) return;

  var LS_KEY = 'nestling_feedback_v1';
  var SEL = 'p, h1, h2, h3, h4, h5, li, blockquote, td, img';
  var EXCLUDE = '.site-nav, .footer, nav, #ndfb-root';
  var PINK = '#f0629e', INDIGO = '#4a5092';

  /* ---------- storage ---------- */
  function load() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); }
    catch (e) { return []; }
  }
  function save(notes) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(notes)); } catch (e) {}
  }
  var notes = load();

  /* ---------- helpers ---------- */
  function norm(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function snip(t, n) { t = norm(t); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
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

  /* ---------- styles ---------- */
  var css = '' +
    '#ndfb-root{font-family:inherit;font-size:16px;line-height:1.45}' +
    '.ndfb-pill{position:fixed;z-index:99990;border:none;border-radius:999px;' +
    'padding:12px 18px;font-weight:600;font-size:15px;cursor:pointer;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.22);color:#fff}' +
    '#ndfb-toggle{right:max(16px,env(safe-area-inset-right,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)));background:' + PINK + '}' +
    '#ndfb-toggle.ndfb-on{background:' + INDIGO + '}' +
    '#ndfb-send{left:max(16px,env(safe-area-inset-left,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)));background:' + INDIGO + ';display:none}' +
    '.ndfb-marked{outline:2px dashed ' + PINK + ' !important;outline-offset:3px;position:relative}' +
    '.ndfb-marked::after{content:attr(data-ndfb);position:absolute;top:-11px;right:-8px;' +
    'background:' + PINK + ';color:#fff;font-size:12px;font-weight:700;line-height:1;' +
    'padding:4px 7px;border-radius:999px;z-index:5}' +
    'body.ndfb-mode p:not(.ndfb-x),body.ndfb-mode li:not(.ndfb-x),' +
    'body.ndfb-mode h1,body.ndfb-mode h2,body.ndfb-mode h3,body.ndfb-mode h4,' +
    'body.ndfb-mode img,body.ndfb-mode blockquote{cursor:pointer}' +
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
    '.ndfb-row{display:flex;gap:10px;margin-top:12px}' +
    '.ndfb-btn{flex:1;border:none;border-radius:10px;padding:12px;font-weight:700;' +
    'font-size:15px;cursor:pointer}' +
    '.ndfb-btn-p{background:' + PINK + ';color:#fff}' +
    '.ndfb-btn-s{background:#eceef7;color:' + INDIGO + '}' +
    '.ndfb-item{border:1px solid #e3e5f0;border-radius:10px;padding:10px 12px;margin:8px 0;' +
    'font-size:14px;position:relative}' +
    '.ndfb-item b{color:' + INDIGO + '}' +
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
    '<button class="ndfb-pill" id="ndfb-send" type="button"></button>';
  document.body.appendChild(root);

  var btnToggle = document.getElementById('ndfb-toggle');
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
    btnSend.style.display = notes.length ? 'block' : 'none';
    btnSend.innerHTML = '&#128232; Send notes (' + notes.length + ')';
  }

  /* ---------- marking ---------- */
  function clearMarks() {
    var m = document.querySelectorAll('.ndfb-marked');
    for (var i = 0; i < m.length; i++) {
      m[i].classList.remove('ndfb-marked');
      m[i].removeAttribute('data-ndfb');
    }
  }
  function markEl(el) {
    var c = (parseInt(el.getAttribute('data-ndfb') || '0', 10) || 0) + 1;
    el.classList.add('ndfb-marked');
    el.setAttribute('data-ndfb', String(c));
  }
  function applyMarks() {
    clearMarks();
    var here = pagePath();
    var blocks = document.querySelectorAll(SEL);
    for (var n = 0; n < notes.length; n++) {
      if (notes[n].page !== here) continue;
      var sig = notes[n].osig;
      for (var i = 0; i < blocks.length; i++) {
        var el = blocks[i];
        if (el.closest(EXCLUDE)) continue;
        if (norm(blockText(el)).slice(0, 80) === sig) { markEl(el); break; }
      }
    }
  }

  /* ---------- note sheet ---------- */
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

  function openNoteSheet(el) {
    closeSheet();
    openBack();
    var original = blockText(el);
    var isImg = el.tagName === 'IMG';
    var kind = 'comment';
    sheet.innerHTML =
      '<h3>Your note on this part</h3>' +
      '<div class="ndfb-quote">&ldquo;' + snip(original, 160).replace(/</g, '&lt;') + '&rdquo;</div>' +
      '<div class="ndfb-tabs">' +
      '<button type="button" class="ndfb-tab ndfb-sel" id="ndfb-tc">&#128172; Comment</button>' +
      (isImg ? '' : '<button type="button" class="ndfb-tab" id="ndfb-tr">&#9997;&#65039; Rewrite this text</button>') +
      '</div>' +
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
      notes.push({
        id: Date.now() + '' + Math.floor(Math.random() * 999),
        page: pagePath(),
        title: pageTitle(),
        anchor: nearestHeading(el),
        osig: norm(original).slice(0, 80),
        original: snip(original, 220),
        type: kind,
        text: text,
        ts: new Date().toISOString().slice(0, 16).replace('T', ' ')
      });
      save(notes);
      markEl(el);
      refreshSend();
      closeSheet();
      toast('Saved ✓ — it’s marked in pink. Keep going, send all notes when done.');
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  /* ---------- review & send sheet ---------- */
  function composeMessage() {
    var lines = ['Nestling website feedback — ' +
      new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })];
    var byPage = {};
    for (var i = 0; i < notes.length; i++) {
      (byPage[notes[i].page] = byPage[notes[i].page] || []).push(notes[i]);
    }
    for (var pg in byPage) {
      lines.push('');
      lines.push('—— ' + byPage[pg][0].title);
      var k = 0;
      for (var j = 0; j < byPage[pg].length; j++) {
        var n = byPage[pg][j]; k++;
        var at = n.anchor ? ' (under “' + n.anchor + '”)' : '';
        if (n.type === 'rewrite') {
          lines.push(k + ') REWRITE' + at);
          lines.push('   from: “' + snip(n.original, 120) + '”');
          lines.push('   to: ' + n.text);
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
    var html = '<h3>Your notes (' + notes.length + ')</h3>';
    var byPage = {};
    for (var i = 0; i < notes.length; i++) {
      (byPage[notes[i].page] = byPage[notes[i].page] || []).push(notes[i]);
    }
    for (var pg in byPage) {
      html += '<div class="ndfb-pg">' + byPage[pg][0].title.replace(/</g, '&lt;') + '</div>';
      for (var j = 0; j < byPage[pg].length; j++) {
        var n = byPage[pg][j];
        html += '<div class="ndfb-item">' +
          '<button type="button" class="ndfb-del" data-id="' + n.id + '">&#10005;</button>' +
          '<b>' + (n.type === 'rewrite' ? 'Rewrite' : 'Comment') + '</b>' +
          (n.anchor ? ' &middot; under &ldquo;' + n.anchor.replace(/</g, '&lt;') + '&rdquo;' : '') +
          '<br>' + n.text.replace(/</g, '&lt;').replace(/\n/g, '<br>') + '</div>';
      }
    }
    html += '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-copy">Copy all</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-wa">Send on WhatsApp</button>' +
      '</div>' +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-clear">Clear all notes</button>' +
      '</div>' +
      '<div class="ndfb-hint">WhatsApp opens with everything typed out &mdash; just pick the chat and press send.</div>';
    sheet.innerHTML = html;
    var dels = sheet.querySelectorAll('.ndfb-del');
    for (var d = 0; d < dels.length; d++) {
      dels[d].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-id');
        notes = notes.filter(function (x) { return x.id !== id; });
        save(notes); refreshSend(); applyMarks();
        if (notes.length) openReviewSheet(); else closeSheet();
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
    document.getElementById('ndfb-clear').addEventListener('click', function () {
      if (!sheet.getAttribute('data-confirm')) {
        sheet.setAttribute('data-confirm', '1');
        document.getElementById('ndfb-clear').textContent = 'Tap again to clear everything';
        return;
      }
      notes = []; save(notes); refreshSend(); applyMarks(); closeSheet();
    });
  }

  /* ---------- mode + events ---------- */
  btnToggle.addEventListener('click', function () {
    mode = !mode;
    document.body.classList.toggle('ndfb-mode', mode);
    btnToggle.classList.toggle('ndfb-on', mode);
    btnToggle.innerHTML = mode ? '&#10003; Done' : '&#9999;&#65039; Give feedback';
    if (mode) toast('Tap any paragraph, heading or photo to add your note.');
    else closeSheet();
  });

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
  function init() { applyMarks(); refreshSend(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
