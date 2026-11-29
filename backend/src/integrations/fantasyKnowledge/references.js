const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function unique(items, name, label) {
    const key = normalize(name);
    const exact = items.filter(item => normalize(item.name) === key);
    const matches = exact.length ? exact : items.filter(item => normalize(item.name).endsWith(` ${key}`));
    if (!key || matches.length !== 1) throw new Error(matches.length
        ? `Which ${label} do you mean by “${name}”: ${matches.map(item => item.name).join(', ')}?`
        : `I couldn't match “${name}” to a known ${label}. Please give the full name.`);
    return matches[0];
}
function players(snapshot, names = []) {
    const pool = new Map([...snapshot.teams.flatMap(team => team.roster), ...(snapshot.freeAgents || [])].map(player => [player.playerId, player]));
    return [...new Map(names.map(name => { const player = unique([...pool.values()], name, 'player'); return [player.playerId, player]; })).values()];
}
function teams(snapshot, reference = 'mine', ownId = snapshot.team?.team_id) {
    if (reference === 'league') return snapshot.teams;
    let id = ownId;
    if (reference === 'opponent') {
        const match = snapshot.matchups.find(match => match.homeId === ownId || match.awayId === ownId);
        id = match && (match.homeId === ownId ? match.awayId : match.homeId);
    } else if (reference !== 'mine') return [unique(snapshot.teams.map(team => ({ ...team, name: team.team_name })), reference, 'fantasy team')];
    const team = snapshot.teams.find(team => team.team_id === id);
    if (!team) throw new Error('The requested fantasy team is not identified in this snapshot.');
    return [team];
}
module.exports = { normalize, players, teams };
