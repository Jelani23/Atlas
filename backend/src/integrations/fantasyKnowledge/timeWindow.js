function dayKey(value, zone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value)).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
}
function validDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
        && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
const shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const weekdayReference = value => /^(?:(?:this|next|last)_)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/.test(value || '');
// Search for the local midnight boundary rather than assuming every day is 24h.
function midnight(date, zone) {
    let low = Date.parse(`${date}T00:00:00Z`) - 36 * 3600000, high = low + 72 * 3600000;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (dayKey(mid, zone) < date) low = mid + 1; else high = mid;
    }
    return low;
}
function resolve(day = 'recent', { now = Date.now(), zone = process.env.ATLAS_TIMEZONE || 'America/Chicago' } = {}) {
    const today = dayKey(now, zone);
    let date = ({ today, yesterday: shift(today, -1), tomorrow: shift(today, 1), last7days: shift(today, -6), recent: shift(today, -6) })[day] || day;
    if (weekdayReference(day)) {
        const pieces = day.split('_'), target = weekdays.indexOf(pieces.at(-1));
        const current = new Date(`${today}T00:00:00Z`).getUTCDay();
        const weekOffset = ({ this: 0, next: 7, last: -7 })[pieces[0]];
        date = shift(today, pieces.length === 1 ? (target - current + 7) % 7
            : ((target + 6) % 7) - ((current + 6) % 7) + weekOffset);
    }
    if (!validDate(date)) throw new Error('Please use today, tomorrow, yesterday, last7days, or a date such as 2026-11-28.');
    const endDate = ['recent', 'last7days'].includes(day) ? today : date;
    return { date, endDate, zone, start: midnight(date, zone), end: midnight(shift(endDate, 1), zone) };
}
module.exports = { resolve, dayKey, validDate, shift, weekdayReference };
