// Bachs REST API and webhook helpers.
const crypto = require("crypto");

const SANDBOX_API = "https://sandbox-api.bachs.io";
const LIVE_API = "https://api.bachs.io";

function rawKey() {
  return (process.env.BACHS_API_KEY || "").trim();
}

function mode() {
  return rawKey().startsWith("sk_live_") ? "live" : "test";
}

function secretKey() {
  const key = rawKey();
  return key.startsWith("sk_live_") || key.startsWith("sk_sandbox_") ? key : null;
}

function isConfigured() {
  return Boolean(secretKey());
}

async function call(path, { method = "GET", body, idempotencyKey } = {}) {
  const key = secretKey();
  if (!key) throw Object.assign(new Error("Bachs is not configured."), { code: "NOT_CONFIGURED" });

  const res = await fetch(`${mode() === "live" ? LIVE_API : SANDBOX_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.detail || data?.message || `Bachs error ${res.status}`);
    err.httpStatus = res.status;
    throw err;
  }
  return data;
}

function decimalAmount(amountMinor) {
  return (Number(amountMinor) / 100).toFixed(2);
}

async function initializeTransaction({
  email,
  amountMinor,
  currency,
  currencyOptionsMinor,
  reference,
  callbackUrl,
  metadata,
}) {
  const pricing = {
    currency: String(currency).toUpperCase(),
    amount: decimalAmount(amountMinor),
    ...(currencyOptionsMinor
      ? {
          currency_options: Object.fromEntries(
            Object.entries(currencyOptionsMinor).map(([code, amount]) => [
              code,
              decimalAmount(amount),
            ]),
          ),
        }
      : {}),
  };
  const session = await call("/v1/checkout-sessions", {
    method: "POST",
    idempotencyKey: `checkout-${reference}`,
    body: {
      pricing,
      customer: { email },
      reference,
      success_url: callbackUrl || undefined,
      cancel_url: callbackUrl || undefined,
      metadata: metadata || {},
    },
  });

  return {
    checkout_id: session.checkout_id,
    access_code: session.checkout_url,
    authorization_url: session.checkout_url,
  };
}

function normalizeCheckout(session, fallbackReference) {
  const charge = session?.charge || null;
  const succeeded = String(session?.payment_status || "").toLowerCase() === "succeeded" ||
    String(session?.status || "").toLowerCase() === "completed" &&
      String(session?.payment_status || "").toLowerCase() === "succeeded";
  const paymentStatus = String(session?.payment_status || "").toLowerCase();
  let status = "pending";
  if (succeeded || String(charge?.status || "").toLowerCase() === "succeeded") status = "success";
  else if (["failed", "cancelled", "canceled", "expired"].includes(paymentStatus) ||
    ["failed", "cancelled", "canceled", "expired"].includes(String(session?.status || "").toLowerCase())) {
    status = "failed";
  }

  const amount = Number(session?.amount);
  const chargedAmount = Number(charge?.amount);
  return {
    id: charge?.payment_id || charge?.id || session?.checkout_id || null,
    status,
    reference: session?.reference || fallbackReference || null,
    amount: Number.isFinite(amount) ? Math.round(amount * 100) : null,
    requested_amount: Number.isFinite(amount) ? Math.round(amount * 100) : null,
    currency: String(session?.currency || "").toUpperCase(),
    chargedAmount: Number.isFinite(chargedAmount) ? Math.round(chargedAmount * 100) : null,
    chargedCurrency: String(charge?.currency || session?.currency || "").toUpperCase(),
    channel: session?.payment_method || "",
    paid_at: session?.completed_at || null,
    domain: mode(),
  };
}

async function verifyTransaction(reference, checkoutId) {
  if (!checkoutId) {
    throw Object.assign(new Error("Bachs checkout ID is missing."), { code: "NOT_FOUND" });
  }
  const session = await call(`/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`);
  return normalizeCheckout(session, reference);
}

function chargeAuthorization() {
  return Promise.reject(Object.assign(
    new Error("Saved-card auto-renewal is not configured for Bachs."),
    { code: "NOT_SUPPORTED" },
  ));
}

function isValidSignature(rawBody, signature, timestamp) {
  const secret = (process.env.BACHS_WEBHOOK_SECRET || "").trim();
  if (!secret || !signature || !Buffer.isBuffer(rawBody)) return false;

  let timestampValue = timestamp;
  let signatures = [];
  if (String(signature).includes("t=")) {
    for (const part of String(signature).split(",")) {
      const [key, value] = part.split("=", 2);
      if (key === "t") timestampValue = value;
      if (key === "v1") signatures.push(value);
    }
  } else {
    signatures = [signature];
  }
  const parsedTimestamp = Number(timestampValue);
  if (!Number.isFinite(parsedTimestamp) || Math.abs(Date.now() / 1000 - parsedTimestamp) > 300) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${parsedTimestamp}.${rawBody.toString("utf8")}`)
    .digest("hex");
  return signatures.some((candidate) =>
    candidate.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(expected)),
  );
}

module.exports = {
  mode,
  isConfigured,
  initializeTransaction,
  verifyTransaction,
  chargeAuthorization,
  isValidSignature,
};
