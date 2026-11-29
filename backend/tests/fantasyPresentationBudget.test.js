const assert = require('node:assert/strict');
const time = require('../src/response/friendlyTime');
const { fitSections, fitMessages, messageCost, tokens } = require('../src/models/promptBudget');
const { buildRequestBody } = require('../src/models/providers/ollama');
const { select, relevant } = require('../src/integrations/fantasyKnowledge/context');
const snapshot = require('./fixtures/fantasySnapshot').snapshot();
assert.match(time.format('2026-11-27T20:05:33.410164+00:00', 'America/Chicago'), /November 27.*2:05 PM CST/);
assert.match(time.format('2026-07-27T20:05:33Z', 'America/Chicago'), /3:05 PM CDT/);
assert.equal(time.format(null), 'an unknown time');
assert.equal(time.format('invalid'), 'an unknown time');
assert.doesNotMatch(time.prose('Checked 2026-11-27T20:05:33.410164+00:00.'), /T20:|410164/);
const history = [{ content: 'Your fantasy matchup is Jitters against Rival.' }];
for (const text of ['What could swing it the other way?', 'Can I change my starters every day, or are we locked in for the week?', 'How recently did you check all of that?']) assert(relevant(text, history), text);
assert(!relevant('What music would you recommend?', history));
snapshot.settings.scheduleSettings.matchupPeriods = { huge: 'calendar'.repeat(10000) };
const rules = select(snapshot, 'Can I change my starters every day, or are we locked in for the week?');
assert.match(rules.lineupLockGuidance, /first game/);
assert.equal(rules.settings.scheduleSettings, undefined);
const matchup = select(snapshot, 'What could swing it the other way?');
assert.equal(matchup.teams.length, 2);
assert(!('estimatedReturnDate' in matchup.teams[0].roster[0]));
const events = select(snapshot, 'What changed?', [], [{ kind: 'settings_changed', before: snapshot.settings, after: snapshot.settings }]);
assert(JSON.stringify(events).length < 6000, 'Historical settings must not inflate the prompt');
const personality = require('../src/core/personalityEngine').getSystemPrompt('casual');
const policy = require('../src/response/responsePolicy').policy({ userInput: 'Who would you favor in my matchup?' });
// League-sized rosters, old verbose dialogue, and an enormous optional memory.
for (const team of snapshot.teams) team.roster = Array.from({ length: 13 }, (_, i) => ({ ...team.roster[0], name: `Player ${team.team_id}-${i}` }));
const evidence = JSON.stringify(select(snapshot, 'Who would you favor in my matchup?'));
const context = fitSections([personality, policy, evidence, 'old memory '.repeat(10000)], { required: [0, 1], priority: [2], maxTokens: 6000 });
assert(context.includes(evidence), 'Current verified evidence must survive optional memory eviction');
assert(!context.includes('old memory'));
const messages = [{ role: 'system', content: context }, { role: 'user', content: 'old question' },
    { role: 'assistant', content: 'old lengthy answer '.repeat(3000) }, { role: 'user', content: 'Who would you favor in my matchup, and why?' }];
const started = performance.now();
for (const stream of [false, true]) {
    const body = buildRequestBody(messages, { context: 8192, maxTokens: 4096 }, stream);
    assert.equal(body.messages[0].content, context);
    assert.equal(body.messages.at(-1).content, messages.at(-1).content);
    assert(body.messages.reduce((n, m) => n + messageCost(m), 0) + body.options.num_predict + 256 <= 8192);
    assert(body.options.num_predict >= 1024);
}
assert.equal(messages.length, 4, 'Budgeting must not mutate stored history');
assert.throws(() => fitMessages([{ role: 'user', content: 'huge '.repeat(20000) }]), { code: 'PROMPT_TOO_LARGE' });
const visual = { role: 'user', content: 'Describe this screen', images: ['unchanged-image'] };
assert.deepEqual(fitMessages([visual])[0], visual);
console.log(`Fantasy presentation/context checks passed; synthetic payload budget ${tokens(context)} estimated tokens; budgeting ${(performance.now() - started).toFixed(2)} ms (no model call).`);
