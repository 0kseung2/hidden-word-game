"""
End-to-end tests for SimilarityEngine, Solo Kkomantle API,
Hidden Word 1v1 WebSocket (including 95% cutoff & secret isolation),
and Versus Race 1v1 WebSocket.
"""
from __future__ import annotations

import time
from fastapi.testclient import TestClient

from app.main import app


def test_health_and_similarity_speed():
    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        data = r.json()
        assert data["status"] == "ok"
        assert data["vocab_size"] > 25000
        assert data["answer_candidates"] >= 2500

        # Check word validation
        assert client.get("/api/words/check", params={"word": "고양이"}).json()["valid"] is True
        assert client.get("/api/words/check", params={"word": "없는단어xyz"}).json()["valid"] is False


def test_solo_daily_custom_and_guess():
    with TestClient(app) as client:
        daily = client.get("/api/solo/daily").json()
        assert "puzzle_token" in daily
        assert daily["top1_score"] >= 95.0

        # Create a custom challenge for "고양이"
        c = client.post("/api/solo/custom", json={"word": "고양이", "creator": "테스터"}).json()
        token = c["puzzle_token"]

        loaded = client.get(f"/api/solo/custom/{token}").json()
        assert loaded["creator"] == "테스터"

        # Guess close neighbor "강아지" vs distant word "민주주의"
        t0 = time.perf_counter()
        g_close = client.post("/api/solo/guess", json={"puzzle_token": token, "word": "강아지"}).json()
        elapsed_ms = (time.perf_counter() - t0) * 1000
        g_far = client.post("/api/solo/guess", json={"puzzle_token": token, "word": "민주주의"}).json()
        print(f"\n[Speed] guess took {elapsed_ms:.1f}ms | 강아지={g_close['score']}% (rank {g_close['rank']}) | 민주주의={g_far['score']}%")
        assert g_close["score"] > 90.0
        assert g_close["score"] > g_far["score"] + 30.0
        assert g_close["is_correct"] is False

        # Hint endpoint
        hint = client.post(
            "/api/solo/hint",
            json={"puzzle_token": token, "best_rank": g_close["rank"], "guessed_words": ["강아지"]},
        ).json()
        assert hint["word"] != "고양이"
        assert hint["word"] != "강아지"

        # Exact match
        g_win = client.post("/api/solo/guess", json={"puzzle_token": token, "word": "고양이"}).json()
        assert g_win["is_correct"] is True
        assert g_win["score"] == 100.0
        assert g_win["answer"] == "고양이"
        assert len(g_win["top_neighbors"]) == 15


def test_hidden_word_1v1_full_flow_and_95_rule():
    with TestClient(app) as client:
        # Create room with free selection & 1 round (2 turns)
        res = client.post(
            "/api/rooms",
            json={
                "player_id": "p1_host",
                "nickname": "철수",
                "config": {
                    "mode": "hidden_word",
                    "total_rounds": 1,
                    "selection_mode": "free",
                    "threshold_95": True,
                },
            },
        )
        assert res.status_code == 200
        code = res.json()["room_code"]

        with client.websocket_connect(f"/ws/rooms/{code}?player_id=p1_host&nickname=철수") as ws1:
            s1 = ws1.receive_json()
            assert s1["status"] == "waiting"

            with client.websocket_connect(f"/ws/rooms/{code}?player_id=p2_guest&nickname=영희") as ws2:
                # Both receive updated lobby state
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert len(s1["players"]) == 2
                assert len(s2["players"]) == 2

                # Host starts game
                ws1.send_json({"action": "start_game"})
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert s1["status"] == "playing"
                assert s1["hidden_word_turn"]["phase"] == "selecting"
                assert s1["hidden_word_turn"]["role"] == "setter"
                assert s2["hidden_word_turn"]["role"] == "guesser"

                # Setter selects "고양이"
                ws1.send_json({"action": "hw_select_word", "word": "고양이"})
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert s1["hidden_word_turn"]["phase"] == "hinting"
                # Secret isolation: setter sees hidden_word, guesser MUST NOT see it!
                assert s1["hidden_word_turn"]["hidden_word"] == "고양이"
                assert s2["hidden_word_turn"]["hidden_word"] is None

                # Forbidden hint check (contains target)
                ws1.send_json({"action": "hw_submit_hint", "word": "길고양이"})
                err = ws1.receive_json()
                assert err["type"] == "error"

                # Submit a medium hint first ("우유")
                ws1.send_json({"action": "hw_submit_hint", "word": "우유"})
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert len(s2["hidden_word_turn"]["hints"]) == 1
                assert s2["hidden_word_turn"]["phase"] == "hinting"

                # Submit 95%+ hint ("강아지") -> should immediately trigger guessing phase!
                ws1.send_json({"action": "hw_submit_hint", "word": "강아지"})
                # Expect toast + state
                msg1_a, msg1_b = ws1.receive_json(), ws1.receive_json()
                msg2_a, msg2_b = ws2.receive_json(), ws2.receive_json()
                s1 = msg1_b if msg1_b["type"] == "state" else msg1_a
                s2 = msg2_b if msg2_b["type"] == "state" else msg2_a
                assert s2["hidden_word_turn"]["phase"] == "guessing"
                assert s2["hidden_word_turn"]["ended_by_95"] is True
                assert s2["hidden_word_turn"]["hidden_word"] is None

                # Guesser misses 1st attempt, gets 2nd attempt right -> Guesser +3, Setter +1
                ws2.send_json({"action": "hw_submit_guess", "word": "강아지"})
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert len(s2["hidden_word_turn"]["guesses"]) == 1
                assert s2["hidden_word_turn"]["phase"] == "guessing"

                ws2.send_json({"action": "hw_submit_guess", "word": "고양이"})
                s1 = ws1.receive_json()
                s2 = ws2.receive_json()
                assert s2["hidden_word_turn"]["phase"] == "turn_result"
                assert s2["hidden_word_turn"]["outcome"] == "guessed"
                assert s2["hidden_word_turn"]["hidden_word"] == "고양이"
                assert s2["hidden_word_turn"]["guesser_points"] == 3
                assert s2["hidden_word_turn"]["setter_points"] == 1


def test_versus_race_1v1_flow():
    with TestClient(app) as client:
        res = client.post(
            "/api/rooms",
            json={
                "player_id": "r1_host",
                "nickname": "민수",
                "config": {
                    "mode": "versus_race",
                    "word_source": "cross",
                    "selection_mode": "free",
                },
            },
        )
        code = res.json()["room_code"]

        with client.websocket_connect(f"/ws/rooms/{code}?player_id=r1_host&nickname=민수") as ws1:
            ws1.receive_json()
            with client.websocket_connect(f"/ws/rooms/{code}?player_id=r2_guest&nickname=지연") as ws2:
                ws1.receive_json()
                ws2.receive_json()

                ws1.send_json({"action": "start_game"})
                s1, s2 = ws1.receive_json(), ws2.receive_json()
                assert s1["race"]["phase"] == "selecting"

                # P1 sets "바다" for P2, P2 sets "커피" for P1
                ws1.send_json({"action": "race_set_word", "word": "바다"})
                ws1.receive_json()
                ws2.receive_json()

                ws2.send_json({"action": "race_set_word", "word": "커피"})
                # Expect toast + state
                a1, b1 = ws1.receive_json(), ws1.receive_json()
                a2, b2 = ws2.receive_json(), ws2.receive_json()
                s1 = b1 if b1["type"] == "state" else a1
                assert s1["race"]["phase"] == "racing"

                # P1 guesses "카페" -> P2 sees P1's progress score, NOT the word itself
                ws1.send_json({"action": "race_guess", "word": "카페"})
                s1, s2 = ws1.receive_json(), ws2.receive_json()
                assert s1["race"]["my_guesses"][0]["word"] == "카페"
                assert s2["race"]["opponent_progress"]["attempts"] == 1
                assert s2["race"]["opponent_progress"]["best_score"] >= 95.0
                assert len(s2["race"]["my_guesses"]) == 0

                # P1 solves "커피" -> P1 wins!
                ws1.send_json({"action": "race_guess", "word": "커피"})
                s1, s2 = ws1.receive_json(), ws2.receive_json()
                assert s1["status"] == "finished"
                assert s1["race"]["winner_id"] == "r1_host"
                assert s1["race"]["revealed_targets"]["r1_host"] == "커피"
                assert s1["race"]["revealed_targets"]["r2_guest"] == "바다"
