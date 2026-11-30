const assert = require('node:assert/strict');
const { createClientRegistry } = require('../src/devices/clientRegistry');
const { createClientSession } = require('../src/devices/clientSession');
const { captureRemote } = require('../../electron/remoteCapture');
const { screenDeviceTarget } = require('../../shared/screenDeviceTarget');
const { isScreenRequest } = require('../../shared/screenIntent');
const { prepare } = require('../src/intent/prepareInput');
const state = require('../src/planner/state');
const screens = () => ({ observedAt: Date.now(), permission: 'granted', displays: [{ id: '1', label: 'Only screen', width: 1920, height: 1080, scaleFactor: 1, rotation: 0, primary: true, current: true }] });
const capture = () => ({ mimeType: 'image/jpeg', data: Buffer.from([255,216,255,0]).toString('base64'), width: 100, height: 100, displayId: '1', capturedAt: Date.now() });
const identity = (digit, os, name) => ({ schemaVersion: 1, deviceId: `${digit.repeat(8)}-${digit.repeat(4)}-${digit.repeat(4)}-${digit.repeat(4)}-${digit.repeat(12)}`, os, displayName: name, clientType: 'electron', deviceKind: 'desktop', capabilities: { screenshot: { supported: true }, remoteScreenshot: { supported: true } } });
async function main() {
    const registry = createClientRegistry();
    let pendingRequest;
    const mac = createClientSession(registry, { send: raw => { pendingRequest = JSON.parse(raw); } });
    const pc = createClientSession(registry, { send: raw => { pendingRequest = JSON.parse(raw); } });
    await pc.dispatch('registerClient', [identity('a','windows','Windows PC')], {});
    await mac.dispatch('registerClient', [identity('b','macos','Mac')], {});
    for (const [origin, target, name] of [[mac,pc,'Windows PC'],[pc,mac,'Mac'],[pc,pc,'Windows PC']]) {
        const waiting = registry.requestCapture(origin.connectionId, name, { relative: 'current', monitor: null });
        const id = pendingRequest.payload.requestId;
        if (origin !== target) assert.throws(() => registry.receiveCapture(origin.connectionId,id,{ screens: screens(),capture: capture() }), /Unknown/);
        registry.receiveCapture(target.connectionId,id,{ screens: screens(),capture: capture() });
        const result = await waiting;
        assert.equal(result.capture.sourceDeviceName,name);
        assert.equal(result.capture.monitorNumber,1);
        assert.throws(() => registry.receiveCapture(target.connectionId,id,{}), /expired/);
    }
    const denied = registry.requestCapture(pc.connectionId,'Mac',{ relative:'current' });
    registry.receiveCapture(mac.connectionId,pendingRequest.payload.requestId,{ error:'Screen Recording permission is denied' });
    await assert.rejects(denied,/permission is denied/);
    const wrongMonitor = registry.requestCapture(mac.connectionId,'Windows PC',{ monitor:2 });
    registry.receiveCapture(pc.connectionId,pendingRequest.payload.requestId,{ screens:screens(),capture:capture() });
    await assert.rejects(wrongMonitor,/1 connected screens/);
    const local = { inventory: screens, capture: async (_window,id) => { assert.equal(id,'1'); return capture(); } };
    await captureRemote({ requestId: 'a'.repeat(36), selector:{relative:'current'} },{ screenAwareness:local });
    await assert.rejects(captureRemote({ requestId: 'a'.repeat(36), selector:{relative:'other'} },{ screenAwareness:local }),/no other monitor/);
    const context = { sessionId:'remote-capture-test', interaction:registry.snapshot(mac.connectionId), screens:screens() };
    for (const text of ["Could you tell me what's going on in my PC's monitor?", "What's happening on my Mac's screen?", 'Can you describe the screen on my PC?', 'Can you see what is displayed on my MacBook screen?']) {
        assert(isScreenRequest(text),text);
        const intent = await prepare(text, context, { complete: () => assert.fail('Explicit screen request should not need the model') });
        assert.equal(intent.task,'screen');
        assert.equal(intent.remoteDevice,screenDeviceTarget(text).name);
        assert.equal(intent.displayId,undefined);
    }
    for (const text of ['Do not look at my PC screen.', 'Can you access my Mac screen?', 'If I ask you to look at my PC screen, what happens?']) assert(!isScreenRequest(text), text);
    const ordinary = await prepare("What's happening on my screen?", context, { complete: () => assert.fail('No model needed') });
    assert.equal(ordinary.displayId,'1'); assert(!ordinary.remoteDevice);
    // Exercise the receipt and remote capture through the actual session boundary.
    const atlas = { sessionId: context.sessionId, sendMessage: async (_text, interaction, attachments) => {
        assert.equal(interaction.client.os,'macos','Capture source must not replace message origin');
        assert.equal(attachments.screenCapture.sourceDeviceName,'Windows PC');
        return { reply:'A PC screenshot.' };
    } };
    const text = "What's happening on my PC's monitor?";
    const receipt = await mac.dispatch('prepareTask',[text,screens()],atlas);
    const sending = mac.dispatch('sendMessage',[text,{taskReceipt:receipt.taskReceipt,screens:screens()}],atlas);
    registry.receiveCapture(pc.connectionId,pendingRequest.payload.requestId,{ screens:screens(),capture:capture() });
    assert.equal((await sending).reply,'A PC screenshot.');
    const disconnected = registry.requestCapture(pc.connectionId,'Mac',{relative:'current'});
    mac.close(); await assert.rejects(disconnected,/disconnected/);
    await assert.rejects(registry.requestCapture(pc.connectionId,'Mac',{relative:'current'}),/offline/);
    pc.close(); state.endSession(context.sessionId);
    console.log('Cross-device capture: direction, origin, receipts, single monitors, OS denial, mismatches, replay and disconnect checks passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
