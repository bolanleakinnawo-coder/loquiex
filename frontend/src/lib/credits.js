import { useEffect, useState } from "react";
import api from "../api/axios";

// Loquiex credits (Dec 2026). The server (Articulate60-backend/ROUTES/credits.js
// and services/credits.js) keeps the balance and charges; this file only
// loads it and keeps a copy on the saved user so every screen can read it.
//
// credits = { live, inUse, balance, regular, bonus, availableUntil, daysLeft,
//             planEndsAt, welcome, welcomeSeen }
//   live:  credits are on for this member (testers until 19 Dec, then all)
//   inUse: credits are what they use now (no plan left)

const EVENT = "lqx-credits";

function readUser() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
}

export function getStoredCredits() {
  return readUser()?.credits || null;
}

export function saveCredits(credits) {
  if (!credits) return;
  const user = readUser();
  if (!user) return;
  localStorage.setItem("user", JSON.stringify({ ...user, credits }));
  window.dispatchEvent(new CustomEvent(EVENT, { detail: credits }));
}

// Credits are what this member uses right now.
export function creditsInUse(user = readUser()) {
  return Boolean(user?.credits?.inUse);
}

export function creditsLive(user = readUser()) {
  return Boolean(user?.credits?.live);
}

export async function loadCredits() {
  const { data } = await api.get("/api/credits");
  saveCredits(data.credits);
  return data;
}

export async function startCreditCheckout(packageId, currency, popup = true) {
  const { data } = await api.post("/api/credits/checkout", { packageId, currency, popup });
  return data;
}

export async function verifyCreditPayment(reference) {
  const { data } = await api.post("/api/credits/verify", { reference });
  if (data.credits) saveCredits(data.credits);
  return data;
}

export async function loadPurchases() {
  const { data } = await api.get("/api/credits/purchases");
  return data.purchases || [];
}

export async function markWelcomeSeen() {
  const credits = getStoredCredits();
  if (credits) saveCredits({ ...credits, welcomeSeen: true });
  await api.post("/api/credits/welcome-seen").catch(() => {});
}

// The saved credits, kept up to date when anything changes them.
export function useCredits() {
  const [credits, setCredits] = useState(getStoredCredits);
  useEffect(() => {
    const on = (e) => setCredits(e.detail || getStoredCredits());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return credits;
}

// 2,450
export function formatCredits(n) {
  return Number(n || 0).toLocaleString("en-NG");
}

// 21 Dec 2026
export function formatCreditDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Call time always in hours and minutes: "45 min", "1 hr 48 min", "4 hr".
export function formatCallTime(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} hr ${r} min` : `${h} hr`;
}

// "Loquiex now runs on credits" pop-up seen.
export async function markAnnounceSeen() {
  const credits = getStoredCredits();
  if (credits) saveCredits({ ...credits, announceSeen: true });
  await api.post("/api/credits/announce-seen").catch(() => {});
}
