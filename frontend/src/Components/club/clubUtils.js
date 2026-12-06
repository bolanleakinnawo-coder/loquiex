// Round 43: small helpers shared by the Club screens.

export function storedUser() {
  try {
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
}

// First name, as the Club shows everyone ("Tolu", "Amaka").
export function firstNameOf(user) {
  const first =
    String(user?.firstName || "").trim() ||
    String(user?.fullName || "").trim().split(/\s+/)[0] ||
    String(user?.username || "").trim();
  if (!first) return "Member";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export function me() {
  const user = storedUser();
  const name = firstNameOf(user);
  return { name, initial: name.charAt(0).toUpperCase(), photo: user?.profileImageUrl || "" };
}

// "Just now", "20 minutes ago", "1 hour ago", "Yesterday", "3 Dec".
export function timeAgo(date) {
  if (!date) return "";
  const d = new Date(date);
  const seconds = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
  });
}

export function plural(n, one, many) {
  return `${Number(n || 0).toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

export function errorText(error, fallback) {
  return error?.response?.data?.message || fallback;
}
