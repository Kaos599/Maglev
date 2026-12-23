---
title: "알림과 백그라운드 실행"
description: "화면이 꺼져 있어도 다운로드를 계속하고, 알림 모양을 고르며, 알림과 빠른 설정 타일로 제어하는 방법을 처음부터 차근차근 알아보세요."
sidebar:
  order: 20
---

Maglev는 계속 실행되는 알림과 함께 포그라운드 서비스에서 다운로드를 실행합니다. 앱을 나가거나 화면을 꺼도 작업이 계속되려면 Android가 이 알림을 요구합니다.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="알림 설정: Pause all과 Stop Maglev가 있는 요약 알림 미리보기, One summary와 One per download 선택지, 큰 다운로드용 Own notification, Finished-download alerts, 상태 표시줄의 Live progress." width="540" height="1200" loading="lazy" />
</figure>
## 알림 모양 고르기

**Settings → Notifications**를 엽니다:

- **How downloads look in notifications**: **One summary**는 모든 것을 진행률 표시줄 하나가 있는 알림 하나에 모읍니다. **One per download**는 다운로드마다 Pause와 Cancel이 있는 자체 표시줄을 주며, 최대 다섯 개까지 표시합니다.
- **Own notification for big downloads**: One summary를 쓸 때 1 GB가 넘는 다운로드에 별도 알림을 줍니다.
- **Finished-download alerts**: 완료 소리와 배너를 위한 Android 알림 설정을 엽니다.
- **Live progress in status bar**(Android 16 이상): Android의 Live Updates 설정을 엽니다.

화면의 미리보기는 각 선택지가 어떻게 보일지 보여 줍니다.

## 알림의 제어

계속 실행되는 알림에는 최대 세 가지 작업이 있습니다:

- **Pause all**은 실행 중인 모든 전송을 보류합니다.
- **Resume all**은 Pause all이 멈춘 전송을 시작합니다. 직접 일시정지한 다운로드는 계속 일시정지 상태로 남습니다.
- **Stop Boost mode**는 Boost가 실행 중일 때 나타납니다.
- **Stop Maglev**는 앱을 다시 열기 전까지 백그라운드 작업을 종료합니다.

Quick Settings 타일도 한 번 누르는 것으로 같은 일을 합니다: 무언가 실행 중이면 모두 일시정지, 일시정지 상태면 모두 이어받기, 아무것도 실행 중이 아니면 Maglev 열기.

## 다운로드를 계속 실행하기

화면이 꺼지면 다운로드가 멈춘다면:

1. Maglev의 알림을 허용하세요. 알림이 없으면 Android가 백그라운드 작업을 더 빨리 멈출 수 있습니다.
2. Android의 **Settings → Apps → Maglev → Battery**를 열고 **Unrestricted**로 설정하세요.
3. 휴대폰 제조사가 자체 앱 종료 기능을 추가했다면 [dontkillmyapp.com](https://dontkillmyapp.com)에서 확인하세요.
4. 일시정지 규칙이 전송을 막고 있지 않은지 확인하세요(Wi-Fi only, VPN only, 배터리, 일정).

최근 앱 목록에서 Maglev를 밀어 없애도 활성 다운로드는 멈추지 않습니다. **Stop Maglev**를 눌러야 멈춥니다. 전체 점검 목록은 [백그라운드에서 다운로드가 멈추는 경우](/maglev/docs/troubleshooting/background)를 참고하세요.

## 재시작 후

**Settings → Adding and finishing**의 **Resume after restart**는 휴대폰이 재시작된 뒤 Maglev가 다운로드를 다시 이어받을지 정합니다. **Close when done**은 모든 작업이 끝났을 때 Maglev가 스스로 종료하게 합니다.
