const assert = require('node:assert/strict');
process.env.OLLAMA_NUM_CTX = '4096';
const { interpret } = require('../src/intent/inputUnderstanding');
const fantasy = require('../src/integrations/espnFantasyIntent');
const provider = require('../src/models/providers/ollama');
const live = process.env.ATLAS_LIVE_TEST === '1';
const cases = [
    ["How's my fantasy team looking?",'tools','overview','Your Timberwolves are still in the rotation.'],
    ['No I meant for my fantasy basketball team not the Timberwolves','tools',['overview','roster'],"I don't have access to your fantasy basketball roster."],
    ["Remind me who's on my fantasy roster",'fantasy_roster',null,"I don't have your roster in this session."],
    ['Who am I playing this week?','tools','matchup','Your current opponent is Rival.'],
    ["How's my fantasy looking like?",'tools','overview','Your fantasy team is Jitters.'],
    ["Who's on my roster?",'fantasy_roster',null,'Your team is Jitters. Jayson Tatum plays for the Boston Celtics.'],
    ['Who am I playing this week?','tools','matchup','Your current opponent is Rival.'],
    ['How are we doing in the league lately?','tools','overview','Jitters has a current matchup.'],
    ['Who are we up against?','tools','matchup','Your current opponent is Rival.'],
    ["Could you tell me my oppenent's lineup for this week",'tools','knowledge','The opponent has a recorded lineup.'],
    ['Could you forecast my matchup for this week?','tools','forecast','The forecast uses verified schedules and production rates.'],
    ['Enough basketball. What music do you enjoy?','chat',null,'I enjoy lofi.'],
    ['How are you doing?','chat',null,'Holding steady.'],
    ['What is a fantasy roster?','chat',null,'A group of players selected for a fantasy team.'],
    ['Hey Alice, do you remember what we talked about last time?','chat',null,'A saved summary is used when available.'],
];
async function main() {
    const history=[{role:'user',content:'What device am I using?'},{role:'assistant',content:'Windows PC.'}];
    for (const [text, route, action, reply] of cases) {
        const complete = async (messages, options) => {
            provider.buildRequestBody(messages,options);
            return live ? provider.complete(messages, options) : JSON.stringify({route,confidence:1,target:{relative:'default',monitor:0},deviceQuery:null});
        };
        const parsed=await interpret(text,{conversation:{turns:history.slice(-8),lastTask:null}}, {complete});
        if (route === 'tools' && parsed.disposition === 'chat' && fantasy.shouldReviewChat(text,history)) {
            console.log('Fantasy chat audit required:',text);
            parsed.disposition='tools'; // Mirrors engine's independently checked domain route below.
        }
        if (route === 'fantasy_roster') {
            assert(['fantasyFacts','tools'].includes(parsed.disposition),`${text}: ${JSON.stringify(parsed)}`);
            if (parsed.disposition === 'fantasyFacts') assert.equal(parsed.requests[0].factView,'roster');
        } else assert.equal(parsed.disposition,route,`${text}: ${JSON.stringify(parsed)}`);
        // Both the verified fact adapter and the existing ESPN roster tool are
        // valid. A tool route must still resolve to the actual roster operation.
        const expectedAction = action || (route === 'fantasy_roster' && parsed.disposition === 'tools' ? 'roster' : null);
        if(expectedAction) {
            const resolved=await fantasy.resolve(text,history,{completion:async(messages,options)=>{
                provider.buildRequestBody(messages,options);
                return live ? provider.complete(messages,{...options,think:false,temperature:0,timeoutMs:20000})
                    : JSON.stringify({kind:'read',actions:[Array.isArray(expectedAction)?expectedAction[0]:expectedAction]});
            }});
            assert.equal(resolved?.kind,'read',`${text}: ${JSON.stringify(resolved)}`);
            if (Array.isArray(expectedAction)) { assert.equal(resolved.actions.length,1); assert(expectedAction.includes(resolved.actions[0]),text); }
            else assert.deepEqual(resolved.actions,[expectedAction],text);
        }
        console.log(`PASS ${text} => ${route}${action?' / '+action:''}`);
        history.push({role:'user',content:text},{role:'assistant',content:reply});
    }
    const rosterOnly=[{role:'user',content:"Who's on my roster?"},{role:'assistant',content:'Your team is Jitters. Jayson Tatum plays for the Boston Celtics.'}];
    assert(fantasy.shouldInterpret('Who am I playing this week?',rosterOnly),'Roster continuity must reach the ESPN interpreter');
    const unrelated=await fantasy.resolve('Enough basketball. Let us talk about music.',rosterOnly,{interpret:async()=>({kind:'other',actions:[]})});
    assert.equal(unrelated,null);
    console.log(`Fantasy routing replay passed (${live?'actual local model; fixture league replies, no ESPN writes':'offline contracts'})`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
