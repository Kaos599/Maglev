---
title: "Maglev의 저장된 검색 워치"
description: "검색어를 Maglev의 Watch로 저장하고, 켠 소스에서 일치하는 새 사본이나 릴리즈가 나타나면 Android 알림을 받는 방법입니다. 알림 조건도 설명합니다."
sidebar:
  order: 13
---

**watch**는 검색을 저장해 두고 일정에 따라 다시 확인하므로, 직접 검색하지 않아도 새 릴리즈를 알 수 있습니다.

## 검색을 워치로 저장하기

1. **Search** 탭에서 제목을 검색합니다.
2. 결과 위의 **Watch**를 누릅니다.
3. Maglev가 **Watching "title"**로 확인하고 새 사본이 나타나면 알림을 보냅니다.

**Settings → Watches**에서도 워치를 확인할 수 있습니다. Maglev는 최대 20개 제목까지 감시하며, 자리를 만들려면 하나를 삭제하세요.

## 확인 방식 고르기

Settings의 각 워치에는:

- **Check every**: 확인 주기(화면에 제시된 선택지 중).
- **Use mobile data**: 끄면 Wi-Fi만 사용합니다.
- **Pause**와 **Resume**, 또는 알림을 멈추는 **Delete**.

첫 확인은 이미 있는 것만 기록하므로 예전 릴리즈로 알림하지 않습니다. “Last new”는 마지막으로 찾은 사본을, 없으면 “Nothing new yet”을 보여 줍니다. 확인은 조금 늦게 실행될 수 있고, Maglev를 강제 종료하면 일시정지됩니다.

## 위험한 소스

새 사본이 Search가 위험으로 표시한 소스에만 있으면 알림이 그 사실을 알리고 **Download** 대신 **Open**을 제공합니다. Watches의 **Download from risky sources**를 켜면 Download가 다시 나타나며, Search가 보여 주는 같은 경고가 붙습니다. Search의 경고가 꺼져 있으면 이 행은 먼저 **Warn about risky sources**를 켜라고 안내합니다.

## 아무것도 오지 않을 때

- 워치가 일시정지되지 않았고 모바일 데이터가 허용되는지 확인하세요.
- 더 짧은 검색어를 시도하세요. 방송 이름만으로도 전체 에피소드 제목보다 더 많이 찾습니다.
- 토렌트는 공유하는 사람이 필요합니다. Search에서 결과를 열어 시더 수를 확인하세요.
