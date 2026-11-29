import json
import unittest
from types import SimpleNamespace as NS
from unittest.mock import patch
from acquisition import free_agents, transactions


class AcquisitionTests(unittest.TestCase):
    def test_pages_are_bounded_deduplicated_and_owned_players_excluded(self):
        offsets = []
        def get(**kwargs):
            options = json.loads(kwargs['headers']['x-fantasy-filter'])['players']
            offsets.append(options['offset'])
            return {'players': [{'id': n} for n in range(options['offset'], min(123, options['offset'] + options['limit']))]}
        league = NS(year=2027, current_week=5, espn_request=NS(league_get=get))
        with patch('acquisition.Player', lambda entry, year: NS(playerId=entry['id'])):
            rows, state = free_agents(league, lambda p, entry: {'playerId': p.playerId}, {0})
        self.assertEqual(offsets, [0, 100])
        self.assertEqual(len(rows), 122)
        self.assertTrue(state['complete'])
        self.assertNotIn(0, [row['playerId'] for row in rows])

    def test_repeated_page_does_not_claim_complete_pool(self):
        league = NS(year=2027, current_week=5, espn_request=NS(league_get=lambda **kwargs: {'players': [{'id': n} for n in range(100)]}))
        with patch('acquisition.Player', lambda entry, year: NS(playerId=entry['id'])):
            rows, state = free_agents(league, lambda p, entry: {'playerId': p.playerId}, set())
        self.assertEqual(len(rows), 100)
        self.assertFalse(state['complete'])
        self.assertEqual(state['reason'], 'overlapping_pages_or_changing_pool')

    def test_activity_ids_stable_and_no_account_or_message_text_retained(self):
        topic = {'id': 'topic', 'date': 1793660400000, 'messages': [
            {'id': 'a', 'messageTypeId': 178, 'targetId': 42, 'to': 7, 'from': 'private-owner', 'text': 'private message'},
            {'id': 'b', 'messageTypeId': 244, 'targetId': 43, 'from': 7, 'to': 8},
            {'id': 'c', 'messageTypeId': 239, 'targetId': 44, 'for': 8}]}
        league = NS(teams=[NS(team_id=7, team_name='Own'), NS(team_id=8, team_name='Other')], player_map={42: 'Player'},
            espn_request=NS(league_get=lambda **kwargs: {'topics': [topic, topic]}))
        rows, state = transactions(league)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows, transactions(league)[0])
        self.assertEqual(rows[0]['toTeamId'], 7)
        self.assertEqual(rows[1]['fromTeamId'], 7)
        self.assertEqual(rows[1]['toTeamId'], 8)
        self.assertEqual(rows[2]['fromTeamId'], 8)
        self.assertNotIn('private', json.dumps(rows))
        self.assertFalse(state['completeHistory'])


if __name__ == '__main__':
    unittest.main()
