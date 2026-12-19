export function runAtRelease(releaseAt, callback) {
  const releaseTime = new Date(releaseAt).getTime();
  if (!Number.isFinite(releaseTime)) return () => {};

  let timer;
  const check = () => {
    clearTimeout(timer);
    const remaining = releaseTime - Date.now();
    if (remaining <= 0) {
      callback();
      return;
    }
    timer = setTimeout(check, remaining);
  };

  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  check();

  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("focus", check);
  };
}
