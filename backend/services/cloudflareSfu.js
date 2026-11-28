// Round 29: big Infinity calls through Cloudflare Realtime SFU.
//
// In a big call every member sends their voice once to Cloudflare, and
// Cloudflare passes it on to the others. That is what lets a call hold up to
// 200 people (in a normal call every phone sends to every other phone, which
// stops working past about 12).
//
// The secret stays here on the server; the app only ever sees connection
// descriptions. Set on Render:
//   CLOUDFLARE_REALTIME_APP_ID     the SFU app's "App ID"
//   CLOUDFLARE_REALTIME_APP_TOKEN  the SFU app's "App Secret" / API token
// Without them big calls work as before (peer to peer, up to 12 people).
const BASE = "https://rtc.live.cloudflare.com/v1";

function appId() {
  return (process.env.CLOUDFLARE_REALTIME_APP_ID || "").trim();
}
function appToken() {
  return (process.env.CLOUDFLARE_REALTIME_APP_TOKEN || "").trim();
}

function sfuReady() {
  return Boolean(appId() && appToken());
}

// Cloudflare asks that changes to one session are made one at a time.
const queues = new Map(); // sessionId -> promise
function inOrder(sessionId, task) {
  const before = queues.get(sessionId) || Promise.resolve();
  const next = before.catch(() => {}).then(task);
  const tail = next.catch(() => {});
  queues.set(sessionId, tail);
  tail.then(() => {
    if (queues.get(sessionId) === tail) queues.delete(sessionId);
  });
  return next;
}

async function call(method, path, body) {
  const res = await fetch(`${BASE}/apps/${appId()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${appToken()}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || data.errorCode) {
    const err = new Error(
      `Cloudflare SFU ${res.status} ${data.errorCode || ""} ${data.errorDescription || ""}`.trim(),
    );
    err.status = res.status;
    throw err;
  }
  return data;
}

async function newSession() {
  const data = await call("POST", "/sessions/new");
  return data.sessionId;
}

// The member's voice: the app's offer (one send-only audio slot) in, the
// answer out. Returns { sessionId, trackName, sdp }.
async function publish({ sdp, mid, trackName }) {
  const sessionId = await newSession();
  const data = await inOrder(sessionId, () =>
    call("POST", `/sessions/${sessionId}/tracks/new`, {
      sessionDescription: { type: "offer", sdp },
      tracks: [{ location: "local", mid: String(mid), trackName }],
    }),
  );
  const bad = (data.tracks || []).find((t) => t.errorCode);
  if (bad) throw new Error(`Cloudflare SFU track ${bad.errorCode}`);
  return { sessionId, trackName, sdp: data.sessionDescription?.sdp || "" };
}

// Hearing others: adds their voices to the member's listening session.
// `sources` = [{ sessionId, trackName }] (at most 64). Cloudflare replies
// with an offer the app must answer (see answer()).
async function pull(listenSession, sources) {
  return inOrder(listenSession, async () => {
    const data = await call("POST", `/sessions/${listenSession}/tracks/new`, {
      tracks: sources.map((s) => ({
        location: "remote",
        sessionId: s.sessionId,
        trackName: s.trackName,
      })),
    });
    return {
      sdp: data.sessionDescription?.sdp || "",
      type: data.sessionDescription?.type || "offer",
      renegotiate: Boolean(data.requiresImmediateRenegotiation),
      tracks: (data.tracks || []).map((t) => ({
        mid: t.mid,
        trackName: t.trackName,
        sessionId: t.sessionId,
        error: t.errorCode || null,
      })),
    };
  });
}

async function answer(listenSession, sdp) {
  return inOrder(listenSession, () =>
    call("PUT", `/sessions/${listenSession}/renegotiate`, {
      sessionDescription: { type: "answer", sdp },
    }),
  );
}

// Stops hearing some voices (people who stayed muted). The app sends a new
// offer without them; Cloudflare's answer comes back.
async function close(listenSession, mids, sdp) {
  return inOrder(listenSession, async () => {
    const data = await call("PUT", `/sessions/${listenSession}/tracks/close`, {
      tracks: mids.map((mid) => ({ mid: String(mid) })),
      sessionDescription: { type: "offer", sdp },
      force: false,
    });
    return { sdp: data.sessionDescription?.sdp || "" };
  });
}

module.exports = { sfuReady, newSession, publish, pull, answer, close };
