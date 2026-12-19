// Bachs overlay checkout. The server creates the session and gives us the
// hosted checkout URL; bachs.js opens it inside the app.
const SCRIPT_SRC = "https://checkout.bachs.io/bachs.js";
let scriptPromise = null;

function loadScript() {
  if (window.Bachs) return Promise.resolve(window.Bachs);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SCRIPT_SRC;
    el.async = true;
    const timer = setTimeout(() => fail(), 15000);
    function fail() {
      clearTimeout(timer);
      scriptPromise = null;
      el.remove();
      reject(Object.assign(new Error("Bachs checkout unavailable"), { code: "POPUP_UNAVAILABLE" }));
    }
    el.onload = () => {
      clearTimeout(timer);
      if (window.Bachs) resolve(window.Bachs);
      else fail();
    };
    el.onerror = fail;
    document.head.appendChild(el);
  });
  return scriptPromise;
}

// Starts loading early (e.g. when the payment screen opens) so the pop-up
// appears instantly when the member taps Pay.
export function preloadPaystack() {
  loadScript().catch(() => {});
}

export async function openPaystackPopup(checkoutUrl, reference) {
  const Bachs = await loadScript();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      Bachs.Initialize({
        onEvent: (event) => {
          if (event.type === "checkout.completed") {
            finish({ status: "success", reference: event.data?.reference || reference });
          } else if (["checkout.failed", "checkout.expired", "checkout.closed"].includes(event.type)) {
            finish({ status: "closed", reference });
          }
        },
      });
      Bachs.Checkout.open({ checkoutUrl });
    } catch {
      reject(Object.assign(new Error("Bachs checkout unavailable"), { code: "POPUP_UNAVAILABLE" }));
    }
  });
}

// True for Bachs' hosted checkout page (the back-up).
export function isPaystackUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      (url.hostname === "checkout.bachs.io" || url.hostname.endsWith(".bachs.io"));
  } catch {
    return false;
  }
}
