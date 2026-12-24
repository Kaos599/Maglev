---
title: "토렌트와 마그넷 링크 FAQ"
description: "토렌트의 합법성, 개인정보 보호, 시딩, 피어와 트래커, 속도 제한, 그리고 Maglev에서 토렌트나 마그넷 링크가 멈출 수 있는 이유를 쉽게 설명합니다."
sidebar:
  order: 4
---

## 토렌트 다운로드는 합법인가요?

콘텐츠와 거주 지역의 법률에 따라 다릅니다. BitTorrent로 파일을 공유할 권리가 있으면 합법인 곳이 많고, 저작권이 있는 콘텐츠를 허가 없이 공유하면 불법입니다. Maglev는 어떤 콘텐츠도 호스팅, 저장, 공유하지 않습니다. Maglev는 휴대폰에서 실행되는 토렌트 클라이언트이며, 무엇을 추가할지는 사용자가 결정합니다. 파일이 확실하지 않으면 거주 지역에 적용되는 규칙을 확인하세요.

## 누가 내 IP 주소를 볼 수 있나요?

모든 토렌트 클라이언트와 마찬가지로, 연결된 피어, 트래커, DHT 네트워크는 사용자의 IP 주소와 다운로드하거나 공유 중인 토렌트를 볼 수 있습니다. 이를 원하지 않으면 VPN을 사용하세요. **Settings → Network → Only download over a VPN**은 VPN이 연결되어 있지 않으면 다운로드를 일시정지합니다. **Settings → Debrid services**에서 debrid 서비스를 켜면 서비스가 대신 토렌트를 다운로드하므로, 피어는 서비스의 주소를 보게 되고 서비스는 토렌트와 사용자의 계정을 보게 됩니다.

## Maglev는 업로드하나요?

네. 실행 중인 토렌트는 피어와 조각을 주고받고, 완료된 토렌트는 기본적으로 계속 공유(시딩)합니다. Maglev는 토렌트의 파일만 공유하며 휴대폰의 다른 것은 공유하지 않습니다. 공유를 멈추려면 **Settings → Speed and sharing** 또는 토렌트의 ⋮ 메뉴에서 **Stop when done**을 켜거나, **Share until I have uploaded N× the size** 또는 **Share for at most**를 설정하세요. **Share on mobile data**는 기본적으로 꺼져 있으므로, 모바일 데이터에서는 Wi-Fi를 기다립니다.

## 피어, 시더, 트래커란 무엇인가요?

**피어**는 같은 토렌트를 공유하거나 다운로드하는 다른 사람들입니다. **시더**는 완전한 파일을 가진 사람입니다. **트래커**는 피어들이 서로를 찾도록 돕는 서버이며, **DHT**나 **Local peer discovery**를 사용하면 트래커 없이도 피어를 찾을 수 있습니다. 토렌트의 **Peers & Trackers** 탭에서 연결된 대상이 표시되고, 트래커를 추가할 수도 있습니다. 시더가 없는 토렌트는 완전한 파일을 보내 줄 사람이 없습니다.

## 토렌트가 시작되지 않는 이유는 무엇인가요?

토렌트는 공유하는 사람이 있어야 합니다. 시더나 피어가 없으면 대기하며, 마그넷 링크는 2분 후 **No one has sent the file list yet**를 표시합니다.

- 규칙 때문에 보류될 수 있습니다: **Wi-Fi only**, **Only download over a VPN**, 배터리, 충전, 일정. 카드에 **Resume anyway**가 표시됩니다.
- 대기열에 있을 수 있습니다: **Active downloads**가 동시에 실행할 개수를 설정합니다.
- **Settings → Network → Advanced**에는 **DHT**, **UPnP**, **Incoming port**가 있습니다.

[토렌트 오류 메시지](/maglev/docs/errors/torrents#metadata-timeout)에서 자세히 설명합니다.

## Maglev는 속도를 제한하나요?

Maglev는 속도 제한 없이 시작합니다. **Settings → Speed and sharing**에서 **Download limit**과 **Upload limit**(0.1~1000 MB/s 또는 **No limit**), **Connections per torrent**, **Active downloads**, **Sharing at once**를 설정할 수 있습니다. 토렌트의 ⋮ 메뉴에는 별도의 **Speed limit**이 있고, 일정 규칙으로 정해진 시간에 일시정지하거나 속도를 제한할 수도 있습니다. 제한을 설정하지 않았는데도 속도가 낮다면 보통 시더가 적거나 연결이 약한 것이 원인입니다. [속도, 대기열 및 공유](/maglev/docs/guides/speed-and-seeding)를 참고하세요.

## .torrent 파일 없이 마그넷 링크를 사용할 수 있나요?

네. 마그넷 링크는 Maglev에 어떤 토렌트를 찾을지 알려 주며, Maglev는 파일을 선택하기 전에 피어로부터 파일 목록을 가져옵니다. **Transfers → +**에 붙여넣거나 링크를 누르거나 공유한 뒤, 파일이 나타나면 선택하세요. 제때 응답하는 피어가 없으면 Maglev가 그래도 추가하고 계속 찾을 것을 제안하거나, 사이트의 `.torrent` 파일을 대신 사용해 볼 수 있습니다. 시작하는 데 `.torrent` 파일은 필요하지 않습니다.
