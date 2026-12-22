---
title: "전송과 대기열 관리하기"
description: "Android에서 Maglev Transfers 카드에 표시되는 모든 내용과 다운로드를 필터링, 정렬, 일시정지, 이어받기, 재시도, 순서 변경, 대기열 추가, 제거하는 방법을 알아보세요."
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Transfers</strong> 탭은 모든 다운로드와 토렌트를 나열합니다. 필터링, 정렬, 밀어서 조작, 선택, 모두 일시정지, 나중에 시작할 대기열 추가를 해 보세요.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="설정을 마친 뒤의 Transfers 탭: Add a link, Open a .torrent file, Search와 Browser 바로 가기가 있는 빈 목록." width="540" height="1200" loading="lazy" />
</figure>

**Transfers** 탭은 추가한 모든 것을 한 목록에 보여 줍니다: 토렌트, 링크 다운로드, debrid 작업. 카드를 누르면 해당 페이지가 열립니다.

## 카드에 표시되는 것

각 카드는 이름, 진행률 표시줄, 상태 줄 하나를 보여 줍니다.

상태 줄의 왼쪽은 무슨 일이 벌어지는지, 해당될 때는 백분율과 함께 알려 줍니다. 오른쪽은 데이터가 흐르는 동안에는 속도, 아니면 도착한 양(**320 MB of 2.1 GB**), 아니면 크기, 아니면 대시를 보여 줍니다.

카드의 버튼은 지금에 맞는 작업 하나입니다: **Pause**, **Resume**, **Open**, **Retry**, **Keep trying**, **Choose folder**, **Change in Settings**. 다운로드 중에 재생할 수 있는 파일이면 **Play** 버튼이 나타납니다.

## 상태 단어의 의미

- **Downloading**: 데이터가 들어오고 있습니다. 남은 시간을 알면 대신 **12 min left**라고 표시합니다.
- **Connecting to peers**: 아직 아무것도 도착하지 않았습니다. 피어가 연결되면 **Connected to N peers, waiting for data**라고 표시합니다.
- **Waiting for peers**: 일부 데이터가 도착했지만 지금은 들어오지 않습니다.
- **Done · Seeding**: 모든 파일이 있고 다른 사람과 공유 중입니다. 오른쪽에 업로드 속도가 표시됩니다. 일시정지하거나 공유 제한이 멈출 때까지 공유합니다.
- **Paused**: 직접 일시정지했거나 규칙이 보류 중입니다. 줄에 이유가 표시됩니다: **Waiting for Wi-Fi**, **Storage full**, **Queued · 3 at a time**, **Paused by your schedule**, **Sharing waits for Wi-Fi**. 해당 설정이 있으면 카드의 버튼이 그 설정을 엽니다.
- **Done**, 또는 **Done in 2 min 41 s**: 다운로드가 끝났습니다.
- **Can't reach anyone right now.** 같은 오류 줄은 무언가 잘못되었다는 뜻입니다. 버튼이 다음 단계(보통 **Retry**)를 제공합니다.

카드에는 저장된 파일을 확인하는 동안 **Checking**, 마그넷 링크를 읽는 동안 **Getting info**, 완료된 파일을 폴더로 옮기는 동안 **Moving files**가 표시될 수도 있습니다.

## 필터, 정렬, 검색

칩은 **All**, **Downloading**, **Seeding**, **Paused**, **Done**, **Errors**이며 각각 개수가 표시됩니다. Maglev 밖에서 파일이 제거된 완료 토렌트는 고치기 전까지 **Done**이 아니라 **Paused** 아래에서 기다립니다.

정렬 버튼은 **Sort by**를 엽니다: **Name**, **Progress**, **Download speed**, **Upload speed**, **ETA**, **Size**, **Date added**, **Recent activity**, **Ratio**, 그리고 **Ascending** 또는 **Descending** 순서. 기본값은 **Recent activity**이며 최신이 먼저입니다. 검색 버튼은 이름으로 목록을 필터링합니다.

## 일시정지, 이어받기, 제거

- 카드를 오른쪽으로 밀면 일시정지하거나 이어받습니다. 패널은 버튼이 제공하는 것만 보여 줍니다.
- 토렌트나 링크 다운로드를 왼쪽으로 밀면 목록에서 제거합니다. 파일은 휴대폰에 남고, 안내에 5초 동안 **Undo**가 표시됩니다(Android의 접근성 시간 제한이 더 길면 더 오래). debrid 작업은 대신 Remove 시트를 엽니다.
- 카드를 길게 눌러 선택한 뒤 다른 카드를 탭하세요. 헤더에 개수, 전체 선택, 닫기 버튼이 표시됩니다. 아래 막대에는 **Pause**, **Resume**, **Delete**가 있습니다.

**Delete**는 파일을 어떻게 할지 묻습니다. **Keep files**는 전송을 목록에서 제거하고 Undo를 제공합니다. **Delete files**는 다시 묻고 크기를 보여 준 뒤 기기에서 영구히 삭제합니다. 다운로드된 것이 없으면 **Remove**만 제공합니다. debrid 작업은 서비스에서도 제거되므로 Undo가 없습니다.

**Settings → Appearance → Swipe to pause or remove**에서 밀기 조작을 끌 수 있습니다. 화면 낭독기는 Remove를 포함한 카드 작업을 계속 사용할 수 있습니다.

## 완료 항목 지우기와 메뉴

**Done** 필터에서는 완료된 전송 수 옆에 **Clear finished** 버튼이 나타납니다. **More** 메뉴에도 **Clear finished…**가 있습니다. 완료된 전송은 목록에서 빠지고, 공유 중인 것은 멈추며, 파일은 기기에 남습니다.

같은 메뉴에는:

- **Open download folder**: 파일 앱에서 다운로드를 보여 줍니다.
- **Pause all**과 **Resume all**: 알림과 같은 제어입니다. **Resume all**은 **Not started** 행은 건드리지 않으며, 그 그룹에는 **Start all**이 있습니다.
- **Show hidden messages (N)**: 목록 위 막대의 메시지를 밀어 숨길 수 있으며, 이 항목이 숨긴 메시지를 다시 보여 줍니다.

## 대기열

**Add to queue**는 시작하지 않고 다운로드를 추가합니다. 일시정지된 상태로 시작 안 됨으로 표시되어 기다리며, **View**가 있는 안내가 Transfers로 안내합니다.

시작되지 않은 행은 맨 위 **Not started · N** 아래에 있습니다. **Start all**은 표시된 순서대로 하나씩 시작하고 결과를 알려 줍니다: **Started 3.**, **2 wait for free space.**, **Couldn't start 1.**

대기열은 동시에 실행할 전송 수를 정하는 **Settings → Speed and sharing**의 **Active downloads**와 별개입니다. 초과한 전송은 **Queued · 3 at a time**을 표시하고 자리가 나면 스스로 시작합니다. **Not started** 아래의 행은 자리가 아니라 사용자를 기다립니다.
