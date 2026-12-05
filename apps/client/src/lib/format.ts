export { formatMinutes } from "./library";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Thursday evening". */
export function dayPart(date = new Date()) {
  const h = date.getHours();
  const part =
    h < 5 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 22 ? "evening" : "night";
  return `${DAYS[date.getDay()]} ${part}`;
}

const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** 12 → "twelve", 42 → "forty-two"; digits from 100 on. */
export function numberToWords(n: number) {
  if (!Number.isInteger(n) || n < 0 || n >= 100) return n.toLocaleString();
  if (n < 20) return ONES[n]!;
  const ten = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${ten}-${ONES[n % 10]}` : ten;
}

export function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "2 hours ago", "yesterday", "3 weeks ago". */
export function relativeTime(iso: string, now = Date.now()) {
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return weeks === 1 ? "a week ago" : `${weeks} weeks ago`;
  const months = Math.round(days / 30);
  if (months < 12) return months === 1 ? "a month ago" : `${months} months ago`;
  const years = Math.round(days / 365);
  return years === 1 ? "a year ago" : `${years} years ago`;
}

/** "about 18 minutes", "under a minute". */
export function aboutMinutes(minutes: number | null | undefined) {
  if (minutes == null) return null;
  if (minutes < 1) return "under a minute";
  if (minutes < 60)
    return `about ${Math.ceil(minutes)} minute${Math.ceil(minutes) === 1 ? "" : "s"}`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `about ${h} h${m ? ` ${m} min` : ""}`;
}
