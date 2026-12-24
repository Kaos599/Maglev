---
title: "속도, 대기열과 공유"
description: "Maglev에서 다운로드·업로드 속도 제한, 토렌트당 연결 수, 활성 전송 수, 토렌트 공유를 멈추는 자동 규칙을 설정하는 방법입니다."
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Settings → Speed and sharing</strong>에서 속도 제한, 동시에 실행할 전송 수, 토렌트 공유를 멈추는 조건을 정합니다.
</div>

토렌트와 링크 속도는 인터넷 연결, 파일을 공유하는 사람들, Maglev 자체 설정에 따라 달라집니다. 관련 설정은 **Settings → Speed and sharing**과 **Settings → Network**에 있습니다.

## 속도

- **Download limit**과 **Upload limit**은 Maglev가 낼 수 있는 최대 속도를 정합니다. 숫자나 **Unlimited**를 고르세요.
- **Connections per torrent**는 토렌트 하나가 연결할 수 있는 피어 수입니다. 많으면 활발한 토렌트에 도움이 되지만 배터리를 더 씁니다.

속도 제한은 모든 것에 적용됩니다. 링크 다운로드 하나에는 자체 시트에서도 제한을 설정할 수 있습니다.

## 대기열

- **Active downloads**는 동시에 실행할 토렌트 수입니다. 초과한 토렌트는 대기열에서 기다립니다.
- **Sharing at once**는 동시에 공유할 수 있는 완료된 토렌트 수입니다.
- **Give up on a stuck torrent after**는 아무도 찾지 못한 토렌트의 자리를 비켜 줍니다. “No one is sharing this yet”과 **Keep trying**이 표시됩니다.
- **Stop when done**은 완료된 토렌트를 공유하지 않고 멈춥니다.
- **Share until I have uploaded N× the size**와 **Share for at most**는 정한 비율이나 시간에 도달하면 공유를 멈춥니다.

토렌트 자체의 ⋮ 메뉴에서 해당 토렌트에만 이 설정을 덮어쓸 수 있습니다.

## 시딩과 모바일 데이터

시딩은 이미 가진 조각을 다른 사람에게 업로드하는 것입니다. 업로드 대역폭을 쓰며, 모바일 데이터에서는 데이터 요금제를 사용합니다. **Settings → Network**의 **Share on mobile data**가 허용 여부를 정합니다. **Wi-Fi only**와 **Only download over a VPN**도 전송을 보류하며, 카드에 어떤 규칙 때문에 보류되었는지 표시되고 **Resume anyway**를 제공합니다.

## 피어, 트래커, 포트

- **Peers**는 파일을 가진 다른 사람들입니다. **Seeders**는 전체 파일을 가진 사람들입니다.
- **Trackers**는 피어들이 서로를 찾도록 돕습니다. **DHT**와 **Local peer discovery**는 트래커 없이 피어를 찾습니다.
- **Incoming port**, **UPnP**, 암호화, IP 차단 목록은 **Settings → Network → Advanced**에 있습니다. 바꾸면 다운로더를 재시작하라는 안내가 나옵니다.

## 더 빠르게 만들기

1. 시더가 적은 경우: 토렌트를 열고 피어와 트래커를 확인하세요.
2. 일시정지 규칙: 보류 이유를 알려 주는 카드가 있는지 보세요.
3. 속도 제한, 너무 많은 활성 다운로드.
4. Wi-Fi 또는 VPN 조건, 약한 연결.
5. 원본 자체가 느린 경우. 다른 결과를 시도해 보세요.
