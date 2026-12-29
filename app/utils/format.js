const localeTag = (locale) => (locale === "ar" ? "ar-SY" : "en-US");

export function formatNumber(value, locale = "en", options = {}) {
  return new Intl.NumberFormat(localeTag(locale), options).format(
    Number(value) || 0,
  );
}

export function formatDate(seconds, locale = "en") {
  if (!seconds) return "—";
  const ms = seconds > 1e12 ? seconds : seconds * 1000;
  return new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: "medium",
  }).format(new Date(ms));
}
