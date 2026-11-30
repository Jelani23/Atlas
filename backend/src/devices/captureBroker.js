const { randomUUID } = require('node:crypto');
const { normalizeScreens, validateCapture } = require('./screenContext');
const { selectDevices } = require('../response/deviceResponse');

// Private server-to-client requests. Pixels never use the shared event bus.
function createCaptureBroker(connections, inventory, { timeoutMs = 25000 } = {}) {
    const pending = new Map();
    function finish(id, error, result) {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id); clearTimeout(entry.timer);
        if (error) entry.reject(error); else entry.resolve(result);
    }
    return {
        request(requester, name, selector) {
            if (!connections.get(requester)?.client) return Promise.reject(new Error('Register this client before requesting a screenshot.'));
            const matches = selectDevices(inventory(requester), { scope: 'named', name });
            if (matches.length !== 1) return Promise.reject(new Error(matches.length ? `More than one device matches ${name}; I can't safely choose a capture target.` : `No registered device matches ${name}.`));
            const device = matches[0];
            const targets = [...connections.entries()].filter(([, entry]) => entry.client?.deviceId === device.client.deviceId && entry.client.capabilities.remoteScreenshot?.supported);
            if (!device.online) return Promise.reject(new Error(`${device.client.displayName} is offline. Open its Atlas client first.`));
            if (targets.length !== 1) return Promise.reject(new Error(targets.length ? `Multiple Atlas clients are open on ${name}. Keep one open for capture.` : `Update and restart Atlas on ${name} to enable cross-device screenshots.`));
            const [target, entry] = targets[0];
            if (!entry.client.capabilities.screenshot.supported) return Promise.reject(new Error(`${name} does not support screenshots.`));
            const id = randomUUID();
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => finish(id, new Error(`${name} did not respond to the screenshot request. Check that its Atlas app is running and screen permission is enabled.`)), timeoutMs);
                pending.set(id, { requester, target, resolve, reject, timer, name: device.client.displayName, selector });
                try { entry.transport.send(JSON.stringify({ type: 'atlas.capture_request', payload: { requestId: id, selector } })); }
                catch { finish(id, new Error(`${name} disconnected before capture.`)); }
            });
        },
        receive(connectionId, id, value) {
            const entry = pending.get(id);
            if (!entry || entry.target !== connectionId) throw new Error('Unknown or expired screenshot request');
            try {
                if (value?.error) throw new Error(String(value.error).slice(0, 400));
                const screens = normalizeScreens(value?.screens);
                if (['denied', 'restricted'].includes(screens?.permission)) throw new Error('Screen Recording permission is denied on the target device.');
                const capture = validateCapture(value?.capture, screens);
                if (!capture) throw new Error('The target returned no screenshot.');
                if (capture.displayId !== require('../../../shared/selectCaptureDisplay').selectCaptureDisplay(screens, entry.selector).id) throw new Error('The returned screenshot does not match the requested monitor.');
                finish(id, null, { screens, capture: Object.freeze({ ...capture, sourceDeviceName: entry.name, observationOnly: true }) });
            } catch (error) { finish(id, error); }
            return { ok: true };
        },
        cancel(connectionId) {
            for (const [id, entry] of pending) if (entry.requester === connectionId || entry.target === connectionId)
                finish(id, new Error('Screenshot request cancelled because a client disconnected or the request changed.'));
        },
    };
}
module.exports = { createCaptureBroker };
