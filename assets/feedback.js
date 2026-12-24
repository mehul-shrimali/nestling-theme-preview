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

  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbyQWADkhqwSaANwbhWuuMK_5za9LKRjvSJqzxvBWYDzsfJP2jxlsPeLVf6KaOh6eEhf/exec';
  var SHARED = !!ENDPOINT;

  var LS_NOTES = 'nestling_feedback_v1';
  var LS_PENDING = 'nestling_feedback_pending';
  var LS_AUTHOR = 'nestling_feedback_author';
  var SEL = 'p, h1, h2, h3, h4, h5, li, blockquote, td, img';
  var EXCLUDE = '.site-nav, .footer, nav, #ndfb-root';
  var PINK = '#f0629e', INDIGO = '#4a5092', TEAL = '#33bfc9', GREEN = '#3a9d6e', AMBER = '#e8920c';

  /* ---------- storage ---------- */
  function lsGet(k) {
    try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  var notes = lsGet(LS_NOTES);      /* device-mode notes */
  var pending = lsGet(LS_PENDING);  /* events posted but not yet seen in the server feed */
  var shared = { notes: [], replies: {}, statuses: {}, files: {} }; /* fetched shared state */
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
    return SHARED ? shared.notes : notes;
  }
  function repliesFor(id) { return shared.replies[id] || []; }
  function statusFor(id) {
    var s = shared.statuses[id] || 'open';
    if (s === 'done') return 'closed';   /* legacy values */
    if (s === 'working') return 'open';
    return s;
  }

  /* ---------- networking (shared mode) ----------
     Writes are at-least-once: every event (except raw file payloads) is kept in
     a persistent pending list and re-sent until its id shows up in the server
     feed. The feed merge below unions pending events in, so an optimistic
     comment can never vanish because a refresh beat the server write. */
  function sendRaw(ev) {
    try {
      return fetch(ENDPOINT, {
        method: 'POST', mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(ev)
      }).catch(function () {});
    } catch (e) { return null; }
  }
  function postEv(ev) {
    if (!SHARED) return;
    if (ev.kind !== 'file') {
      pending.push(ev);
      if (pending.length > 200) pending = pending.slice(-200);
      lsSet(LS_PENDING, pending);
    }
    sendRaw(ev);
  }
  function repostPending() {
    for (var i = 0; i < pending.length; i++) sendRaw(pending[i]);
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
        shared.notes = []; shared.replies = {}; shared.statuses = {}; shared.files = {};
        var ids = {};
        for (var i = 0; i < evs.length; i++) {
          var ev = evs[i];
          if (!ev || typeof ev !== 'object') continue;
          if (ev.kind === 'file') continue; /* raw upload rows are server-side only */
          if (ev.kind !== 'status' && ev.id) {
            if (ids[ev.id]) continue; /* duplicate row (retried post) */
            ids[ev.id] = 1;
          } else if (ev.id) ids[ev.id] = 1;
          if (ev.kind === 'note') shared.notes.push(ev);
          else if (ev.kind === 'reply' && ev.noteId) {
            (shared.replies[ev.noteId] = shared.replies[ev.noteId] || []).push(ev);
          } else if (ev.kind === 'status' && ev.noteId) {
            shared.statuses[ev.noteId] = ev.status || 'open';
          } else if (ev.kind === 'fileref' && ev.id) {
            shared.files[ev.id] = ev;
          }
        }
        /* prune confirmed events, merge the rest back in, and retry them */
        pending = pending.filter(function (p) { return p.id && !ids[p.id]; });
        lsSet(LS_PENDING, pending);
        for (var pi = 0; pi < pending.length; pi++) {
          var p = pending[pi];
          if (p.kind === 'note') shared.notes.push(p);
          else if (p.kind === 'reply' && p.noteId) {
            (shared.replies[p.noteId] = shared.replies[p.noteId] || []).push(p);
          } else if (p.kind === 'status' && p.noteId) {
            shared.statuses[p.noteId] = p.status || 'open';
          }
        }
        repostPending();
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
    '#ndfb-area{right:max(16px,env(safe-area-inset-right,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)) + 116px);background:' + INDIGO + ';display:none}' +
    '.ndfb-ovl{position:absolute;top:0;left:0;width:100%;z-index:99989;cursor:crosshair;' +
    'touch-action:none;background:rgba(240,98,158,.05)}' +
    '.ndfb-dragrect{position:absolute;border:2px dashed ' + PINK + ';' +
    'background:rgba(240,98,158,.12);z-index:99990;pointer-events:none}' +
    '.ndfb-areamark{position:absolute;border:2px dashed ' + PINK + ';border-radius:6px;' +
    'z-index:4;cursor:pointer}' +
    '.ndfb-areamark.ndfb-work{border-color:' + AMBER + '}' +
    '.ndfb-areamark.ndfb-done{border-color:' + GREEN + '}' +
    '#ndfb-send{left:max(16px,env(safe-area-inset-left,0px));' +
    'bottom:calc(max(16px,env(safe-area-inset-bottom,0px)));background:' + INDIGO + ';display:none}' +
    '.ndfb-marked{outline:2px dashed ' + PINK + ' !important;outline-offset:3px}' +
    '.ndfb-badge{position:absolute;transform:translate(-40%,-55%);background:' + PINK + ';' +
    'color:#fff;border:none;border-radius:999px;font-size:13px;font-weight:700;line-height:1;' +
    'padding:6px 10px;z-index:9998;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3)}' +
    '.ndfb-badge:hover{transform:translate(-40%,-55%) scale(1.15)}' +
    '@keyframes ndfbflash{0%,100%{background:transparent}30%{background:#fdeef5}}' +
    '.ndfb-flash{animation:ndfbflash 1.7s ease 2;outline:3px solid ' + PINK + ' !important;outline-offset:3px}' +
    '.ndfb-chips{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}' +
    '.ndfb-chip{border:1.5px solid #c9cce4;background:#fff;color:#555;border-radius:999px;' +
    'padding:6px 12px;font-size:13px;font-weight:600;cursor:pointer}' +
    '.ndfb-chip.ndfb-sel{background:' + INDIGO + ';color:#fff;border-color:' + INDIGO + '}' +
    '.ndfb-st{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;' +
    'font-weight:700;color:#fff;vertical-align:1px;margin-left:6px}' +
    '.ndfb-st-open{background:' + PINK + '}' +
    '.ndfb-st-closed{background:#8a8fa3}' +
    '.ndfb-acts{display:flex;gap:14px;margin-top:8px;flex-wrap:wrap}' +
    '.ndfb-act{border:none;background:none;color:' + INDIGO + ';font-weight:600;' +
    'font-size:13px;cursor:pointer;padding:2px 0;text-decoration:underline}' +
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
    '.ndfb-hint{font-size:13px;color:#666;margin-top:8px;text-align:center}' +
    '.ndfb-attrow{display:flex;gap:8px;margin-top:10px}' +
    '.ndfb-attbtn{border:1.5px solid #c9cce4;background:#fff;color:' + INDIGO + ';' +
    'border-radius:8px;padding:8px 10px;font-size:13px;font-weight:600;cursor:pointer}' +
    '.ndfb-linkrow{display:flex;gap:8px;margin-top:8px}' +
    '.ndfb-linkrow[hidden]{display:none}' +
    '.ndfb-linkin{flex:1;min-width:0;border:1.5px solid #c9cce4;border-radius:8px;' +
    'padding:8px;font:inherit;font-size:14px}' +
    '.ndfb-attlist{margin-top:2px}' +
    '.ndfb-attchip{display:inline-flex;align-items:center;gap:6px;background:#eceef7;' +
    'border-radius:999px;padding:5px 10px;font-size:12px;margin:6px 6px 0 0}' +
    '.ndfb-attchip button{border:none;background:none;color:#b55;cursor:pointer;font-size:13px;padding:0}' +
    '.ndfb-attview{margin-top:8px;font-size:13px}' +
    '.ndfb-attview a{color:' + INDIGO + ';font-weight:600}' +
    '.ndfb-attview img{max-width:100%;max-height:220px;border-radius:8px;border:1px solid #e3e5f0;display:block}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- UI skeleton ---------- */
  var root = document.createElement('div');
  root.id = 'ndfb-root';
  root.innerHTML =
    '<button class="ndfb-pill" id="ndfb-toggle" type="button">&#9999;&#65039; Give feedback</button>' +
    '<button class="ndfb-pill" id="ndfb-page" type="button">&#128172; Overall note</button>' +
    '<button class="ndfb-pill" id="ndfb-area" type="button">&#9634; Select area</button>' +
    '<button class="ndfb-pill" id="ndfb-send" type="button"></button>';
  document.body.appendChild(root);

  var btnToggle = document.getElementById('ndfb-toggle');
  var btnPage = document.getElementById('ndfb-page');
  var btnArea = document.getElementById('ndfb-area');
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
    var all = activeNotes();
    var here = pagePath();
    var pc = 0;
    for (var i = 0; i < all.length; i++) if (all[i].page === here) pc++;
    btnSend.style.display = all.length ? 'block' : 'none';
    if (!SHARED) {
      btnSend.innerHTML = '&#128232; Send notes (' + all.length + ')';
      return;
    }
    btnSend.innerHTML = '&#128172; ' + (pc
      ? pc + ' on this page &middot; ' + all.length + ' all'
      : 'Comments (' + all.length + ')');
  }

  /* ---------- marking ---------- */
  function clearMarks() {
    var m = document.querySelectorAll('.ndfb-marked');
    for (var i = 0; i < m.length; i++) {
      m[i].classList.remove('ndfb-marked', 'ndfb-done', 'ndfb-work');
      m[i].removeAttribute('data-ndfb');
    }
    var bs = document.querySelectorAll('.ndfb-badge');
    for (var j = 0; j < bs.length; j++) bs[j].parentNode.removeChild(bs[j]);
  }
  function addBadge(target, count, areaNote) {
    var r = target.getBoundingClientRect();
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ndfb-badge';
    btn.innerHTML = '&#128172; ' + count;
    btn.title = 'Open the comments here';
    btn.style.top = (r.top + window.pageYOffset) + 'px';
    btn.style.left = (r.right + window.pageXOffset - 4) + 'px';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (areaNote) openThreadSheet([areaNote], null);
      else openThreadSheet(notesForBlock(target), target);
    });
    document.body.appendChild(btn);
  }
  function findBlock(sig) {
    var blocks = document.querySelectorAll(SEL);
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].closest(EXCLUDE)) continue;
      if (norm(blockText(blocks[i])).slice(0, 80) === sig) return blocks[i];
    }
    return null;
  }
  function applyMarks() {
    clearMarks();
    var here = pagePath();
    var all = activeNotes();
    var blocks = document.querySelectorAll(SEL);
    var seen = {};
    for (var n = 0; n < all.length; n++) {
      if (all[n].page !== here) continue;
      var sig = all[n].osig;
      if (!sig) continue;
      if (statusFor(all[n].id) === 'closed') continue;
      for (var i = 0; i < blocks.length; i++) {
        var el = blocks[i];
        if (el.closest(EXCLUDE)) continue;
        if (norm(blockText(el)).slice(0, 80) === sig) {
          seen[i] = (seen[i] || 0) + 1;
          break;
        }
      }
    }
    for (var k in seen) {
      blocks[k].classList.add('ndfb-marked');
      blocks[k].setAttribute('data-ndfb', String(seen[k]));
      addBadge(blocks[k], seen[k], null);
    }
    renderAreaMarks();
  }
  function clearAreaMarks() {
    var m = document.querySelectorAll('.ndfb-areamark');
    for (var i = 0; i < m.length; i++) m[i].parentNode.removeChild(m[i]);
  }
  function renderAreaMarks() {
    clearAreaMarks();
    var here = pagePath();
    var all = activeNotes();
    var docW = document.documentElement.clientWidth;
    for (var n = 0; n < all.length; n++) {
      var note = all[n];
      if (note.page !== here || note.type !== 'area' || !note.area) continue;
      if (statusFor(note.id) === 'closed') continue;
      var a = note.area, top = null;
      if (note.asig) {
        var el = findBlock(note.asig);
        if (el) top = el.getBoundingClientRect().top + window.pageYOffset + a.dy;
      }
      if (top === null) top = a.y || 0;
      var d = document.createElement('div');
      d.className = 'ndfb-areamark';
      d.style.top = top + 'px';
      d.style.left = (a.xr * docW) + 'px';
      d.style.width = (a.wr * docW) + 'px';
      d.style.height = a.h + 'px';
      d.setAttribute('data-note', note.id);
      (function (nn) {
        d.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          openThreadSheet([nn], null);
        });
        document.body.appendChild(d);
        addBadge(d, 1, nn);
      })(note);
    }
  }
  function flashEl(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ndfb-flash');
    setTimeout(function () { el.classList.remove('ndfb-flash'); }, 3600);
  }
  function jumpTo(n) {
    if (n.type === 'site') { closeSheet(); toast('This note is about the whole website, not one spot.'); return; }
    if (n.page === pagePath()) {
      closeSheet();
      if (n.type === 'area') {
        var am = document.querySelector('.ndfb-areamark[data-note="' + n.id + '"]');
        if (!am && n.asig) am = findBlock(n.asig);
        if (am) flashEl(am);
        else toast('Could not find that area; the page may have changed since.');
        return;
      }
      if (!n.osig) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast('This is an overall note about this page.');
        return;
      }
      var el = findBlock(n.osig);
      if (el) flashEl(el);
      else toast('Could not find that exact spot; the text may have changed since.');
    } else {
      location.href = n.page + '#ndfb=' + n.id;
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

  /* ---------- attachments (links + photo/PDF uploads) ---------- */
  function attachmentsHtml(sfx) {
    return '<div class="ndfb-attrow">' +
      '<button type="button" class="ndfb-attbtn" id="ndfb-addlink-' + sfx + '">&#128279; Add link</button>' +
      '<button type="button" class="ndfb-attbtn" id="ndfb-addfile-' + sfx + '">&#128247; Photo / PDF</button>' +
      '<input type="file" id="ndfb-file-' + sfx + '" accept="image/*,application/pdf" hidden>' +
      '</div>' +
      '<div class="ndfb-linkrow" id="ndfb-linkrow-' + sfx + '" hidden>' +
      '<input type="url" class="ndfb-linkin" id="ndfb-linkin-' + sfx + '" placeholder="Paste the link (https://&hellip;)">' +
      '<button type="button" class="ndfb-attbtn" id="ndfb-linkok-' + sfx + '">Add</button></div>' +
      '<div class="ndfb-attlist" id="ndfb-attlist-' + sfx + '"></div>';
  }
  function wireAttachments(sfx) {
    var atts = [];
    var list = document.getElementById('ndfb-attlist-' + sfx);
    function renderList() {
      var h = '';
      for (var i = 0; i < atts.length; i++) {
        var a = atts[i];
        h += '<span class="ndfb-attchip">' +
          (a.t === 'link' ? '&#128279; ' + esc(snip(a.url, 36)) :
            '&#128206; ' + esc(snip(a.name, 28)) + (a.state === 'up' ? ' (uploading&hellip;)' : ' ✓')) +
          ' <button type="button" data-ai="' + i + '">&#10005;</button></span>';
      }
      list.innerHTML = h;
      var xs = list.querySelectorAll('[data-ai]');
      for (var x = 0; x < xs.length; x++) {
        xs[x].addEventListener('click', function (ev) {
          atts.splice(parseInt(ev.currentTarget.getAttribute('data-ai'), 10), 1);
          renderList();
        });
      }
    }
    document.getElementById('ndfb-addlink-' + sfx).addEventListener('click', function () {
      var row = document.getElementById('ndfb-linkrow-' + sfx);
      row.hidden = !row.hidden;
      if (!row.hidden) document.getElementById('ndfb-linkin-' + sfx).focus();
    });
    document.getElementById('ndfb-linkok-' + sfx).addEventListener('click', function () {
      var v = norm(document.getElementById('ndfb-linkin-' + sfx).value);
      if (!v) return;
      if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
      atts.push({ t: 'link', url: v });
      document.getElementById('ndfb-linkin-' + sfx).value = '';
      document.getElementById('ndfb-linkrow-' + sfx).hidden = true;
      renderList();
    });
    document.getElementById('ndfb-addfile-' + sfx).addEventListener('click', function () {
      document.getElementById('ndfb-file-' + sfx).click();
    });
    document.getElementById('ndfb-file-' + sfx).addEventListener('change', function (ev) {
      var f = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      if (!SHARED) { toast('Photo and PDF upload works once shared comments are on; links work now.', 5000); return; }
      if (f.size > 8 * 1024 * 1024) { toast('That file is too big — please keep it under 8 MB.', 5000); return; }
      var entry = { t: 'file', id: newId(), name: f.name, mime: f.type || 'application/octet-stream', state: 'up' };
      atts.push(entry);
      renderList();
      var rd = new FileReader();
      rd.onload = function () {
        var b64 = String(rd.result).split(',')[1] || '';
        try {
          fetch(ENDPOINT, {
            method: 'POST', mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ kind: 'file', id: entry.id, name: entry.name, mime: entry.mime, data: b64 })
          }).then(function () {
            entry.state = 'ok';
            renderList();
            setTimeout(function () {
              fetchShared(function () { applyMarks(); refreshSend(); });
            }, 3000);
          }, function () { entry.state = 'ok'; renderList(); });
        } catch (e2) {}
      };
      rd.readAsDataURL(f);
    });
    return function () {
      var links = [], files = [];
      for (var i = 0; i < atts.length; i++) {
        if (atts[i].t === 'link') links.push(atts[i].url);
        else files.push({ id: atts[i].id, name: atts[i].name, mime: atts[i].mime });
      }
      return { links: links, files: files };
    };
  }
  function withAttachments(note, getAtts) {
    var ax = getAtts();
    if (ax.links.length) note.links = ax.links;
    if (ax.files.length) note.files = ax.files;
    return note;
  }
  function attachmentsViewHtml(n) {
    var html = '';
    if (n.links && n.links.length) {
      for (var li = 0; li < n.links.length; li++) {
        var u = String(n.links[li]).replace(/"/g, '%22');
        html += '<div class="ndfb-attview"><a href="' + u + '" target="_blank" rel="noopener">&#128279; ' +
          esc(snip(n.links[li], 48)) + '</a></div>';
      }
    }
    if (n.files && n.files.length) {
      for (var fi = 0; fi < n.files.length; fi++) {
        var fmeta = n.files[fi];
        var fr = shared.files[fmeta.id];
        if (fr && fr.gid && /^image\//.test(fr.mime || '')) {
          var vu = String(fr.view || fr.url || '#').replace(/"/g, '%22');
          html += '<div class="ndfb-attview"><a href="' + vu + '" target="_blank" rel="noopener">' +
            '<img src="https://drive.google.com/thumbnail?id=' + fr.gid + '&amp;sz=w800" alt="' +
            esc(fmeta.name) + '"></a></div>';
        } else if (fr) {
          var vu2 = String(fr.view || fr.url || '#').replace(/"/g, '%22');
          html += '<div class="ndfb-attview"><a href="' + vu2 + '" target="_blank" rel="noopener">&#128206; ' +
            esc(fmeta.name) + '</a></div>';
        } else {
          html += '<div class="ndfb-attview">&#128206; ' + esc(fmeta.name) + ' <i>(processing&hellip;)</i></div>';
        }
      }
    }
    return html;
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
      attachmentsHtml('n') +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-cancel">Cancel</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-save">Save note</button>' +
      '</div>';
    var getAtts = wireAttachments('n');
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
      saveNote(withAttachments({
        id: newId(), page: pagePath(), title: pageTitle(),
        anchor: nearestHeading(el),
        osig: norm(original).slice(0, 80),
        original: snip(original, 220),
        type: kind, text: text, author: takeName(), ts: stamp()
      }, getAtts));
      applyMarks();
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
      attachmentsHtml('n') +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-cancel">Cancel</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-save">Save note</button>' +
      '</div>';
    var getAtts = wireAttachments('n');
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
      saveNote(withAttachments({
        id: newId(),
        page: scope === 'site' ? '__site__' : pagePath(),
        title: scope === 'site' ? 'Whole website' : pageTitle(),
        anchor: '', osig: '', original: '',
        type: scope === 'site' ? 'site' : 'page',
        text: text, author: takeName(), ts: stamp()
      }, getAtts));
      closeSheet();
      toast('Saved ✓ — added as an overall note.');
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  /* ---------- area selection ---------- */
  var ovl = null, dragRect = null, dragStart = null, suppressClick = false;
  function endAreaSelect() {
    if (ovl && ovl.parentNode) ovl.parentNode.removeChild(ovl);
    if (dragRect && dragRect.parentNode) dragRect.parentNode.removeChild(dragRect);
    ovl = null; dragRect = null; dragStart = null;
  }
  function areaAnchor(rect) {
    var blocks = document.querySelectorAll(SEL);
    var best = null, bestTop = -1;
    for (var i = 0; i < blocks.length; i++) {
      var el = blocks[i];
      if (el.closest(EXCLUDE)) continue;
      if (!norm(blockText(el))) continue;
      var t = el.getBoundingClientRect().top + window.pageYOffset;
      if (t <= rect.y + 8 && t > bestTop) { bestTop = t; best = el; }
    }
    return best ? {
      sig: norm(blockText(best)).slice(0, 80),
      top: bestTop,
      label: snip(blockText(best), 60)
    } : null;
  }
  function startAreaSelect() {
    closeSheet();
    endAreaSelect();
    ovl = document.createElement('div');
    ovl.className = 'ndfb-ovl';
    ovl.style.height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) + 'px';
    document.body.appendChild(ovl);
    toast('Drag over the area you want to comment on. A small tap cancels.');
    ovl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      dragStart = { x: e.pageX, y: e.pageY };
      dragRect = document.createElement('div');
      dragRect.className = 'ndfb-dragrect';
      document.body.appendChild(dragRect);
      try { ovl.setPointerCapture(e.pointerId); } catch (err) {}
    });
    ovl.addEventListener('pointermove', function (e) {
      if (!dragStart || !dragRect) return;
      e.preventDefault();
      var x = Math.min(e.pageX, dragStart.x), y = Math.min(e.pageY, dragStart.y);
      var w = Math.abs(e.pageX - dragStart.x), h = Math.abs(e.pageY - dragStart.y);
      dragRect.style.left = x + 'px'; dragRect.style.top = y + 'px';
      dragRect.style.width = w + 'px'; dragRect.style.height = h + 'px';
    });
    ovl.addEventListener('pointerup', function (e) {
      if (!dragStart) { endAreaSelect(); return; }
      var x = Math.min(e.pageX, dragStart.x), y = Math.min(e.pageY, dragStart.y);
      var w = Math.abs(e.pageX - dragStart.x), h = Math.abs(e.pageY - dragStart.y);
      endAreaSelect();
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 400);
      if (w < 14 || h < 14) { toast('Selection cancelled.'); return; }
      openAreaSheet({ x: x, y: y, w: w, h: h });
    });
  }
  function openAreaSheet(rect) {
    openBack();
    var anchor = areaAnchor(rect);
    var docW = document.documentElement.clientWidth;
    sheet.innerHTML =
      '<h3>Your note on this area</h3>' +
      '<div class="ndfb-quote">Selected area' +
      (anchor ? ' near &ldquo;' + esc(anchor.label) + '&rdquo;' : '') + '</div>' +
      nameFieldHtml() +
      '<textarea id="ndfb-text" placeholder="What about this area? Spacing, layout, what should go here&hellip;"></textarea>' +
      attachmentsHtml('n') +
      '<div class="ndfb-row">' +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-cancel">Cancel</button>' +
      '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-save">Save note</button>' +
      '</div>';
    var getAtts = wireAttachments('n');
    var ta = document.getElementById('ndfb-text');
    document.getElementById('ndfb-cancel').addEventListener('click', closeSheet);
    document.getElementById('ndfb-save').addEventListener('click', function () {
      var text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      saveNote(withAttachments({
        id: newId(), page: pagePath(), title: pageTitle(),
        anchor: anchor ? anchor.label : '',
        osig: '', asig: anchor ? anchor.sig : '',
        original: 'Selected area' + (anchor ? ' near "' + anchor.label + '"' : ''),
        area: {
          dy: anchor ? rect.y - anchor.top : 0,
          y: rect.y, xr: rect.x / docW, wr: rect.w / docW, h: rect.h
        },
        type: 'area', text: text, author: takeName(), ts: stamp()
      }, getAtts));
      applyMarks();
      closeSheet();
      toast('Saved ✓ — the area is outlined in pink.');
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  /* ---------- review & send sheet ---------- */
  function typeLabel(t) {
    return t === 'rewrite' ? 'Rewrite' : t === 'page' ? 'Page overall' :
      t === 'site' ? 'Whole website' : t === 'area' ? 'Area' : 'Comment';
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
        } else if (n.type === 'area') {
          lines.push(k + ') AREA' + (n.anchor ? ' (near “' + n.anchor + '”)' : ''));
          lines.push('   note: ' + n.text);
        } else if (n.type === 'page' || n.type === 'site') {
          lines.push(k + ') OVERALL');
          lines.push('   note: ' + n.text);
        } else {
          lines.push(k + ') COMMENT' + at);
          lines.push('   on: “' + snip(n.original, 100) + '”');
          lines.push('   note: ' + n.text);
        }
        if (n.links) {
          for (var l2 = 0; l2 < n.links.length; l2++) lines.push('   link: ' + n.links[l2]);
        }
        if (n.files) {
          for (var f2 = 0; f2 < n.files.length; f2++) {
            var fr2 = shared.files[n.files[f2].id];
            lines.push('   file: ' + n.files[f2].name + (fr2 && fr2.view ? ' — ' + fr2.view : ''));
          }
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

  var reviewFilter = 'all';
  var sheetRefresh = null;
  function setStatus(id, st) {
    shared.statuses[id] = st;
    postEv({ kind: 'status', id: newId(), noteId: id, status: st, author: getAuthor() || '', ts: stamp() });
    applyMarks();
    if (sheetRefresh) sheetRefresh();
  }
  function noteItemHtml(n) {
    var reps = repliesFor(n.id);
    var st = statusFor(n.id);
    var html = '<div class="ndfb-item" data-note="' + n.id + '">' +
      (!SHARED ? '<button type="button" class="ndfb-del" data-id="' + n.id + '">&#10005;</button>' : '') +
      '<b>' + typeLabel(n.type) + '</b>' +
      (SHARED ? '<span class="ndfb-st ndfb-st-' + (st === 'closed' ? 'closed' : 'open') + '">' +
        (st === 'closed' ? 'Closed' : 'Open') + '</span>' : '') +
      (SHARED && n.author ? ' &middot; ' + esc(n.author) : '') +
      (n.anchor ? ' &middot; under &ldquo;' + esc(n.anchor) + '&rdquo;' : '') +
      '<br>' + esc(n.text).replace(/\n/g, '<br>');
    html += attachmentsViewHtml(n);
    for (var r = 0; r < reps.length; r++) {
      html += '<div class="ndfb-reply"><b>' + esc(reps[r].author || 'Reply') +
        ':</b> ' + esc(reps[r].text).replace(/\n/g, '<br>') +
        attachmentsViewHtml(reps[r]) + '</div>';
    }
    html += '<div class="ndfb-acts">';
    if (n.type !== 'site') {
      html += '<button type="button" class="ndfb-act" data-go="' + n.id + '">Go to spot &rarr;</button>';
    }
    if (SHARED) {
      html += '<button type="button" class="ndfb-act" data-reply="' + n.id + '">Reply</button>';
      if (st === 'closed') html += '<button type="button" class="ndfb-act" data-st="open" data-id="' + n.id + '">Reopen</button>';
      else html += '<button type="button" class="ndfb-act" data-st="closed" data-id="' + n.id + '">Close</button>';
    }
    html += '</div>';
    if (SHARED) {
      html += '<div class="ndfb-rbox" id="ndfb-rbox-' + n.id + '" hidden>' +
        '<textarea placeholder="Write a reply&hellip;"></textarea>' +
        attachmentsHtml('r' + n.id) +
        '<div class="ndfb-row"><button type="button" class="ndfb-btn ndfb-btn-p" ' +
        'data-rsend="' + n.id + '">Send reply</button></div></div>';
    }
    html += '</div>';
    return html;
  }
  var replyAtts = {};
  function wireNoteActions() {
    function noteById(id) {
      var allN = activeNotes();
      for (var q = 0; q < allN.length; q++) if (allN[q].id === id) return allN[q];
      return null;
    }
    var dels = sheet.querySelectorAll('.ndfb-del');
    for (var d = 0; d < dels.length; d++) {
      dels[d].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-id');
        notes = notes.filter(function (x) { return x.id !== id; });
        lsSet(LS_NOTES, notes);
        refreshSend(); applyMarks();
        if (activeNotes().length && sheetRefresh) sheetRefresh(); else closeSheet();
      });
    }
    var gos = sheet.querySelectorAll('[data-go]');
    for (var gi = 0; gi < gos.length; gi++) {
      gos[gi].addEventListener('click', function (ev) {
        var n = noteById(ev.currentTarget.getAttribute('data-go'));
        if (n) jumpTo(n);
      });
    }
    var sts = sheet.querySelectorAll('[data-st]');
    for (var si = 0; si < sts.length; si++) {
      sts[si].addEventListener('click', function (ev) {
        setStatus(ev.currentTarget.getAttribute('data-id'),
          ev.currentTarget.getAttribute('data-st'));
      });
    }
    replyAtts = {};
    var rwire = sheet.querySelectorAll('[data-rsend]');
    for (var rw = 0; rw < rwire.length; rw++) {
      var rid = rwire[rw].getAttribute('data-rsend');
      replyAtts[rid] = wireAttachments('r' + rid);
    }
    var rbtns = sheet.querySelectorAll('[data-reply]');
    for (var b = 0; b < rbtns.length; b++) {
      rbtns[b].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-reply');
        var box = document.getElementById('ndfb-rbox-' + id);
        if (box) { box.hidden = !box.hidden; if (!box.hidden) box.querySelector('textarea').focus(); }
      });
    }
    var rsends = sheet.querySelectorAll('[data-rsend]');
    for (var s2 = 0; s2 < rsends.length; s2++) {
      rsends[s2].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-rsend');
        var box = document.getElementById('ndfb-rbox-' + id);
        var text = box ? norm(box.querySelector('textarea').value) : '';
        if (!text) return;
        var author = getAuthor();
        var rep = { kind: 'reply', id: newId(), noteId: id, author: author || 'Reply', text: text, ts: stamp() };
        if (replyAtts[id]) rep = withAttachments(rep, replyAtts[id]);
        (shared.replies[id] = shared.replies[id] || []).push(rep);
        postEv(rep);
        applyMarks();
        if (sheetRefresh) sheetRefresh();
      });
    }
  }
  function notesForBlock(el) {
    var sig = norm(blockText(el)).slice(0, 80);
    var here = pagePath();
    return activeNotes().filter(function (n) { return n.page === here && n.osig === sig; });
  }
  function openThreadSheet(list, blockEl) {
    if (!list.length) return;
    closeSheet();
    openBack();
    sheetRefresh = function () {
      var l2 = blockEl ? notesForBlock(blockEl) : list;
      if (l2.length) openThreadSheet(l2, blockEl); else closeSheet();
    };
    var html = '<h3>Comments here (' + list.length + ')</h3>';
    if (blockEl) {
      html += '<div class="ndfb-quote">&ldquo;' + esc(snip(blockText(blockEl), 140)) + '&rdquo;</div>';
    } else {
      html += '<div class="ndfb-quote">' + esc(list[0].original || 'Selected area') + '</div>';
    }
    for (var i = 0; i < list.length; i++) html += noteItemHtml(list[i]);
    html += '<div class="ndfb-row">' +
      (blockEl ? '<button type="button" class="ndfb-btn ndfb-btn-p" id="ndfb-addmore">Add a note here</button>' : '') +
      '<button type="button" class="ndfb-btn ndfb-btn-s" id="ndfb-closeb">Close</button></div>';
    sheet.innerHTML = html;
    wireNoteActions();
    var am = document.getElementById('ndfb-addmore');
    if (am) am.addEventListener('click', function () { openNoteSheet(blockEl); });
    document.getElementById('ndfb-closeb').addEventListener('click', closeSheet);
  }
  var reviewScope = 'page', scopeChosen = false;
  function openReviewSheet() {
    closeSheet();
    openBack();
    var all = activeNotes();
    var here = pagePath();
    var pageAll = all.filter(function (n) { return n.page === here; });
    if (!scopeChosen) reviewScope = pageAll.length ? 'page' : 'all';
    var base = reviewScope === 'page' ? pageAll : all;
    var counts = { all: base.length, open: 0, closed: 0 };
    for (var c = 0; c < base.length; c++) counts[statusFor(base[c].id)]++;
    var list = SHARED && reviewFilter !== 'all'
      ? base.filter(function (n) { return statusFor(n.id) === reviewFilter; })
      : base;
    var html = '<h3>' + (SHARED ? 'Comments' : 'Your notes') + ' (' + base.length + ')</h3>';
    html += '<div class="ndfb-chips">' +
      '<button type="button" class="ndfb-chip' + (reviewScope === 'page' ? ' ndfb-sel' : '') +
      '" data-scope="page">This page (' + pageAll.length + ')</button>' +
      '<button type="button" class="ndfb-chip' + (reviewScope === 'all' ? ' ndfb-sel' : '') +
      '" data-scope="all">All pages (' + all.length + ')</button>' +
      '</div>';
    if (SHARED) {
      var FILTERS = [['all', 'All'], ['open', 'Open'], ['closed', 'Closed']];
      html += '<div class="ndfb-chips">';
      for (var f = 0; f < FILTERS.length; f++) {
        html += '<button type="button" class="ndfb-chip' +
          (reviewFilter === FILTERS[f][0] ? ' ndfb-sel' : '') +
          '" data-filter="' + FILTERS[f][0] + '">' +
          FILTERS[f][1] + ' (' + counts[FILTERS[f][0]] + ')</button>';
      }
      html += '</div>';
    }
    if (!list.length) html += '<div class="ndfb-hint">Nothing in this list.</div>';
    var g = groupNotes(list);
    for (var o = 0; o < g.order.length; o++) {
      var pg = g.order[o];
      html += '<div class="ndfb-pg">' + esc(g.byPage[pg][0].title) + '</div>';
      for (var j = 0; j < g.byPage[pg].length; j++) {
        html += noteItemHtml(g.byPage[pg][j]);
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

    sheetRefresh = openReviewSheet;
    var chips = sheet.querySelectorAll('[data-filter]');
    for (var ch = 0; ch < chips.length; ch++) {
      chips[ch].addEventListener('click', function (ev) {
        reviewFilter = ev.currentTarget.getAttribute('data-filter');
        openReviewSheet();
      });
    }
    var scps = sheet.querySelectorAll('[data-scope]');
    for (var sc = 0; sc < scps.length; sc++) {
      scps[sc].addEventListener('click', function (ev) {
        reviewScope = ev.currentTarget.getAttribute('data-scope');
        scopeChosen = true;
        openReviewSheet();
      });
    }
    wireNoteActions();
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
    btnArea.style.display = mode ? 'block' : 'none';
    if (mode) toast('Tap any paragraph, heading or photo — or use “Select area” / “Overall note”.');
    else { closeSheet(); endAreaSelect(); }
  });

  btnPage.addEventListener('click', openOverallSheet);
  btnArea.addEventListener('click', startAreaSelect);
  btnSend.addEventListener('click', openReviewSheet);

  var rzT = null;
  window.addEventListener('resize', function () {
    clearTimeout(rzT);
    rzT = setTimeout(applyMarks, 400);
  });
  window.addEventListener('load', function () { applyMarks(); });

  document.addEventListener('click', function (e) {
    if (suppressClick) {
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!mode) return;
    if (ovl) return;
    if (e.target.closest('#ndfb-root')) return;
    var el = e.target.closest(SEL);
    if (!el || el.closest(EXCLUDE)) return;
    if (el.tagName !== 'IMG' && !norm(el.textContent)) return;
    e.preventDefault();
    e.stopPropagation();
    openNoteSheet(el);
  }, true);

  /* ---------- init ---------- */
  function handleHash() {
    var m = (location.hash || '').match(/ndfb=(\w+)/);
    if (!m) return;
    var allN = activeNotes();
    for (var i = 0; i < allN.length; i++) {
      if (allN[i].id === m[1]) {
        var n = allN[i];
        setTimeout(function () { jumpTo(n); }, 600);
        return;
      }
    }
  }
  function init() {
    fetchShared(function () {
      applyMarks();
      refreshSend();
      handleHash();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
