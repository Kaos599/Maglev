# 토렌트 오류 메시지

_Maglev에서 토렌트나 마그넷 링크를 추가하거나 다운로드할 때 표시되는 오류 메시지(잘못된 링크, 트래커 실패, 멈춘 피어)를 해결하세요._

마그넷 링크나 `.torrent` 파일을 추가할 때, 또는 토렌트가 실행되는 동안 표시될 수 있는 메시지입니다.

관련: [토렌트와 마그넷 링크](/maglev/docs/guides/torrents) · [속도, 대기열 및 공유](/maglev/docs/guides/speed-and-seeding)

## 메시지

### That link is not a valid torrent

마그넷 링크나 `.torrent` 파일이 불완전하거나 읽을 수 없습니다.

**해야 할 일:** 마그넷 링크 전체를 복사하거나 `.torrent` 파일을 다시 다운로드하세요.

Code: INVALID_SOURCE

### Couldn't read that file

`.torrent` 파일을 열거나 해석할 수 없습니다.

**해야 할 일:** `.torrent` 파일을 다시 다운로드한 뒤 Maglev로 공유하거나 여세요.

Code: FILE_UNREADABLE

### Already in your list

이 토렌트는 이미 Transfers에 있습니다.

**해야 할 일:** 다시 추가하지 말고 Transfers에서 여세요.

Code: DUPLICATE

### No peers answered with the file list

Maglev가 이 토렌트를 공유하는 누군가가 파일 목록을 보내 주기를 기다렸지만 아무도 응답하지 않았습니다.

**해야 할 일:** 몇 분 동안 계속 실행해 두고, 네트워크나 VPN을 확인하거나 피어가 더 많은 토렌트를 시도하세요.

Code: METADATA_TIMEOUT

### Tracker problem

트래커가 응답하지 않았거나 오류를 반환했습니다.

**해야 할 일:** 토렌트는 다른 트래커나 DHT를 통해 계속 피어를 찾을 수 있습니다. **Trackers** 탭에서 자세히 확인하세요.

Code: TRACKER

### Files are missing

다운로드한 파일이 Maglev 밖에서 이동, 이름 변경 또는 삭제되었습니다.

**해야 할 일:** 파일을 원래 위치로 되돌렸다면 **Recheck**를 누르고, 아니면 토렌트를 삭제하세요.

Code: FILES_MISSING
