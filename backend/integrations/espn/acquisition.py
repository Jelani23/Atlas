"""Bounded, read-only acquisition. Never persist communication text or account IDs."""
import datetime
import hashlib
import json
import os
from espn_api.basketball.player import Player


def stamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def bounded_env(name, default, low, high):
    try:
        return min(high, max(low, int(os.environ.get(name, default))))
    except ValueError:
        return default


def free_agents(league, normalize, owned):
    limit = bounded_env("ATLAS_FANTASY_PLAYER_LIMIT", 500, 50, 2000)
    page_size, offset, seen, rows = 100, 0, set(), []
    complete, reason = False, "configured_limit"
    # Compatibility with minimal injected clients; production uses league_get.
    if not hasattr(league, "espn_request"):
        rows = [normalize(p) for p in league.free_agents(size=limit) if p.playerId not in owned]
        return rows, {"status": "partial", "limit": limit, "complete": False, "reason": "legacy_client", "checkedAt": stamp()}
    while offset < limit:
        size = min(page_size, limit - offset)
        filters = {"players": {"filterStatus": {"value": ["FREEAGENT", "WAIVERS"]},
            "limit": size, "offset": offset,
            "sortPercOwned": {"sortPriority": 1, "sortAsc": False},
            "sortDraftRanks": {"sortPriority": 100, "sortAsc": True, "value": "STANDARD"}}}
        data = league.espn_request.league_get(params={"view": "kona_player_info", "scoringPeriodId": league.current_week},
            headers={"x-fantasy-filter": json.dumps(filters)})
        batch = data.get("players")
        if not isinstance(batch, list):
            raise ValueError("Invalid player page")
        duplicate = False
        for entry in batch:
            player = Player(entry, league.year)
            if not isinstance(player.playerId, int):
                raise ValueError("Invalid player identity")
            if player.playerId in seen:
                duplicate = True
                continue
            seen.add(player.playerId)
            if player.playerId not in owned:
                rows.append(normalize(player, {"playerPoolEntry": entry}))
        if duplicate:
            reason = "overlapping_pages_or_changing_pool"
            break
        if len(batch) < size:
            complete, reason = True, "end_of_results"
            break
        offset += len(batch)
    return rows, {"status": "success" if complete else "partial", "limit": limit, "complete": complete,
        "reason": reason, "returned": len(rows), "checkedAt": stamp(),
        "note": "Free agents and waivers at collection time; pagination is not an atomic snapshot."}


def transactions(league):
    teams = {team.team_id: team.team_name for team in league.teams}
    actions = {178: "added", 180: "waiver_added", 179: "dropped", 181: "dropped", 239: "dropped", 244: "traded"}
    limit = bounded_env("ATLAS_FANTASY_ACTIVITY_LIMIT", 100, 25, 250)
    seen, rows, exhausted = set(), [], False
    for offset in range(0, limit, 25):
        filters = {"topics": {"filterType": {"value": ["ACTIVITY_TRANSACTIONS"]}, "limit": min(25, limit-offset),
            "limitPerMessageSet": {"value": 25}, "offset": offset,
            "sortMessageDate": {"sortPriority": 1, "sortAsc": False}, "sortFor": {"sortPriority": 2, "sortAsc": False},
            "filterIncludeMessageTypeIds": {"value": list(actions)}}}
        data = league.espn_request.league_get(extend="/communication/", params={"view": "kona_league_communication"},
            headers={"x-fantasy-filter": json.dumps(filters)})
        topics = data.get("topics")
        if not isinstance(topics, list):
            raise ValueError("Invalid activity response")
        added = 0
        for topic in topics:
            for msg in topic.get("messages", []):
                kind, player_id = msg.get("messageTypeId"), msg.get("targetId")
                if kind not in actions:
                    continue
                if not isinstance(player_id, int) or not isinstance(topic.get("date"), (int, float)):
                    raise ValueError("Invalid activity identity/time")
                occurred = datetime.datetime.fromtimestamp(topic["date"] / 1000, datetime.timezone.utc).isoformat()
                from_id = msg.get("from") if kind == 244 else (msg.get("for") if kind == 239 else msg.get("to")) if actions[kind] == "dropped" else None
                to_id = msg.get("to") if actions[kind] != "dropped" else None
                from_id = from_id if from_id in teams else None
                to_id = to_id if to_id in teams else None
                identity = [topic.get("id"), msg.get("id"), occurred, kind, player_id, from_id, to_id]
                key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
                if key in seen:
                    continue
                seen.add(key)
                name = getattr(league, "player_map", {}).get(player_id)
                rows.append({"sourceId": key, "playerId": player_id, "name": name if isinstance(name, str) else f"ESPN player {player_id}",
                    "action": actions[kind], "occurredAt": occurred, "fromTeamId": from_id, "toTeamId": to_id,
                    "fromTeamName": teams.get(from_id), "toTeamName": teams.get(to_id)})
                added += 1
        if len(topics) < 25:
            exhausted = True
            break
        if not added:
            break
    return rows, {"status": "success", "checkedAt": stamp(), "limit": limit, "returned": len(rows),
        "exhaustedReturnedWindow": exhausted, "completeHistory": False,
        "note": "ESPN-reported activity; bounded recent feed, not a complete transaction archive."}
