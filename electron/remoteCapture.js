const { selectCaptureDisplay } = require('../shared/selectCaptureDisplay');
async function captureRemote(payload, { screenAwareness, window }) {
    if (!payload || !/^[a-f0-9-]{36}$/i.test(payload.requestId || '')) throw new Error('Invalid screenshot request');
    const selected = selectCaptureDisplay(screenAwareness.inventory(window), payload.selector);
    const capture = await screenAwareness.capture(window, selected.id);
    return { screens: screenAwareness.inventory(window), capture };
}
module.exports = { captureRemote };
