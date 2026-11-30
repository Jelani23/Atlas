// backend/src/server.js
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const http = require('http');
const { WebSocketServer } = require('ws');
const { AtlasInterface } = require('./interface/atlasInterface');
const ttsManager = require('./voice/tts/ttsManager');
const kokoroProcess = require('./voice/tts/providers/kokoroProcess');
const { createClientRegistry } = require('./devices/clientRegistry');
const { createClientSession } = require('./devices/clientSession');
const clientRegistry = createClientRegistry({ store: require('./devices/deviceStore').createDeviceStore(
    process.env.ATLAS_DEVICE_STORE_FILE || require('node:path').join(__dirname, '../.local/devices.json')
) });

const PORT = process.env.ATLAS_PORT || 7341;
const atlas = new AtlasInterface();
let isReady = false;

const FORWARDED_EVENTS = [
    'user.message',
    'atlas.chat_message',
    'atlas.request_started',
    'atlas.thinking',
    'atlas.tool_started',
    'atlas.tool_progress',
    'atlas.tool_completed',
    'atlas.response',
    'atlas.error',
    'atlas.status',
    'atlas.model_changed',
    'permission.requested',
    'atlas.streaming',
    'atlas.audio_chunk',
];

// Phase B: Health endpoint for wait-on and Electron to poll
const server = http.createServer((req, res) => {
    if (req.url === '/health') {
        res.writeHead(isReady ? 200 : 503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: isReady ? 'ready' : 'initializing' }));
    } else {
        res.writeHead(404);
        res.end();
    }
});

// Phase C: WebSocket server for Electron to connect to
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
    const clientSession = createClientSession(clientRegistry, ws);
    console.log('[Atlas Backend] Electron client connected via WS.');
    
    const handlers = {};
    FORWARDED_EVENTS.forEach(evt => {
        handlers[evt] = (payload) => {
            if (ws.readyState === ws.OPEN) {
                ws.send(JSON.stringify({ type: evt, payload }));
            }
        };
        atlas.on(evt, handlers[evt]);
    });

    // Listen for RPC commands from Electron
    ws.on('message', async (data) => {
        let id;
        try {
            const msg = JSON.parse(data.toString());
            if (!msg || typeof msg.method !== 'string' || !Array.isArray(msg.args || [])) throw new Error('Invalid RPC envelope');
            id = msg.id;
            const { method, args = [] } = msg;
            let result;
            if (['registerClient', 'getClientDevice', 'listDevices', 'prepareTask', 'sendMessage', 'transcribeAudio', 'captureResult'].includes(method)) {
                result = await clientSession.dispatch(method, args, atlas);
            }
            else if (method === 'getState') result = atlas.getState();
            else if (method === 'reanalyzeConnectedEvidence') result = await atlas.reanalyzeConnectedEvidence(args[0]);
            else if (method === 'listModes') result = atlas.listModes();
            else if (method === 'setMode') result = { ok: true, mode: atlas.setMode(...args) };
            else if (method === 'resetConversation') {
                await atlas.resetConversation();
                result = { ok: true };
            }
            else if (method === 'resolvePermission') {
                atlas.resolvePermission(args[0], args[1]);
                result = { ok: true };
            }
            else if (method === 'listConversations') result = await atlas.listConversations();
            else if (method === 'getConversation') result = await atlas.getConversation(...args);
            else if (method === 'newConversation') {
                console.log('[Atlas Backend] RPC newConversation received.');
                result = { ok: true, sessionId: await atlas.newConversation() };
                console.log(`[Atlas Backend] RPC newConversation completed | session=${result.sessionId}`);
            }
            else if (method === 'resumeConversation') {
                console.log(`[Atlas Backend] RPC resumeConversation received | session=${args[0]}`);
                result = { ok: true, sessionId: await atlas.resumeConversation(...args) };
                console.log(`[Atlas Backend] RPC resumeConversation completed | session=${result.sessionId}`);
            }
            else if (method === 'deleteConversation') result = await atlas.deleteConversation(...args);
            else if (method === 'renameConversation') result = await atlas.renameConversation(...args);
            else if (method === 'shutdown') {
                await require('./integrations/fantasyKnowledge/runtime').stop();
                await atlas.shutdown();
                result = { ok: true };
            }
            else if (method === 'interrupt') {
                await clientSession.dispatch(method, args, atlas, () => atlas.interrupt());
                result = { ok: true };
            }
            else throw new Error('Unknown RPC method');
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id, result }));
        } catch (err) {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id, error: err.message }));
        }
    });

    ws.on('close', () => {
        clientSession.close();
        FORWARDED_EVENTS.forEach(evt => atlas.off(evt, handlers[evt]));
        console.log('[Atlas Backend] Electron client disconnected.');
    });
});

server.listen(PORT, async () => {
    console.log(`[Atlas Backend] HTTP/WS Server listening on port ${PORT}`);
    try {
        // Phase 10.4: Run TTS init concurrently with Atlas init to save time
        await Promise.all([
            atlas.initialize(),
            (async () => {
                console.log('[Atlas Backend] Initializing TTS Provider...');
                await ttsManager.checkHealth();
            })()
        ]);
        
        isReady = true;
        require('./integrations/fantasyKnowledge/runtime').start();
        console.log('[Atlas Backend] Atlas is fully initialized and ready.');
    } catch (e) {
        console.error('[Atlas Backend] Initialization failed:', e);
        process.exit(1);
    }
});

async function gracefulShutdown(signal) {
    console.log(`[Atlas Backend] Shutting down (${signal})...`);
    await require('./integrations/fantasyKnowledge/runtime').stop();
    await atlas.shutdown();
    
    // Phase 10.4: Kill Kokoro if auto-started
    if (process.env.KOKORO_AUTOSTART === 'true') {
        kokoroProcess.stop();
    }
    
    process.exit(0);
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
