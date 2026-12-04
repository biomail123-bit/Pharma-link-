/** YYYY-MM-DD in Cairo time. */
export function cairoDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function daysAgo(n: number) {
  return cairoDate(new Date(Date.now() - n * 864e5));
}
