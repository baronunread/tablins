// Sign in with boat lands here. COOP same-origin cuts window.opener, so the one-time code goes back to the app over a
// BroadcastChannel (same origin only). The code is useless without the PKCE verifier, which never leaves the app's memory.
(function () {
  var q = new URLSearchParams(location.search);
  var msg = { type: "boat-code", state: q.get("state") || "", code: q.get("code") || "", iss: q.get("iss") || "" };
  if (q.get("error")) { msg.error = q.get("error"); msg.error_description = q.get("error_description") || ""; }
  history.replaceState(null, "", "/auth/callback");
  var h = document.getElementById("h"), p = document.getElementById("p");
  if (!msg.state || (!msg.code && !msg.error)) { h.textContent = "Sign-in failed"; p.textContent = "Go back to tablins and try again."; return; }
  try { var ch = new BroadcastChannel("tablins-boat"); ch.postMessage(msg); ch.close(); } catch (e) {}
  h.textContent = msg.error ? "Sign-in failed" : "You're in.";
  p.textContent = msg.error ? (msg.error_description || msg.error) : "You can close this window and go back to tablins.";
  if (!msg.error) setTimeout(function () { try { window.close(); } catch (e) {} }, 400);
})();
