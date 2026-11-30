const { ACTIONS } = require('./espnFantasy');
const { extractJSON } = require('../utils/jsonExtractor');

function explicitAction(message) {
    return explicitRequest(message)?.actions[0] || null;
}
function explicitRequest(message) {
    const match = String(message).trim().match(/^(?:espn|fantasy (?:nba|basketball))\s*:\s*([a-z_ ]+?)\s*[.!?]?$/i);
    if (!match) return null;
    let command=match[1].toLowerCase(), window;
    if (/ (?:next|current)$/.test(command)) { window=command.split(' ').pop(); command=command.replace(/ (?:next|current)$/,''); }
    const aliases={ analysis:'league_analysis', lineup:'optimize_lineup', optimize:'optimize_lineup', waivers:'waiver_scout', trades:'trade_scout', 'games played':'played_games', 'stats':'played_games', 'stats overview':'played_games' };
    const action=aliases[command] || command.replace(/ /g,'_');
    if (!ACTIONS.includes(action)) return null;
    return {kind:'read',actions:[action],...(window?{parameters:{window}}:{})};
}
function recentContext(history = []) {
    return history.filter(turn => ['user', 'assistant'].includes(turn.role)).slice(-6)
        .map(turn => ({ role: turn.role, content: String(turn.content || '').slice(0, 1800) }));
}
function shouldInterpret(message, history) {
    // This gate selects the interpreter, not the operation. Once basketball is
    // in recent context even a pronoun-only follow-up can be interpreted.
    return /\b(?:fantasy|espn|basketball|nba|league|roster|standings|waivers|free agents)\b/i.test(message)
        || recentContext(history).some(turn => /\b(?:fantasy|espn|basketball|nba|roster|league|matchup)\b/i.test(turn.content));
}
function shouldReviewChat(message, history) {
    // A narrow second opinion, not a keyword-selected action. The existing
    // fantasy interpreter must still resolve a supported request; it may say other.
    const text = String(message).trim();
    if (/^["“`]|\b(?:don't|don’t|do not|never|hypothetical|for example)\b/i.test(text)) return false;
    if (/\b(?:favou?rite|music|guitar|piano)\b/i.test(text)) return false;
    return shouldInterpret(text, history) && /\b(?:my|our|we|i|opponent|matchup)\b/i.test(text)
        && (/\?/.test(text) || /^(?:could|can|would|show|tell|remind|forecast|compare|list|check|who|what|how|which)\b/i.test(text));
}
async function complete(messages, options) {
    const { model, keepAlive } = require('../models/modelRouter').getDefaultModel();
    return require('../models/modelAdapter').createModelAdapter('ollama').complete(messages,
        { model, keepAlive, think: false, temperature: 0, timeoutMs: 20000, ...options });
}
async function interpret(message, history, { completion = complete, requestId } = {}) {
    const raw = await completion([
        { role: 'system', content: require('./espnFantasyIntentPrompt') },
        ...recentContext(history),
        { role: 'user', content: message }
    ], { format: { type: 'object', properties: {
        meaning: { type: 'string' },
        actions: { type: 'array', items: { type: 'string', enum: [...ACTIONS,'other','clarify','unsupported'] }, minItems:1, maxItems: ACTIONS.length },
        parameters: {type:'object',properties:{windowEvidence:{type:'string'},window:{type:'string',enum:['current','next','default']},team:{type:'string'},day:{type:'string'},players:{type:'array',items:{type:'string'},maxItems:4},give:{type:'array',items:{type:'string'},maxItems:3},receive:{type:'array',items:{type:'string'},maxItems:3}},required:['windowEvidence','window','give','receive','team','day','players'],additionalProperties:false}
    }, required: ['meaning', 'actions','parameters'], additionalProperties: false }, context: 8192, maxTokens: 350, requestId: requestId ? `${requestId}:fantasy-intent` : undefined });
    const parsed=extractJSON(raw);
    if (!parsed) return parsed;
    if (parsed.kind) return parsed; // Injectable interpreter fixtures use the normalized contract.
    const special=parsed.actions?.filter(a=>['other','clarify','unsupported'].includes(a));
    if (special?.length) return special.length===1 && parsed.actions.length===1 ? {kind:special[0],actions:[]} : null;
    const parameters={...parsed.parameters};
    // A period override needs a time reference in this request. Historical
    // dates alone must not override the new operation's default period.
    const evidence=parameters.windowEvidence;
    if (typeof evidence!=='string' || !evidence.trim() || !message.toLowerCase().includes(evidence.toLowerCase())) {
        if (parameters.day) throw new Error('Ungrounded day reference');
        delete parameters.window;
    }
    // Literal time references outrank a contradictory enum chosen by the model.
    // Do not convert individual days or implicit references to weekly windows.
    if (!parameters.day && typeof evidence === 'string' && message.toLowerCase().includes(evidence.toLowerCase())) {
        if (/^(?:this|current) (?:week|matchup|period)$/i.test(evidence.trim())) parameters.window = 'current';
        if (/^next (?:week|matchup|period)$/i.test(evidence.trim())) parameters.window = 'next';
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(parameters.day || '') && !message.includes(parameters.day)) throw new Error('Date was not supplied by the user');
    delete parameters.windowEvidence;
    if(parameters.window==='default') delete parameters.window;
    for(const key of ['give','receive','players']) if(Array.isArray(parameters[key])&&!parameters[key].length) delete parameters[key];
    for (const key of ['team','day']) if (parameters[key] === '') delete parameters[key];
    // These views already mean the configured user's team. Accept the redundant
    // semantic default without discarding a real opponent/name/date constraint.
    const ownTeamViews = ['overview', 'roster', 'matchup', 'injuries', 'optimize_lineup', 'forecast', 'waiver_scout', 'trade_scout', 'evaluate_trade'];
    if (parameters.team === 'mine' && parsed.actions?.length && parsed.actions.every(action => ownTeamViews.includes(action))) delete parameters.team;
    return {kind:'read',actions:parsed.actions,parameters};
}
async function resolve(message, history = [], options = {}) {
    // A negated request cannot be revived by earlier affirmative conversation.
    if (/^\s*(?:(?:alice|please)[,\s]+)*(?:don't|don’t|do not|never|stop|cancel)\b/i.test(message)) return null;
    // This integration has no data for other sports. Do not carry basketball
    // context across an explicit sport change, regardless of model output.
    if (/\b(?:football|baseball|hockey|nfl|mlb|nhl|wnba)\b/i.test(message)) return null;
    const explicit = explicitRequest(message);
    if (explicit) return explicit;
    if (!shouldInterpret(message, history)) return null;
    let result;
    try {
        result = await (options.interpret || interpret)(message, history, options);
        if (!result || !['read', 'other', 'clarify', 'unsupported'].includes(result.kind)
            || !Array.isArray(result.actions) || result.actions.length > ACTIONS.length
            || result.actions.some(action => !ACTIONS.includes(action))
            || (result.kind === 'read' ? !result.actions.length : result.actions.length > 0)) throw new Error('Invalid fantasy intent');
    } catch {
        // Do not turn a classifier failure into a false claim of no ESPN access.
        return { kind: 'clarify', actions: [], reply: "I couldn't reliably interpret that request. If you mean fantasy basketball, are you asking about your roster, league standings, available players, injuries, or your matchup?" };
    }
    if (result.kind === 'other') return null;
    const parameters=result.parameters;
    if (parameters) {
        try { for (const action of result.actions) require('./fantasyKnowledge/queryParameters').validate(action, parameters); }
        catch (error) { return {kind:'clarify',actions:[],reply:error.message}; }
        const userText=[message,...recentContext(history).filter(t=>t.role==='user').map(t=>t.content)].join(' ').toLowerCase();
        for (const key of ['give','receive']) if (parameters[key] && (!Array.isArray(parameters[key]) || parameters[key].length>3
            || parameters[key].some(name=>typeof name!=='string' || !name.trim() || !userText.includes(name.toLowerCase()))))
            return {kind:'clarify',actions:[],reply:'Please name the players you would give and receive so I can compare the trade.'};
    }
    const referenceText = [message, ...recentContext(history).map(turn => turn.content)].join(' ').toLowerCase();
    if (parameters?.players?.some(name => !referenceText.includes(name.toLowerCase()))
        || (parameters?.team && !['mine','opponent','league'].includes(parameters.team) && !referenceText.includes(parameters.team.toLowerCase())))
        return { kind: 'clarify', actions: [], reply: 'Which player or fantasy team did you mean? I could not ground that name in our conversation.' };
    const anchored = /\b(?:fantasy|espn|basketball|nba|league|roster|matchup)\b/i.test(message)
        || recentContext(history).some(turn => /\b(?:fantasy|espn|basketball|nba|roster|league|matchup)\b/i.test(turn.content));
    if (result.kind === 'read' && !anchored) result = { kind: 'clarify', actions: [] };
    if (result.actions.includes('forecast') && parameters?.window==='next') result={kind:'unsupported',actions:[]};
    if (result.actions.includes('forecast') && /\b(?:tomorrow|today|tonight|daily|single.day)\b/i.test(message))
        return { kind: 'unsupported', actions: [], reply: 'That was routed as a weekly forecast, but you asked about a day. I need the daily forecast view with the intended date to answer accurately.' };
    if (result.kind === 'clarify') return { ...result, reply: 'Do you mean your fantasy basketball team or the whole fantasy league, and which information would you like me to check?' };
    if (result.kind === 'unsupported') return { ...result, reply: 'I can read league data and calculate weekly lineup, matchup, waiver and trade scenarios. Automatic knowledge updates are supported, but I cannot submit roster changes or trades or provide that other view through this integration.' };
    const actions = [...new Set(result.actions)].filter(action => !result.actions.includes('overview')
        || !['roster', 'standings', 'matchup', 'played_games'].includes(action));
    return { kind: 'read', actions, ...(parameters && Object.keys(parameters).length ? {parameters} : {}) };
}
module.exports = { resolve, interpret, explicitAction, explicitRequest, shouldInterpret, shouldReviewChat, recentContext };
