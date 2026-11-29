const integration = require('../../integrations/espnFantasy');

// Explicit commands are deterministic; conversational intent is resolved with history.
const parseRequest = require('../../integrations/espnFantasyIntent').explicitAction;

module.exports = {
    espnFantasy: {
        execute: integration.execute,
        intentSchema: {
            name: 'espnFantasy', domain: 'FANTASY_BASKETBALL',
            description: 'Read ESPN fantasy basketball data, verified league settings, stored knowledge, observed history, sync_status, or manually sync knowledge. played_games provides actual active player-games for every team, season/current/previous week. Deterministic snapshot, league_analysis, optimize_lineup, forecast, waiver_scout, trade_scout, evaluate_trade calculations remain available. Overview includes played_games. Optional parameters JSON has window current/next and give/receive player-name arrays for trade evaluation. projection_history compares forecasts recomputed from saved inputs and optionally takes day. transactions, history, roster_history, schedule and daily_forecast also accept team mine/opponent/league or a team name, players name array, and day today/tomorrow/yesterday/recent/last7days or an explicit ISO date. Historical rosters and daily forecasts need a day. Do not combine day and window. history is inferred snapshot changes; transactions queries separate ESPN-reported activity using source occurrence times. Projections are scenarios; no roster changes or transaction submissions. Credentials are local, never tool arguments.',
            triggers: ['fantasy basketball', 'fantasy nba', 'espn fantasy'],
            requiredEntities: [], matchesRequest: message => parseRequest(message) !== null,
            extractParams: message => {
                const request=require('../../integrations/espnFantasyIntent').explicitRequest(message);
                return request?.parameters ? [request.actions[0],JSON.stringify(request.parameters)] : [request?.actions[0] || 'overview'];
            },
            examples: ['Fantasy NBA: overview', 'Show my fantasy basketball roster', 'ESPN: standings']
        }
    },
};
// Kept separate from enumerable tool exports.
Object.defineProperty(module.exports, 'parseRequest', { value: parseRequest });
