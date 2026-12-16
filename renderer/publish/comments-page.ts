/**
 * What a Publish adds to a Note's page for Comments. The script joins `/site.js` rather than
 * being a file of its own, so a page view spends no extra free request on it, and the page
 * still has one script tag. It writes to the page only with textContent: a Comment is text.
 */

export const COMMENTS_SECTION = `<section id="comments" class="comments" aria-label="Comments"><h2>Comments</h2><noscript><p>Comments need JavaScript to show.</p></noscript></section>`;

/**
 * Finding a quote in the article. It's a string because it runs in the reader's browser,
 * and the tests evaluate this same string. Spaces are ignored, as a selection across two
 * paragraphs and the article's own text put different ones between them.
 */
export const MATCH_QUOTE_JS = String.raw`
function compactText(text) {
  return text.replace(/[\s​⁠﻿‪-‮⁦-⁩]/g, "");
}
function findQuote(text, quote) {
  var parts = quote.split("…").map(compactText).filter(function (part) { return part.length > 0; });
  if (parts.length === 0) return null;
  var MOST_REMOVED = 300;
  for (var first = text.indexOf(parts[0]); first !== -1; first = text.indexOf(parts[0], first + 1)) {
    var at = first + parts[0].length;
    var whole = true;
    for (var i = 1; i < parts.length; i++) {
      var next = text.indexOf(parts[i], at);
      if (next === -1 || next - at > MOST_REMOVED) { whole = false; break; }
      at = next + parts[i].length;
    }
    if (whole) return [first, at];
  }
  return null;
}
`;

export const COMMENTS_JS = String.raw`(function () {
  var API = "/_comments/";
  var DELETE_MS = 15 * 60 * 1000;
  var QUOTE_MAX = 500;
  var SAYS = {
    rate_limited: "You've posted 3 comments in the last hour. Try again later.",
    daily_cap: "Comments are closed for today. Try again tomorrow.",
    daily_limit: "Comments are closed for today. Try again tomorrow.",
    turnstile_failed: "The check didn't pass. Try it again.",
    turnstile_unavailable: "Comments can't be posted just now. Try again soon.",
    comments_closed: "Comments can't be posted just now.",
    comments_off: "Comments are off for this page.",
    no_such_page: "This page has changed. Reload it and try again.",
    parent_closed: "That comment isn't open for replies any more.",
    empty_after_cleaning: "There's nothing left to post: links are removed from comments.",
    invalid_field: "Check your name, email and comment.",
    delete_window_over: "The 15 minutes for deleting have passed.",
    not_allowed: "This browser can't delete that comment."
  };
  MATCH_QUOTE_PLACEHOLDER

  var section, article, list, heading, form, pill;
  var thread = null;
  var loading = null;
  var siteKey = null;
  var marks = {};
  var token = null;
  var widget = null;
  var target = { parent: null, quote: null };
  var fields = {};
  var pendingQuote = null;
  var canQuote = true;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  /** A person's words: their own direction, and room for Nastaliq if it's Urdu. */
  function words(tag, className, text) {
    var node = el(tag, className, text);
    node.dir = "auto";
    var letters = (text.match(/\p{L}/gu) || []).length;
    var urdu = (text.match(/\p{Script=Arabic}/gu) || []).filter(function (c) { return /\p{L}/u.test(c); }).length;
    if (urdu > 0) node.classList.add(urdu * 2 >= letters ? "nastaliq" : "mixed");
    return node;
  }
  function button(className, text, run) {
    var node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", run);
    return node;
  }

  /* The delete tokens of this browser's own Comments, for 15 minutes. */
  function readOwn() {
    try {
      var own = JSON.parse(localStorage.getItem("comments-own") || "{}");
      Object.keys(own).forEach(function (id) { if (Date.now() - own[id].at > DELETE_MS) delete own[id]; });
      return own;
    } catch (e) { return {}; }
  }
  function writeOwn(own) {
    try { localStorage.setItem("comments-own", JSON.stringify(own)); } catch (e) {}
  }
  function savedName() {
    try { return localStorage.getItem("comments-name") || ""; } catch (e) { return ""; }
  }

  /* The quoted passage, marked in the article. */
  function textMap() {
    var walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    var chars = [];
    var places = [];
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      var data = node.data;
      for (var i = 0; i < data.length; i++) {
        if (compactText(data[i]).length > 0) { chars.push(data[i]); places.push([node, i]); }
      }
    }
    return { text: chars.join(""), places: places };
  }
  function markPassage(comment) {
    if (comment.id in marks) return marks[comment.id];
    marks[comment.id] = null;
    if (!article) return null;
    var map = textMap();
    var at = findQuote(map.text, comment.quote);
    if (!at) return null;
    var runs = [];
    for (var i = at[0]; i < at[1]; i++) {
      var place = map.places[i];
      var last = runs[runs.length - 1];
      if (last && last.node === place[0]) last.end = place[1] + 1;
      else runs.push({ node: place[0], start: place[1], end: place[1] + 1 });
    }
    // Backwards, so splitting one text node can't move the next run.
    for (var r = runs.length - 1; r >= 0; r--) {
      var run = runs[r];
      if (run.end < run.node.length) run.node.splitText(run.end);
      var middle = run.start > 0 ? run.node.splitText(run.start) : run.node;
      var mark = el("mark", "comment-mark");
      middle.parentNode.insertBefore(mark, middle);
      mark.appendChild(middle);
      mark.addEventListener("click", goTo.bind(null, "comment-" + comment.id));
      marks[comment.id] = mark;
    }
    return marks[comment.id];
  }
  function goTo(id) {
    var node = document.getElementById(id);
    if (node) node.scrollIntoView({ block: "center" });
  }

  /* Drawing, always from what the server sent. */
  function drawComment(comment, replies) {
    var box = el("div", "comment");
    box.id = "comment-" + comment.id;
    if (comment.gone) {
      box.appendChild(el("p", "comment-gone", "This comment isn't shown."));
    } else {
      var head = el("p", "comment-head");
      head.appendChild(words("span", "comment-name", comment.name));
      if (comment.owner) head.appendChild(el("span", "comment-owner", "Owner"));
      var time = el("time", "", new Date(comment.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
      time.dateTime = new Date(comment.at).toISOString();
      head.appendChild(time);
      box.appendChild(head);
      if (comment.quote) {
        var mark = markPassage(comment);
        var quote = words("blockquote", "comment-quote", comment.quote);
        if (mark) quote.addEventListener("click", function () { mark.scrollIntoView({ block: "center" }); });
        else box.appendChild(el("p", "comment-earlier", "on an earlier version"));
        if (mark) quote.classList.add("comment-found");
        box.appendChild(quote);
      }
      box.appendChild(words("p", "comment-body", comment.body));
      var actions = el("div", "comment-actions");
      if (siteKey) actions.appendChild(button("comment-link", "Reply", openForm.bind(null, { parent: comment.parent || comment.id, quote: null, after: box })));
      var mine = readOwn()[comment.id];
      if (mine) {
        var left = DELETE_MS - (Date.now() - mine.at);
        var remove = button("comment-link", "Delete", deleteComment.bind(null, comment, mine));
        window.setTimeout(function () { remove.remove(); }, left);
        actions.appendChild(remove);
      }
      box.appendChild(actions);
    }
    if (replies.length > 0) {
      var nested = el("div", "comment-replies");
      replies.forEach(function (reply) { nested.appendChild(drawComment(reply, [])); });
      box.appendChild(nested);
    }
    return box;
  }
  function draw() {
    var ids = {};
    thread.forEach(function (c) { ids[c.id] = true; });
    var replies = {};
    var roots = [];
    thread.forEach(function (c) {
      if (c.parent && ids[c.parent]) (replies[c.parent] = replies[c.parent] || []).push(c);
      else roots.push(c);
    });
    var count = thread.filter(function (c) { return !c.gone; }).length;
    heading.textContent = count === 0 ? "Comments" : count === 1 ? "1 comment" : count + " comments";
    // The form may be inside a Comment being redrawn, and moving its widget would lose it.
    if (form && list.contains(form)) section.appendChild(form);
    list.replaceChildren();
    if (count === 0) list.appendChild(el("p", "comments-none", siteKey ? "No comments yet." : "No comments."));
    roots.forEach(function (c) { list.appendChild(drawComment(c, replies[c.id] || [])); });
  }

  /* The form, and Turnstile, only once someone wants to write. */
  function buildForm() {
    form = el("form", "comment-form");
    form.hidden = true;
    form.noValidate = true;
    form.addEventListener("submit", function (event) { event.preventDefault(); send(); });
    fields.quote = el("div", "comment-form-quote");
    fields.quote.hidden = true;
    form.appendChild(fields.quote);
    function field(label, control) {
      var wrap = el("label", "comment-field", label);
      wrap.appendChild(control);
      form.appendChild(wrap);
      return control;
    }
    fields.body = el("textarea");
    fields.body.rows = 4;
    fields.body.maxLength = 2000;
    fields.body.dir = "auto";
    field("Comment. Everything here is public, and links are removed.", fields.body);
    fields.name = el("input");
    fields.name.type = "text";
    fields.name.maxLength = 80;
    fields.name.dir = "auto";
    fields.name.autocomplete = "name";
    fields.name.value = savedName();
    field("Name", fields.name);
    fields.email = el("input");
    fields.email.type = "email";
    fields.email.maxLength = 254;
    fields.email.autocomplete = "email";
    field("Email, if you'd like a reply. Never shown, only the Owner sees it.", fields.email);
    fields.check = el("div", "comment-check");
    form.appendChild(fields.check);
    fields.status = el("p", "comment-status");
    fields.status.setAttribute("role", "status");
    form.appendChild(fields.status);
    var row = el("div", "comment-buttons");
    fields.send = el("button", "comment-send", "Post comment");
    fields.send.type = "submit";
    row.appendChild(fields.send);
    row.appendChild(button("comment-link", "Cancel", closeForm));
    form.appendChild(row);
    section.appendChild(form);
  }
  function loadTurnstile(ready) {
    if (window.turnstile) return ready();
    var script = el("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = ready;
    script.onerror = function () { say("The check couldn't load, so posting isn't possible right now."); };
    document.head.appendChild(script);
  }
  function renderCheck() {
    token = null;
    loadTurnstile(function () {
      if (form.hidden) return;
      if (widget !== null) window.turnstile.remove(widget);
      widget = window.turnstile.render(fields.check, {
        sitekey: siteKey,
        theme: "auto",
        size: "flexible",
        callback: function (value) { token = value; },
        "expired-callback": function () { token = null; },
        "error-callback": function () { token = null; say("The check didn't work. Try it again."); }
      });
    });
  }
  function say(text) {
    fields.status.textContent = text;
  }
  function openForm(where) {
    target = where;
    if (!form) buildForm();
    if (where.after) where.after.appendChild(form);
    else section.appendChild(form);
    form.hidden = false;
    add.hidden = true;
    say("");
    fields.quote.replaceChildren();
    fields.quote.hidden = !where.quote;
    if (where.quote) {
      fields.quote.appendChild(el("span", "comment-on", "On this passage"));
      fields.quote.appendChild(words("blockquote", "comment-quote", where.quote));
    }
    renderCheck();
    fields.body.focus();
  }
  function closeForm() {
    form.hidden = true;
    add.hidden = false;
    target = { parent: null, quote: null };
    say("");
    section.appendChild(form);
    if (widget !== null && window.turnstile) window.turnstile.remove(widget);
    widget = null;
    token = null;
  }
  function refreshCheck() {
    token = null;
    if (widget !== null && window.turnstile) window.turnstile.reset(widget);
  }
  function send() {
    var body = fields.body.value.trim();
    var name = fields.name.value.trim();
    if (!body || !name) return say("A name and a comment, please.");
    if (!token) return say("Finish the check first.");
    fields.send.disabled = true;
    say("Posting…");
    fetch(API + "post", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ page: location.pathname, name: name, email: fields.email.value.trim() || undefined, body: body, quote: target.quote || undefined, parent: target.parent || undefined, turnstile: token })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (answer) {
        if (!res.ok) throw new Error(answer.error || "unknown");
        return answer;
      });
    }).then(function (answer) {
      try { localStorage.setItem("comments-name", name); } catch (e) {}
      var own = readOwn();
      own[answer.comment.id] = { token: answer.deleteToken, at: answer.comment.at };
      writeOwn(own);
      fields.body.value = "";
      closeForm();
      if (answer.held) {
        add.hidden = false;
        status.textContent = "Your comment is waiting for the Owner to read it.";
      } else {
        status.textContent = "";
        thread.push(answer.comment);
        draw();
        goTo("comment-" + answer.comment.id);
      }
    }).catch(function (err) {
      say(SAYS[err.message] || "That didn't reach the server. Your words are still here: try again.");
      refreshCheck();
    }).then(function () {
      fields.send.disabled = false;
    });
  }
  function deleteComment(comment, mine) {
    fetch(API + "delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: comment.id, token: mine.token })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (answer) {
        if (!res.ok) throw new Error(answer.error || "unknown");
      });
    }).then(function () {
      var own = readOwn();
      delete own[comment.id];
      writeOwn(own);
      var hasReplies = thread.some(function (c) { return c.parent === comment.id && !c.gone; });
      if (hasReplies) { comment.gone = true; comment.name = ""; comment.body = ""; comment.quote = null; }
      else thread = thread.filter(function (c) { return c.id !== comment.id; });
      var mark = marks[comment.id];
      if (mark && mark.parentNode) {
        while (mark.firstChild) mark.parentNode.insertBefore(mark.firstChild, mark);
        mark.remove();
      }
      draw();
    }).catch(function (err) {
      status.textContent = SAYS[err.message] || "That didn't reach the server. Try again.";
    });
  }

  /* A passage chosen in the article. */
  function chosenQuote() {
    var chosen = window.getSelection();
    if (!article || !chosen || chosen.isCollapsed || chosen.rangeCount === 0) return null;
    if (!article.contains(chosen.getRangeAt(0).commonAncestorContainer)) return null;
    var text = chosen.toString().replace(/\s+/g, " ").trim();
    return text ? text.slice(0, QUOTE_MAX) : null;
  }

  /* Reading the thread, when the reader nears it. */
  function load() {
    if (loading) return loading;
    loading = fetch(API + "thread?page=" + encodeURIComponent(location.pathname)).then(function (res) {
      if (!res.ok) throw new Error("unavailable");
      return res.json();
    }).then(function (answer) {
      if (!answer.open) {
        section.hidden = true;
        canQuote = false;
        pill.hidden = true;
        pendingQuote = null;
        return false;
      }
      siteKey = answer.siteKey;
      if (!siteKey) { canQuote = false; pill.hidden = true; }
      thread = answer.comments;
      draw();
      add.hidden = !siteKey;
      if (!siteKey) status.textContent = "Commenting is closed for now.";
      return true;
    }).catch(function () {
      loading = null;
      status.textContent = "Comments couldn't be loaded.";
      return false;
    });
    return loading;
  }
  var add, status;
  function start() {
    section = document.getElementById("comments");
    if (!section) return;
    article = document.querySelector("main article");
    heading = section.querySelector("h2");
    list = el("div", "comments-list");
    section.appendChild(list);
    status = el("p", "comment-status");
    status.setAttribute("role", "status");
    section.appendChild(status);
    add = button("comment-add", "Add a comment", function () { openForm({ parent: null, quote: null }); });
    add.hidden = true;
    section.appendChild(add);
    pill = button("comment-pill", "Comment on this passage", function () {
      var quote = pendingQuote;
      pill.hidden = true;
      load().then(function (open) {
        if (!open || !quote || !siteKey) return;
        openForm({ parent: null, quote: quote });
        form.scrollIntoView({ block: "center" });
      });
    });
    pill.hidden = true;
    document.body.appendChild(pill);
    document.addEventListener("selectionchange", function () {
      var quote = chosenQuote();
      if (quote) pendingQuote = quote;
      pill.hidden = !quote || !canQuote;
    });
    if (location.hash.indexOf("#comment-") === 0) {
      load().then(function () { goTo(location.hash.slice(1)); });
    } else if ("IntersectionObserver" in window) {
      var watch = new IntersectionObserver(function (seen) {
        if (!seen.some(function (entry) { return entry.isIntersecting; })) return;
        watch.disconnect();
        load();
      }, { rootMargin: "800px 0px" });
      watch.observe(section);
    } else {
      load();
    }
  }
  document.addEventListener("DOMContentLoaded", start);
})();
`.replace("MATCH_QUOTE_PLACEHOLDER", () => MATCH_QUOTE_JS).replace(/^\s*\n/gm, "");

export const COMMENTS_CSS = `.comments { margin-top: 2rem; padding-top: 0.25rem; border-top: 1px solid var(--rule); }
.comments[hidden], .comment-form[hidden], .comment-add[hidden], .comment-pill[hidden], .comment-form-quote[hidden] { display: none; }
.comments h2 { margin-top: 0.75rem; }
.comment { padding: 0.75rem 0; border-top: 1px solid var(--rule); scroll-margin-top: 1rem; }
.comment:first-child { border-top: 0; padding-top: 0; }
.comment-head { margin: 0 0 0.2rem; }
.comment-name { font-weight: bold; overflow-wrap: anywhere; }
.comment-owner { margin-inline-start: 0.5em; font-style: italic; }
.comment-head time { margin-inline-start: 0.5em; }
.comment-body { margin: 0 0 0.25rem; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.comment-quote { margin-block: 0.25rem 0.5rem; overflow-wrap: anywhere; unicode-bidi: plaintext; color: var(--quiet); }
.comment-found { cursor: pointer; }
.comment-earlier, .comment-on { display: block; margin: 0 0 0.1rem; color: var(--quiet); font-style: italic; }
.comment-gone { margin: 0; color: var(--quiet); font-style: italic; }
.comment-replies { margin-top: 0.75rem; margin-inline-start: 1.5rem; }
.comment-replies .comment:first-child { border-top: 1px solid var(--rule); padding-top: 0.75rem; }
.comment-replies .comment:last-child { padding-bottom: 0; }
.comment-link { font: inherit; color: var(--link); background: none; border: 0; padding: 0.25rem 0; margin-inline-end: 0.75em; cursor: pointer; text-decoration: underline; }
.comment-link:hover { color: var(--ink); }
.comment-add, .comment-send { font: inherit; padding: 0.3rem 0.9rem; color: var(--ink); background: var(--tint); border: 1px solid var(--quiet); cursor: pointer; }
.comment-send { margin-inline-end: 0.75em; }
.comment-send:disabled { color: var(--quiet); cursor: default; }
.comment-form { margin-top: 1rem; }
.comment-field { display: block; margin: 0 0 0.75rem; }
.comment-field input, .comment-field textarea { display: block; width: 100%; box-sizing: border-box; margin-top: 0.2rem; padding: 0.3rem 0.4rem; font: inherit; color: var(--ink); background: var(--paper); border: 1px solid var(--quiet); unicode-bidi: plaintext; }
.comment-field input { max-width: 22rem; }
.comment-check { margin: 0 0 0.75rem; }
.comment-status { margin: 0 0 0.5rem; color: var(--quiet); }
.comment-status:empty { display: none; }
.comment-mark { cursor: pointer; }
.comment-pill { position: fixed; bottom: 1rem; inset-inline-end: 1rem; z-index: 5; padding: 0.4rem 0.8rem; font: inherit; color: var(--ink); background: var(--paper); border: 1px solid var(--ink); cursor: pointer; }
`;
