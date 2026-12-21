# 토런트와 마그넷 링크

_마그넷 링크와 .torrent 파일이 무엇인지, Maglev에서 다운로드 전에 개별 파일을 고르는 방법, 시딩과 공유를 제어하는 방법을 알아보세요._

**빠른 답변:** 마그넷 링크나 .torrent 파일을 누르거나(또는 Maglev로 공유하거나), 원하는 파일만 체크하고 **Download**를 누르세요.

## 토런트와 마그넷 링크란?

**토런트**는 중앙 웹사이트 한 곳이 아니라 이미 파일을 가진 다른 사람들(**피어**)로부터 파일을 다운로드합니다. **마그넷 링크**는 Maglev에 어떤 토런트를 찾아야 하는지 알려 주는 짧은 링크입니다. Maglev는 어떤 파일도 호스팅하지 않으며, 다운로드가 합법인지는 콘텐츠와 거주 국가에 따라 다릅니다.

## 토런트 추가하기

1. 어디서든 마그넷 링크나 `.torrent` 파일을 누르거나 **Maglev**로 공유합니다.
2. 마그넷 링크라면 파일 목록이 로드될 때까지 잠시 기다립니다.
3. 저장할 파일만 체크합니다.
4. 저장 폴더를 확인하고 **Download**를 누릅니다.

**Transfers → +**를 열어 마그넷 링크를 붙여넣거나 휴대폰에 저장된 `.torrent` 파일을 고를 수도 있습니다.

## 토런트 관리하기

**Transfers**에서 완료된 토런트를 누르면 파일을 바로 열 수 있습니다. 진행 중이거나 일시 중지된 토런트를 열면 다음을 볼 수 있습니다:

- **Files:** 파일별 진행률과 선택된 항목.
- **Peers**와 **Trackers:** 연결된 대상과 트래커 상태.
- **Pieces:** 파일의 어느 부분이 도착했는지.
- **Recheck:** 파일이 이동되었거나 문제가 있어 보이면 저장 공간의 파일을 검사합니다.
- **Copy magnet:** 마그넷 링크를 클립보드에 복사합니다.

## 모바일 데이터와 공유 제어하기

- [속도 및 공유](/maglev/docs/settings#speed)에서 **Stop when done**을 켜거나 업로드 속도를 제한하세요.
- [네트워크](/maglev/docs/settings#network)에서 **Only download over a VPN** 또는 **Wi-Fi only**를 켜세요.
- [고급 네트워크](/maglev/docs/settings#advanced-network)에서 포트, DHT, 암호화를 설정하세요.

처음 접하는 용어가 있나요? [용어집](/maglev/docs/reference/glossary)을 확인하세요.

## 토런트가 멈춘 이유는 무엇인가요?

토런트는 다운로드할 상대가 없거나, 규칙에 의해 보류 중이거나, 순서를 기다리고 있을 때 멈춥니다. Maglev는 토런트 목록이나 페이지에 어떤 이유인지 표시합니다: No one sharing, Waiting for Wi-Fi, Queued, Storage full, Needs your choice.

- **Connecting to peers or Waiting for peers:** 아직 데이터가 들어오지 않습니다. 토런트는 최소 한 명이 공유해야 하므로 계속 실행해 두거나 다른 복사본을 시도하세요.
- **No one sharing:** 피어 중에 파일을 가진 사람이 없거나, 마그넷 링크가 파일 목록을 보내 줄 상대를 찾지 못한 경우입니다. 계속 실행해 두고, **Settings → Speed and sharing → Stop a stuck torrent after**에서 Maglev가 기다리는 시간을 설정하세요. 더 이상 공유되지 않는 목록도 있지만, 사이트 페이지나 `.torrent` 파일은 여전히 작동할 수 있습니다.
- **Queued:** **Active downloads**만큼만 동시에 실행됩니다(기본값 3). 기다리거나 **Settings → Speed and sharing**에서 값을 높이세요.
- **Waiting for Wi-Fi, VPN, charger, battery or your schedule:** 목록에 해당 규칙이 표시됩니다. **Settings → Network**, **Power**, **Scheduling**에서 규칙을 바꾸거나, **Resume anyway**가 표시되면 누르세요.
- **Storage full:** 공간을 확보한 후 다시 시작하세요.
- **Needs your choice or Files changed:** 토런트를 열고 **Recheck**를 누르거나 폴더를 다시 선택하세요.
- **Checking files or Moving files:** Maglev가 작업 중이며, 진행률 표시줄에 진행 상황이 나타납니다.

작동하지 않는 트래커 하나가 토런트를 멈추게 하지는 않습니다. DHT와 다른 트래커가 여전히 피어를 찾을 수 있으며, **Trackers** 탭에서 각 트래커의 상태를 볼 수 있습니다.

## 토런트 파일은 어디에 저장되나요?

토런트는 다른 다운로드와 같은 폴더에 저장됩니다. 기본값은 `Download/Maglev`이며, **Sort by type**이 켜져 있으면 그 아래 유형별 폴더에 저장됩니다. 여러 파일로 된 토런트는 토런트 이름을 딴 자체 폴더에 저장되고, 체크한 파일 중 가장 큰 파일이 유형 폴더를 결정합니다.

**Add torrent** 화면의 Save to 항목은 **Download**를 누르기 전에 정확한 저장 위치를 보여 줍니다. 나중에 **Transfers**에서 토런트를 열면 해당 페이지에서 **Open folder**와 함께 폴더를 볼 수 있습니다. **Settings → Storage**에서 기본 폴더를 바꿀 수 있으며, 토런트 하나에 선택한 폴더는 그대로 사용됩니다.

## 막힌 문제 풀기

토런트는 파일을 공유하는 사람이 최소 한 명 필요합니다. 토런트가 시작되지 않거나 파일이 사라지면 [토런트 오류 메시지](/maglev/docs/errors/torrents) 또는 [흔한 문제](/maglev/docs/troubleshooting/common-problems)를 참고하세요.
