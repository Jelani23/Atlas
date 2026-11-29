function relevant(text, history = []) {
    if (/\b(?:football|baseball|hockey|work team|project team|soccer)\b/i.test(text)) return false;
    if (/\b(?:fantasy|espn|roster|waivers|lineup|league|matchup)\b/i.test(text)) return true;
    if (/\b(?:who(?:'s| is).*on my team|my team(?:'s)? (?:players|members)|which (?:players|team) (?:do i have|is mine))\b/i.test(text)) return true;
    return /^(?:and |but |so |okay[, ]+|ok[, ]+)?(?:what about|what could|how recently|have you checked|can i|are we|did anything|who(?:'s| is| has)|how about|why|which|do you think|give me|tell me|what changed|what are their)\b/i.test(text.trim())
        && history.slice(-6).some(turn => /\b(?:fantasy|espn|roster|matchup)\b/i.test(turn.content || ''))
        && !/\b(?:music|wordle|screen|monitor|code|weather|song)\b/i.test(text);
}
function select(snapshot, text, history = [], events = [], configuredTeamId = snapshot.team?.team_id) {
    const rules = /\b(?:rules?|scoring|settings|lock\w*|waiver|deadline|starters|daily)\b/i.test(text);
    const eventQuery = /\b(?:changed|changes|picked up|dropped|acquired|transaction|yesterday|earlier|history)\b/i.test(text);
    const scheduleQuery = /\b(?:schedule|games|week|tomorrow|today|friday|monday)\b/i.test(text);
    const ownId = configuredTeamId;
    const ownTeam = snapshot.teams.find(team => team.team_id === ownId);
    if (!ownTeam) throw new Error('Configured fantasy team is missing from this snapshot');
    const matchup = snapshot.matchups.find(match => match.homeId === ownId || match.awayId === ownId);
    const opponentId = matchup && (matchup.homeId === ownId ? matchup.awayId : matchup.homeId);
    const referenceText = [text, ...history.slice(-4).map(turn => turn.content || '')].join(' ').toLowerCase();
    const compact = player => ({ playerId: player.playerId, name: player.name, slot: player.lineupSlot,
        injuryStatus: player.injuryStatus,
        ...((player.injured || (player.injuryStatus && !['ACTIVE', 'NORMAL', 'HEALTHY'].includes(player.injuryStatus))) ? {
            estimatedReturnDate: player.expectedReturnDate, returnTimetableUnconfirmed: player.returnTimetableUnconfirmed,
            injuryUpdatedAt: player.injuryUpdatedAt, injuryDetailsRetainedFrom: player.injuryDetailsRetainedFrom } : {}),
        observedAverage: player.observedAverage, projectedAverage: player.projectedAverage,
        proTeamId: player.proTeamId, lineupLocked: player.lineupLocked, rosterLocked: player.rosterLocked });
    const named = snapshot.teams.flatMap(team => team.roster.filter(player => referenceText.includes(player.name.toLowerCase()))
        .map(player => ({ ...compact(player), fantasyTeamId: team.team_id, fantasyTeamName: team.team_name }))).slice(0, 8);
    const opponent = snapshot.teams.find(team => team.team_id === opponentId);
    const compare = /\b(?:opponent|rival|matchup|against|compar|winning|win|lose|both|their|favor|swing)\w*\b/i.test(text);
    const selectedTeams = [ownTeam, ...(compare && opponent ? [opponent] : [])];
    const result = { leagueId: snapshot.leagueId, season: snapshot.season, leagueName: snapshot.leagueName,
        source: snapshot.source, observedAt: snapshot.fetchedAt, selectedTeamId: ownId, matchupPeriod: snapshot.matchupPeriod,
        sourceChecks: Object.fromEntries(Object.entries(snapshot.acquisition || {}).map(([key, value]) => [key,
            { status: value.status, checkedAt: value.checkedAt, reused: value.reused, complete: value.complete }])),
        userTeam: { teamId: ownId, name: ownTeam.team_name, relationship: 'The user owns/manages this fantasy team. My team means this team.' },
        opponentTeam: opponent ? { teamId: opponent.team_id, name: opponent.team_name, relationship: 'Current opponent, NOT the user’s team.' } : null,
        scoringType: snapshot.scoringType, currentMatchup: matchup,
        teams: selectedTeams.map(team => ({ teamId: team.team_id, name: team.team_name, relationship: team.team_id === ownId ? 'user_team' : 'opponent', wins: team.wins, losses: team.losses,
            standing: team.standing, ...(!rules ? { roster: team.roster.map(player => ({ name: player.name, slot: player.lineupSlot, injuryStatus: player.injuryStatus,
                observedAverage: player.observedAverage, projectedAverage: player.projectedAverage,
                ...((player.injured || (player.injuryStatus && !['ACTIVE', 'NORMAL', 'HEALTHY'].includes(player.injuryStatus)))
                    ? { estimatedReturnDate: player.expectedReturnDate, returnTimetableUnconfirmed: player.returnTimetableUnconfirmed } : {}) })) } : {}) })), referencedPlayers: named,
        limitations: ['Player ownership is fantasy team identity, separate from NBA team identity.',
            'Healthy or active players do not need return dates; missing dates are not injury concerns. Expected injury return dates are estimates, not clearance. Empty history means no recorded observations, not no real-world activity.',
            'Available-player sample is bounded; absence from it does not prove a player is owned.'] };
    if (rules) {
        // Matchup calendars contain hundreds of entries and do not explain lineup locks.
        const settings = snapshot.settings || {};
        result.settings = { rosterSettings: settings.rosterSettings,
            acquisitionSettings: settings.acquisitionSettings, tradeSettings: settings.tradeSettings };
        result.scoringRules = snapshot.scoringRules;
        result.lineupLockGuidance = settings.rosterSettings?.lineupLocktimeType === 'FIRSTGAME_WEEKLY'
            ? require('../../response/fantasyFacts').lineupRule('FIRSTGAME_WEEKLY')
            : 'Use the verified lineupLocktimeType; if its meaning is unknown, say so. Do not substitute generic ESPN rules.';
    }
    if (/\b(?:can you|access|capabilit|available|support)\b/i.test(text)) result.capabilities = require('./capabilities').inventory(snapshot);
    if (eventQuery) {
        result.events = events.slice(0, 30).map(entry => {
            const event = entry.record || entry;
            return { kind: event.kind, entity: event.entity, intervalStart: event.intervalStart, detectedAt: event.detectedAt,
                beforeName: event.before?.name || event.before?.teamName,
                afterName: event.after?.name || event.after?.teamName };
        });
        result.eventCoverage = 'Most recent 30 observed events only. Filter to the requested team and detection interval; exact transaction times and complete historical coverage are not established.';
    }
    if (scheduleQuery) {
        try {
            const math = require('../espnFantasyAnalysis');
            const window = math.windowFor(snapshot, /next week/i.test(text) ? 'next' : 'current');
            const games = snapshot.games.filter(game => Number.isFinite(game.startAt) && window.dates.has(math.day(game.startAt)));
            result.scheduleWindow = { start: window.start, end: window.end, period: window.period };
            result.scheduledPlayerGames = snapshot.teams.map(team => ({ teamId: team.team_id, name: team.team_name,
                allRosterGames: team.roster.reduce((sum, player) => sum + games.filter(game => game.home === player.proTeamId || game.away === player.proTeamId).length, 0),
                note: 'Scheduled roster appearances include bench and IR; not confirmed active starts or participation.' }));
            result.referencedPlayerSchedules = named.map(player => ({ playerId: player.playerId, name: player.name,
                games: games.filter(game => game.home === player.proTeamId || game.away === player.proTeamId).map(game => ({ id: game.id, startAt: game.startAt, completed: game.completed, startTimeTBD: game.startTimeTBD })) }));
        } catch { result.scheduleWarning = 'The period calendar could not be validated; do not infer a game count.'; }
    }
    return result;
}
module.exports = { relevant, select };
