const assert = require('node:assert/strict');
process.env.OLLAMA_NUM_CTX = '4096';
delete process.env.OLLAMA_VISION_NUM_CTX;
const { analyzeScreen } = require('../src/devices/screenAnalysis');
const provider = require('../src/models/providers/ollama');
const personality = require('../src/core/personalityEngine');
async function main() {
    const sharp = require('sharp');
    const jpeg = await sharp(Buffer.from('<svg width="800" height="500"><rect width="800" height="500" fill="white"/><text x="40" y="100" font-size="48" fill="black">ATLAS SCREEN TEST</text><rect x="50" y="150" width="300" height="200" fill="blue"/></svg>')).jpeg().toBuffer();
    const prompt = "What's happening on my PC's monitor?";
    const context = personality.getSystemPrompt('casual', undefined, null, undefined, { userInput:prompt, history:[], compact:true });
    const capture = { data:jpeg.toString('base64'), monitorNumber:1, displayId:'1', capturedAt:Date.now(), sourceDeviceName:'Windows PC', observationOnly:true };
    const dependencies = {
        fetch:async()=>({ok:true,json:async()=>({capabilities:['vision']})}),
        complete:async(messages,options)=>{
            assert.equal(options.context,8192);
            const body = provider.buildRequestBody(messages,options);
            assert.equal(body.messages.at(-1).images[0],capture.data);
            assert.match(body.messages[0].content,/Capture source: Windows PC, Monitor 1/);
            return 'A blue rectangle is visible.';
        },
    };
    assert.match(await analyzeScreen({capture,prompt,context},dependencies),/blue rectangle/);
    assert.equal(process.env.OLLAMA_NUM_CTX,'4096','Vision must not change ordinary conversation configuration');
    if(process.env.ATLAS_LIVE_TEST === '1') console.log('Live vision:',await analyzeScreen({capture,prompt,context}));
    console.log('Screen vision budget checks passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
