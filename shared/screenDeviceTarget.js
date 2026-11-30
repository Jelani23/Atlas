// Explicit device ownership, separate from the relative display on that device.
function screenDeviceTarget(text) {
    const value = String(text).replace(/[\u2018\u2019]/g, "'");
    const hits = [...value.matchAll(/\b(windows(?:\s+pc)?|pc|macbook|mac|macos)(?:'s)?\s+(?:(?:other|first|second|third|current)\s+)?(?:monitor|screen|display)\b|\b(?:monitor|screen|display)(?:\s+\d+)?\s+(?:on|of|from)\s+(?:my\s+|the\s+)?(windows(?:\s+pc)?|pc|macbook|mac|macos)\b/gi)];
    const names = [...new Set(hits.map(hit => /^(?:pc|windows)/i.test(hit[1] || hit[2]) ? 'Windows PC' : 'Mac'))];
    return names.length > 1 ? { ambiguous: true } : names.length ? { name: names[0] } : null;
}
module.exports = { screenDeviceTarget };
