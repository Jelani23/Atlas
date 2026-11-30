const { format: friendlyTime } = require('./friendlyTime');

const { envelope } = require('./resultEnvelope');

const labels = { 0: 'Points scored', 1: 'Blocks', 2: 'Steals', 3: 'Assists', 6: 'Rebounds',

    11: 'Turnovers', 13: 'Field goals made', 14: 'Field-goal attempts', 15: 'Free throws made', 16: 'Free-throw attempts', 17: 'Three-pointers made' };

function explicitView(text) {

    const value = String(text).trim().replace(/[’]/g, "'").replace(/[?.!]+$/, '');

    if (/^(?:what are|show me|list|tell me) (?:my|our) (?:fantasy )?league'?s? scoring (?:rules|settings|weights)$/i.test(value)) return 'scoring';

    if (/^(?:remind me )?(?:who(?:'s| is) on|list (?:the players on|the roster for)|show me the roster for) my (?:fantasy(?: basketball)? )?(?:team|roster)$/i.test(value)) return 'roster';

    return null;

}

function fromSnapshot(snapshot, teamId, view, stale = false) {

    const team = snapshot.teams.find(team => team.team_id === teamId);

    if (!team) return envelope({ task: 'fantasyFacts', status: 'failure', display: 'I could not match your configured team to this snapshot. I won’t substitute another team.' });

    const stamp = `Checked ${friendlyTime(snapshot.fetchedAt)}.${stale ? ' This stored snapshot is stale.' : ''}`;

    let display;

    if (view === 'scoring') {

        const rules = snapshot.settings?.scoringSettings?.scoringItems;

        if (!Array.isArray(rules) || !rules.length || rules.some(rule => !Number.isFinite(rule.points)))

            return envelope({ task: 'fantasyFacts', status: 'failure', display: 'I don’t have a complete verified scoring configuration to report.' });

        display = `${snapshot.leagueName} uses ${snapshot.scoringType === 'H2H_POINTS' ? 'head-to-head points' : snapshot.scoringType}. The verified scoring is:\n`

            + rules.map(rule => `${labels[rule.statId] || `ESPN statistic ${rule.statId}`}: ${rule.points > 0 ? '+' : ''}${rule.points}`).join('\n');

    } else if (view === 'lineup') {

        display = lineupRule(snapshot.settings?.rosterSettings?.lineupLocktimeType);

    } else if (view === 'roster') {

        display = `Your team is ${team.team_name}. Your roster is ${team.roster.map(player => player.name

            + (player.injuryStatus && !['ACTIVE','NORMAL','HEALTHY'].includes(player.injuryStatus) ? ` (${player.injuryStatus.toLowerCase()})` : '')).join(', ')}.`;

    } else throw new Error('Unsupported factual view');

    return envelope({ task: 'fantasyFacts', status: 'success', data: { view, teamId, observedAt: snapshot.fetchedAt }, display: `${display}\n\n${stamp}` });

}

function syncMessage(result) {

    if (result.status === 'success') return `I refreshed the league snapshot. I checked ${result.teams} teams and recorded ${result.events} new ${result.events === 1 ? 'change' : 'changes'}. Checked ${friendlyTime(result.at)}.`
        + (result.incompleteSources?.length ? ` These sources could not refresh: ${result.incompleteSources.map(key => ({ freeAgents: 'player availability', transactions: 'transaction activity', injuries: 'injury details' })[key] || key).join(', ')}. Any last-known data was retained with its original check time.` : '');

    if (result.status === 'busy') return 'Another fantasy sync is already running. I haven’t started a duplicate refresh.';

    return 'I couldn’t refresh fantasy knowledge. The last verified snapshot has been preserved; the sync status has the error details.';

}

function lineupRule(type) {

    if (type === 'FIRSTGAME_WEEKLY') return 'Your league uses weekly lineup locks: starters lock at the first game of the scoring period, so you cannot swap them daily after that lock. The exact deadline depends on the period’s game schedule; this setting alone does not tell me whether your current lineup has already locked.';

    return 'I don’t have a verified interpretation of this league’s lineup-lock setting yet, so I won’t guess whether you can change starters daily or weekly.';

}

module.exports = { explicitView, fromSnapshot, syncMessage, lineupRule };

