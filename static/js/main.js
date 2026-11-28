/* SecNotes — client-side niceties (tag filter + small touches) */
(function () {
  "use strict";

  /* keep the footer year fresh */
  var y = document.getElementById("year");
  if (y) y.textContent = new Date().getFullYear();

  /* tag filtering */
  var chips = Array.prototype.slice.call(document.querySelectorAll(".chip"));
  var cards = Array.prototype.slice.call(document.querySelectorAll(".post-card"));

  function apply(tag) {
    var any = false;
    cards.forEach(function (c) {
      var tags = (c.getAttribute("data-tags") || "").split(" ");
      var show = tag === "*" || tags.indexOf(tag) !== -1;
      c.classList.toggle("hidden", !show);
      if (show) any = true;
    });
    chips.forEach(function (ch) {
      ch.classList.toggle("active", ch.getAttribute("data-tag") === tag);
    });
    var empty = document.getElementById("empty");
    if (empty) empty.hidden = any;
  }

  chips.forEach(function (ch) {
    ch.addEventListener("click", function () {
      var tag = ch.getAttribute("data-tag");
      apply(tag);
      if (tag === "*") {
        history.replaceState(null, "", location.pathname + location.search);
      } else {
        history.replaceState(null, "", "#tag=" + encodeURIComponent(tag));
      }
    });
  });

  /* restore filter from a shared #tag=... link */
  var m = location.hash.match(/^#tag=(.+)$/);
  if (m) {
    var t = decodeURIComponent(m[1]);
    if (chips.some(function (c) { return c.getAttribute("data-tag") === t; })) apply(t);
  }

  /* console easter egg */
  console.log(
    "%c> secnotes %c— stay sharp, patch often.",
    "color:#00ff9d;font-family:monospace;font-weight:bold",
    "color:#5f7a72;font-family:monospace"
  );
})();
