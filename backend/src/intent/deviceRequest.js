// Ground direct status questions in the named device, never the sender's OS.
function parseDeviceStatus(text) {
    const value = String(text).trim().replace(/[’]/g, "'").replace(/[?!.]+$/, '')
        .replace(/^(?:(?:ok|okay|now|alright)[, ]+)+/i, '');
    const match = value.match(/^(?:what's|what is) (?:my|the) (mac(?:book)?|pc|windows pc)'s status(?: (?:right now|now))?$/i)
        || value.match(/^(?:what's|what is) the status of (?:my|the) (mac(?:book)?|pc|windows pc)(?: (?:right now|now))?$/i);
    return match ? { scope: 'named', topic: 'status', name: match[1] } : null;
}
module.exports = { parseDeviceStatus };
