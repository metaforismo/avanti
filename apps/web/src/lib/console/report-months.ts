/** The report's period: whole calendar months, as the API asks. A month is «2027-01». */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const shiftMonth = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
};
export const monthRange = (first: string, last: string) => {
  const end = new Date(`${shiftMonth(last, 1)}-01T00:00:00Z`);
  end.setUTCDate(0);
  return { from: `${first}-01`, to: end.toISOString().slice(0, 10) };
};
const distance = (first: string, last: string) => {
  const [y1, m1] = first.split("-").map(Number) as [number, number];
  const [y2, m2] = last.split("-").map(Number) as [number, number];
  return (y2 - y1) * 12 + m2 - m1;
};

/**
 * The months a link's days fall in, so that links saved with free dates still open. Null when
 * the days make no period of at most a year.
 */
export function linkedMonths(from: string | null, to: string | null) {
  const first = from?.slice(0, 7) ?? "";
  const last = to?.slice(0, 7) ?? "";
  if (!MONTH.test(first) || !MONTH.test(last)) return null;
  const months = distance(first, last);
  return months >= 0 && months < 12 ? { first, last } : null;
}
/** Choosing one end moves the other when the period would turn around or pass a year. */
export function withFirst(first: string, last: string) {
  const months = distance(first, last);
  return { first, last: months < 0 ? first : months > 11 ? shiftMonth(first, 11) : last };
}
export function withLast(first: string, last: string) {
  const months = distance(first, last);
  return { first: months < 0 ? last : months > 11 ? shiftMonth(last, -11) : first, last };
}

export function presets(thisMonth: string) {
  return [
    { key: "tre", label: "Ultimi 3 mesi", first: shiftMonth(thisMonth, -2), last: thisMonth },
    { key: "mese", label: "Questo mese", first: thisMonth, last: thisMonth },
    {
      key: "scorso",
      label: "Mese scorso",
      first: shiftMonth(thisMonth, -1),
      last: shiftMonth(thisMonth, -1),
    },
  ];
}
/** Two years back, newest first, plus whatever an old link asks for. */
export function monthOptions(thisMonth: string, chosen: string[]) {
  const recent = Array.from({ length: 24 }, (_, i) => shiftMonth(thisMonth, -i));
  return [...new Set([...chosen, ...recent])].sort().reverse();
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("it-IT", { ...options, timeZone: "UTC" });
  return (month: string) => formatter.format(new Date(`${month}-01T00:00:00Z`));
};
export const monthName = format({ month: "long" });
export const monthAndYear = format({ month: "long", year: "numeric" });
