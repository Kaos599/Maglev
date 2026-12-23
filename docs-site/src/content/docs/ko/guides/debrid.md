---
title: "Maglev의 debrid 서비스"
description: "직접 준비한 TorBox, AllDebrid, Real-Debrid, Offcloud 계정을 연결해 Maglev에서 피어 공유 없이 토렌트를 직접 다운로드로 바꾸는 방법입니다."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Settings → Debrid services</strong>에서 계정을 연결한 뒤, 토렌트를 추가할 때 <strong>Debrid</strong>를 고르세요.
</div>

**debrid** 서비스는 자체 서버에서 토렌트를 다운로드한 뒤 빠른 직접 링크로 파일을 제공합니다. 직접 가입하는 유료 서비스이며, Maglev는 debrid 없이도 똑같이 작동합니다.

## 서비스 연결하기

1. **Settings → Debrid services**를 엽니다.
2. **Use debrid**를 켭니다.
3. **Services** 아래에서 서비스를 누릅니다: **TorBox**, **AllDebrid**, **Real-Debrid**, **Offcloud**.
4. Maglev가 보여 주는 코드나 PIN으로 서비스 웹사이트에 로그인하거나 API 키를 붙여넣습니다.

Maglev의 모든 debrid 서비스는 실험적으로 표시됩니다. 각 서비스에서 앱 접근이 허용된 유료 요금제가 필요하며, 모든 계정에서 작동하지 않을 수 있습니다. TorBox Free 계정은 TorBox 웹사이트에서 작동합니다. 유료 TorBox 요금제에서는 Maglev가 이를 사용할 수 있습니다.

## debrid로 토렌트 추가하기

**Use debrid**가 켜져 있으면 Add torrent에 **Direct**와 **Debrid · \<service\>** 중 선택이 표시됩니다. **Direct**는 토렌트를 공유하는 사람들에게서 다운로드하고, **Debrid**는 서비스에 요청해 가져온 뒤 파일을 휴대폰에 저장합니다.

**Settings → Debrid services → Adding torrents** 아래에서:

- **Default for new torrents**는 Add torrent가 처음에 선택하는 값입니다. 토렌트마다 바꿀 수 있습니다.
- **If the service doesn't have it**은 서비스가 아직 토렌트를 캐시하지 않았을 때 할 일을 고릅니다: **Ask**, **Fetch it there**(계정의 활성 다운로드 하나 사용), **Download directly**.
- **Remove from the service after download**는 파일이 휴대폰에 도착하면 계정 공간을 비워 줍니다.

## 개인정보 보호

서비스는 보내는 각 토렌트와 사용자의 IP 주소를 봅니다. 피어는 사용자가 아니라 서비스를 봅니다. Debrid를 쓰면 마그넷 링크를 피어를 통해 조회하지 않습니다.

## 제한

- debrid 서비스는 토렌트를 거부하거나, 슬롯이 부족하거나, 작동하지 않을 수 있습니다. Maglev는 대신 직접 다운로드를 제안합니다.
- 서비스 연결을 해제하면 해당 서비스를 쓰던 전송이 멈춥니다. 완료되지 않은 파일은 다운로드에 남고 아무것도 삭제되지 않습니다.
- Debrid는 토렌트를 담당합니다. 파일과 동영상 링크는 평소처럼 다운로드됩니다.
