function selectCaptureDisplay(screens, selector = {}) {
    const displays = screens?.displays || [];
    if (!['current', 'other', 'default'].includes(selector.relative || 'current')) throw new Error('Invalid relative monitor selection');
    if (selector.monitor != null) {
        if (!Number.isSafeInteger(selector.monitor) || selector.monitor < 1 || selector.monitor > displays.length)
            throw new Error(`This device has ${displays.length} connected screens; monitor ${selector.monitor} is unavailable.`);
        return displays[selector.monitor - 1];
    }
    const current = displays.find(d => d.current) || displays.find(d => d.primary) || displays[0];
    if (selector.relative === 'other') {
        const others = displays.filter(d => d.id !== current?.id);
        if (others.length !== 1) throw new Error(`This device has ${displays.length} connected screens. ${displays.length < 2 ? 'There is no other monitor.' : 'Please specify a monitor number.'}`);
        return others[0];
    }
    if (!current) throw new Error('No connected monitor is available on this device.');
    return current;
}
module.exports = { selectCaptureDisplay };
