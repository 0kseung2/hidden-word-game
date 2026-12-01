#!/usr/bin/env python3
"""
Build a clean Korean general noun (NNG) vocabulary for the
Hidden Word & Kkomantle similarity game.

Outputs:
  - data/vocab.json: list of {word, id, is_answer_candidate, rank}
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

import wordfreq
from kiwipiepy import Kiwi

# Abstract / grammatical / awkward words to exclude from answer candidates
# (still allowed as user guesses/hints, just not picked as secret target words)
ANSWER_EXCLUDE = {
    "경우", "정도", "이상", "이하", "다음", "이전", "이후", "가능", "필요", "사실",
    "자신", "그중", "때문", "동안", "사이", "가운데", "전체", "부분", "일부", "대부분",
    "모두", "각각", "서로", "직접", "관련", "대해", "통해", "위해", "따라", "함께",
    "가지", "여러", "모든", "어떤", "무슨", "어느", "아무", "누구", "무엇", "어디",
    "언제", "얼마", "매우", "아주", "정말", "진짜", "거의", "이미", "벌써", "아직",
    "다시", "계속", "항상", "자주", "가끔", "전혀", "별로", "조금", "많이", "가장",
    "제일", "더욱", "비롯", "중심", "기준", "상태", "상황", "과정", "결과", "원인",
    "이유", "목적", "방법", "방식", "형태", "구조", "내용", "의미", "가치", "역할",
    "기능", "성격", "특징", "특성", "종류", "분야", "영역", "범위", "수준", "단계",
    "측면", "차원", "관점", "입장", "태도", "방향", "추세", "경향", "현상", "사태",
    "여부", "유무", "존재", "발생", "진행", "변화", "증가", "감소", "확대", "축소",
    "향상", "개선", "유지", "강화", "약화", "해결", "극복", "달성", "실현", "적용",
    "활용", "이용", "사용", "처리", "관리", "운영", "추진", "시행", "실시", "제공",
    "지원", "확보", "구축", "형성", "구성", "포함", "제외", "구분", "분류", "비교",
    "분석", "평가", "판단", "결정", "선택", "확인", "점검", "검토", "조사", "연구",
    "개발", "제작", "생산", "공급", "소비", "유통", "판매", "구매", "지급", "부담",
    "자체", "당시", "현재", "최근", "앞으로", "지금", "오늘", "어제", "내일",
    "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열",
    "올해", "작년", "내년", "이번", "저번", "다음번", "지난", "올해", "연간",
    "개월", "시간", "분간", "초간", "명", "개", "번", "차", "회", "위",
    "여자", "남자", "사람", "인간", "국민", "시민", "주민", "회원", "대상",
    "문제", "이슈", "과제", "사항", "내용", "항목", "요소", "요인", "조건",
    "시작", "끝", "마무리", "완료", "종료", "중단", "취소", "연기", "지연",
    "반면", "한편", "다만", "또한", "그리고", "그러나", "하지만", "따라서",
    "상위", "하위", "초기", "중기", "후기", "말기", "전반", "후반", "초반", "중반",
    "내부", "외부", "국내", "국외", "해외", "전국", "지역", "지방", "중앙",
    "이치", "조처", "규명", "실행", "전원", "산하", "동포",
    "이제", "자기", "처음", "중요", "최고", "인지", "고유", "독특", "적합", "특이",
    "실질", "사이트", "활동", "참여", "준비", "감사", "대표", "일반인", "공중", "변형",
    "개방", "추구", "당선", "휴대", "순환", "자문", "수지",
}

# Common everyday modern/fun nouns to guarantee inclusion in both vocab & answers
EXTRA_FUN_NOUNS = [
    "스마트폰", "아메리카노", "에스프레소", "라떼", "카푸치노", "크루아상", "마카롱",
    "티라미수", "떡볶이", "김치찌개", "삼겹살", "치킨", "피자", "햄버거", "파스타",
    "초밥", "라멘", "짜장면", "짬뽕", "탕수육", "비빔밥", "냉면", "삼계탕", "불고기",
    "칼국수", "김밥", "순대", "붕어빵", "호떡", "빙수", "아이스크림", "초콜릿",
    "케이크", "도넛", "샌드위치", "샐러드", "스테이크", "와인", "위스키", "칵테일",
    "소주", "맥주", "막걸리", "콜라", "사이다", "녹차", "홍차", "밀크티",
    "노트북", "태블릿", "이어폰", "헤드폰", "키보드", "마우스", "모니터", "충전기",
    "보조배터리", "인공지능", "알고리즘", "데이터베이스", "클라우드", "블록체인",
    "메타버스", "프로그래밍", "코더", "해커", "로봇", "드론", "자율주행", "전기차",
    "지하철", "버스", "택시", "기차", "비행기", "헬리콥터", "잠수함", "우주선",
    "로켓", "인공위성", "망원경", "현미경", "나침반", "모래시계", "손목시계",
    "다이아몬드", "에메랄드", "루비", "사파이어", "진주", "목걸이", "반지", "귀걸이",
    "선글라스", "우산", "양산", "백팩", "캐리어", "지갑", "여권", "비자",
    "캠핑", "등산", "서핑", "스노보드", "스키", "스케이트", "수영", "다이빙",
    "요가", "필라테스", "헬스", "마라톤", "복싱", "태권도", "유도", "펜싱",
    "배드민턴", "테니스", "탁구", "골프", "볼링", "당구", "양궁", "사격",
    "축구", "야구", "농구", "배구", "체스", "바둑", "장기", "포커", "보드게임",
    "방탈출", "추리소설", "만화", "웹툰", "애니메이션", "뮤지컬", "오페라", "발레",
    "콘서트", "페스티벌", "전시회", "박물관", "미술관", "도서관", "영화관", "놀이공원",
    "아쿠아리움", "동물원", "식물원", "천문대", "온천", "사우나", "카페", "베이커리",
    "편의점", "마트", "백화점", "시장", "약국", "병원", "치과", "한의원",
    "경찰서", "소방서", "우체국", "은행", "법원", "국회", "대사관", "공항",
    "펭귄", "돌고래", "고래", "상어", "문어", "오징어", "해파리", "거북이", "악어",
    "코끼리", "기린", "얼룩말", "하마", "코뿔소", "사자", "호랑이", "표범", "치타",
    "늑대", "여우", "판다", "코알라", "캥거루", "다람쥐", "고슴도치", "수달", "미어캣",
    "독수리", "올빼미", "부엉이", "앵무새", "플라밍고", "공작", "백조", "갈매기",
    "나비", "잠자리", "무당벌레", "반딧불이", "꿀벌", "개미", "거미", "전갈",
    "벚꽃", "장미", "해바라기", "튤립", "백합", "국화", "민들레", "선인장", "대나무",
    "소나무", "은행나무", "단풍나무", "야자수", "버섯", "이끼", "산호",
    "오로라", "무지개", "번개", "천둥", "태풍", "토네이도", "쓰나미", "지진", "화산",
    "빙하", "사막", "오아시스", "정글", "협곡", "폭포", "동굴", "온실", "등대",
    "피라미드", "스핑크스", "콜로세움", "성당", "궁전", "성곽", "교량", "터널",
    "바이올린", "피아노", "기타", "드럼", "첼로", "플루트", "트럼펫", "하프", "오르간",
    "가야금", "거문고", "대금", "해금", "사물놀이", "오케스트라", "합창단",
    "마술사", "탐정", "해적", "닌자", "기사", "마법사", "용사", "우주비행사", "소방관",
    "경찰관", "의사", "간호사", "변호사", "판사", "검사", "건축가", "요리사", "바리스타",
    "사진작가", "영화감독", "작곡가", "소설가", "시인", "화가", "조각가", "디자이너",
    "유령", "뱀파이어", "늑대인간", "좀비", "외계인", "인어", "유니콘", "드래곤", "요정",
]

# Single-character core nouns that players naturally type
MAX_ONE_CHAR_NOUNS = 450
MAX_MULTI_CHAR_NOUNS = 27000
TARGET_ANSWER_COUNT = 3000


def main() -> None:
    out_dir = Path("/home/okys515/hidden-word-game/data")
    out_dir.mkdir(parents=True, exist_ok=True)

    print("Loading wordfreq Korean dictionary...")
    wf = wordfreq.get_frequency_dict("ko")

    print("Initializing Kiwi morphological analyzer...")
    kiwi = Kiwi()

    one_char: list[tuple[str, int, float]] = []
    multi_char: list[tuple[str, int, float]] = []
    seen: set[str] = set()

    idx = 0
    while True:
        try:
            tok = kiwi.morpheme(idx)
        except Exception:
            break
        idx += 1

        if tok.tag != "NNG":
            continue
        w = tok.form
        if w in seen:
            continue

        if re.fullmatch(r"[가-힣]{1}", w):
            seen.add(w)
            one_char.append((w, idx, wf.get(w, 0.0)))
        elif re.fullmatch(r"[가-힣]{2,5}", w):
            seen.add(w)
            multi_char.append((w, idx, wf.get(w, 0.0)))

    print(f"Found {len(one_char)} 1-char NNG, {len(multi_char)} 2-5 char NNG in Kiwi")

    # Select top 1-char nouns (both Kiwi rank & wordfreq presence)
    selected_one = [
        (w, r, f) for (w, r, f) in one_char if f > 0
    ][:MAX_ONE_CHAR_NOUNS]

    # Select top 2-5 char nouns: top N by Kiwi frequency + all Kiwi NNG present in wordfreq
    top_multi = multi_char[:MAX_MULTI_CHAR_NOUNS]
    top_multi_set = {w for w, _, _ in top_multi}
    extra_wf_multi = [
        (w, r, f) for (w, r, f) in multi_char[MAX_MULTI_CHAR_NOUNS:] if f > 0
    ]
    selected_multi = top_multi + extra_wf_multi

    # Also add high-frequency compound nouns from wordfreq that Kiwi tokenizes as pure NNG sequence
    existing_words = {w for w, _, _ in selected_one} | {w for w, _, _ in selected_multi}
    wf_sorted = sorted(wf.items(), key=lambda x: x[1], reverse=True)
    added_compounds = []
    for w, freq in wf_sorted:
        if w in existing_words:
            continue
        if not re.fullmatch(r"[가-힣]{2,5}", w):
            continue
        if freq < 1e-6:
            break
        tokens = kiwi.tokenize(w)
        if tokens and all(t.tag == "NNG" for t in tokens) and len(tokens) <= 2:
            existing_words.add(w)
            added_compounds.append((w, 999999, freq))
        if len(added_compounds) >= 3500:
            break

    print(f"Added {len(added_compounds)} high-frequency compound NNGs from wordfreq")

    # Ensure EXTRA_FUN_NOUNS are included
    forced_extra = []
    for w in EXTRA_FUN_NOUNS:
        if w not in existing_words and re.fullmatch(r"[가-힣]{2,6}", w):
            existing_words.add(w)
            forced_extra.append((w, 500, max(wf.get(w, 0.0), 1e-5)))

    # Merge all vocab entries
    all_entries: list[dict] = []
    extra_fun_set = set(EXTRA_FUN_NOUNS)

    # First collect answer candidates with quality filter
    answer_candidates: set[str] = set()
    # Always include our curated fun nouns
    for w in EXTRA_FUN_NOUNS:
        if w in existing_words and w not in ANSWER_EXCLUDE:
            answer_candidates.add(w)

    # Score multi-char nouns for answer suitability:
    # 2-4 chars, appears in wordfreq, high Kiwi rank, not in ANSWER_EXCLUDE
    for w, kiwi_rank, freq in selected_multi:
        if len(answer_candidates) >= TARGET_ANSWER_COUNT:
            break
        if w in ANSWER_EXCLUDE or w in answer_candidates:
            continue
        if not (2 <= len(w) <= 4):
            continue
        if freq < 4e-6:
            continue
        if kiwi_rank > 12000:
            continue
        # Exclude words ending in common verbal-noun / suffix patterns that feel awkward as targets
        if len(w) >= 3 and w.endswith(("하다", "되다", "스럽", "적", "화", "성", "률", "율", "량", "비", "료", "금", "청", "부", "과", "실", "팀")):
            continue
        answer_candidates.add(w)

    # Build final ordered list (sorted by combined popularity)
    combined = selected_multi + added_compounds + forced_extra + selected_one
    # Deduplicate while preserving best frequency
    dedup: dict[str, tuple[int, float]] = {}
    for w, kr, f in combined:
        if w not in dedup:
            dedup[w] = (kr, f)
        else:
            old_kr, old_f = dedup[w]
            dedup[w] = (min(old_kr, kr), max(old_f, f))

    # Sort primarily by wordfreq descending, then Kiwi rank ascending
    sorted_words = sorted(
        dedup.items(),
        key=lambda kv: (-kv[1][1], kv[1][0]),
    )

    for i, (w, (kr, f)) in enumerate(sorted_words):
        all_entries.append(
            {
                "id": i,
                "word": w,
                "is_answer_candidate": w in answer_candidates,
                "kiwi_rank": kr,
                "zipf": round(wordfreq.zipf_frequency(w, "ko") if False else (0.0 if f <= 0 else round(9.0 + __import__("math").log10(f), 3)), 3),
            }
        )

    out_path = out_dir / "vocab.json"
    with open(out_path, "w", encoding="utf-8") as fp:
        json.dump(all_entries, fp, ensure_ascii=False, separators=(",", ":"))

    ans_list = [e["word"] for e in all_entries if e["is_answer_candidate"]]
    print(f"Saved {len(all_entries)} vocab words ({len(ans_list)} answer candidates) -> {out_path}")
    print("Sample answer candidates (top 40):", ans_list[:40])
    print("Sample answer candidates (mid 40):", ans_list[1500:1540])
    print("Sample answer candidates (tail 40):", ans_list[-40:])


if __name__ == "__main__":
    main()
