---
title: "설정 백업과 복원"
description: "Maglev 설정, 북마크, 저장된 폴더, 피드, 소스 목록을 백업 파일 하나로 내보내고, 새 Android 휴대폰에서 복원할 항목을 고르는 방법입니다."
sidebar:
  order: 26
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Settings → Backup and restore → Export backup</strong>이 현재 설정을 파일 하나로 저장합니다. 복원할 때는 가져올 항목을 고를 수 있습니다.
</div>

백업은 Maglev 설정을 담은 파일 하나이므로 새 휴대폰에서 처음부터 시작하지 않아도 됩니다.

## 백업 만들기

1. **Settings → Backup and restore**를 엽니다.
2. **Export backup**을 누릅니다.
3. 파일을 저장할 위치를 고릅니다.

**Include stats**는 다운로드 기록을 파일에 추가합니다. 통계에는 다운로드한 것들의 이름과 출처 사이트가 들어가므로, 그 파일을 공유하고 싶지 않다면 꺼 두세요.

화면에는 마지막으로 백업한 시각(“Last backup 2 d ago”)이 기억되며, 그 전까지는 “No backup yet”이라고 표시됩니다.

## 백업 복원하기

1. **Restore from backup**을 누르고 파일을 고릅니다.
2. Maglev가 파일에 무엇이 얼마나 들어 있는지 보여 줍니다.
3. **What to restore** 아래에서 원하지 않는 항목을 끕니다: **Settings**, **Search sources**, **Feeds, rules and watched titles**, **Schedule**, **Assistant**, **Torrents**, **Downloads**, 그리고 파일에 있으면 **Stats**.
4. **Restore**를 누릅니다.

설정을 복원하면 이 휴대폰의 설정이 대체되므로 Maglev가 먼저 **Replace your settings?**를 묻습니다. 북마크는 대체되지 않고 기존 북마크에 추가됩니다. 토렌트와 다운로드는 일시정지된 상태로 추가되며, 파일 자체는 백업에 없으므로 Maglev가 먼저 저장 폴더를 확인합니다.

## 휴대폰에 남는 것

백업에는 설정이 담기고 비밀 정보는 담기지 않습니다. 비밀번호, API 키, 토큰은 휴대폰에 남습니다. 다운로드한 파일, 방문 기록, 채팅 기록, 충돌 로그도 휴대폰에 남습니다.

따라서 복원한 debrid, 어시스턴트, OpenSubtitles 연결은 키를 다시 입력해야 합니다.

## 새 휴대폰으로 옮기기

1. 이전 휴대폰에서 백업을 내보냅니다.
2. 파일을 새 휴대폰으로 옮깁니다.
3. 새 휴대폰에 Maglev를 설치하고 첫 실행 단계를 진행합니다.
4. 백업을 복원하고 원하는 항목을 고릅니다.
5. API 키를 다시 입력하고, 다른 기기라면 다운로드 폴더도 다시 설정하세요.
