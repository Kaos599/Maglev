---
title: "토렌트 소스 검색하기"
description: "Maglev에서 켠 토렌트 소스를 검색하고, 크기나 시더 수로 정렬·필터링하며, 원하면 직접 운영하는 Jackett 또는 Prowlarr 서버를 연결하는 방법입니다."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Search</strong> 탭에 제목을 입력하세요. Maglev가 켜 둔 모든 소스에 물어보고 결과를 합칩니다.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="Search 탭: 이름 입력란, All·Movies·TV·Anime·Music 칩, Search 6 sources at once와 Add sources." width="540" height="1200" loading="lazy" />
</figure>

**Search** 탭은 **Settings → Search sources**에서 켠 토렌트 소스를 검색합니다.

## 검색과 필터

제목을 입력하고 검색하세요. 결과 위에는 찾은 수와 소스에 대한 한 줄이 표시됩니다.

- **Best match**(기본값)는 입력한 모든 단어가 들어 있는 결과를 먼저 보여 주고, 그다음 공유가 많은 순으로 보여 줍니다.
- **Most shared**는 시더 수로 정렬합니다.
- 크기 슬라이더는 너무 작거나 큰 결과를 숨기며, **Custom size**는 1.5 GB~4 GB처럼 정확한 범위를 지정합니다.
- **Hide torrents no one is sharing**은 시더가 0인 결과를 제거합니다.
- **Reset**은 기본 정렬을 되돌립니다.

결과를 누르면 파일 목록과 함께 **Add torrent**가 열리고, 메뉴를 이용하면 추가하지 않고 마그넷 링크를 복사하거나 공유할 수 있습니다.

## 소스

- **Show adult sources**는 켜기 전까지 성인 소스를 숨깁니다. 켜면 해당 결과가 **Adult** 칩 아래에 나타납니다. **Include adult results in All**은 이를 일반 결과에 섞습니다.
- **Warn about risky sources**는 나쁜 업로드로 알려진 소스의 결과에 표시를 붙입니다.
- 반복해서 실패하는 소스는 몇 분 동안 쉬며 검색을 느리게 하지 않습니다.
- **Clear robot-check passes**는 사이트가 기억한 “로봇이 아님” 확인을 잊습니다.
- Project Gutenberg의 무료 전자책과 LibriVox의 오디오북도 소스입니다. 토렌트가 아니라 일반 파일 다운로드로 열립니다.

## Jackett과 Prowlarr

직접 운영하는 인덱서가 있다면 **Settings → Search sources**에서 Torznab 주소를 추가하세요. 그 결과가 공개 결과 옆에 나타납니다.

## 소스는 스스로 업데이트됩니다

소스 목록은 서명되어 있으며 앱 업데이트 없이 갱신됩니다. **Settings → Updates → Search sources and trackers**에서 시각을 확인하거나 눌러서 지금 확인하세요.

## 검색 결과가 없는 이유는 무엇인가요?

검색 결과가 비는 대부분의 경우 원인은 소스, 필터, 검색어입니다. 꺼져 있거나 응답하지 않은 소스는 아무것도 돌려줄 수 없고, 크기·시더·소스 필터가 도착한 결과를 숨길 수도 있습니다. 결과 수 아래의 소스 줄을 읽어 본 뒤 필터를 풀거나 소스를 더 켜 보세요.

- 단어를 더 적고 짧게 입력해 보세요.
- 소스를 더 켜 보세요.
- 소스 줄을 확인하세요. 응답하지 않은 사이트는 이유와 함께 이름이 표시됩니다. 눌러서 어떤 소스가 왜 실패했는지 확인하세요(연결 없음, 시간 안에 응답 없음, 봇 확인, 빠른 확인 필요).
- 느린 사이트가 계속 시간 초과된다면 **Settings → Search sources**에서 **Wait for slow sources**를 늘리세요.
- 성인 결과는 **Show adult sources**를 켠 뒤 **Adult** 칩이나 **Include adult results in All**을 사용해야 합니다.
- **Sort and filter**에서 크기 범위와 소스 필터를 지우고 **Hide torrents no one is sharing**을 끄세요.
- **Trusted uploaders only**는 The Pirate Bay의 일반 업로드를 숨깁니다. **Settings → Search sources**에서 끄면 표시됩니다.
- 카테고리 칩(Movies, TV, Anime, Music)을 다루는 소스가 없다면 **All**을 고르세요.
