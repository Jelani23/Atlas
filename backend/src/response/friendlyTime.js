// Presentation only: stored source timestamps remain unchanged.
function format(value, timeZone = process.env.ATLAS_TIMEZONE || 'America/Chicago') {
    if (!value) return 'an unknown time';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return 'an unknown time';
    const options = { timeZone, month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
    try { return new Intl.DateTimeFormat('en-US', options).format(date); }
    catch { return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date); }
}
function prose(text) {
    return String(text).replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\b/g, value => format(value));
}
module.exports = { format, prose };
