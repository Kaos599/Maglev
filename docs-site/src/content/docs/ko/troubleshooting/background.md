---
title: "백그라운드에서 다운로드가 멈출 때"
description: "화면이 꺼지거나 Android에서 다른 앱으로 전환해도 Maglev 다운로드가 안정적으로 계속되도록 하세요. 배터리 설정과 제조사 백그라운드 종료 앱도 다룹니다."
sidebar:
  order: 3
---

Maglev는 지속 알림과 함께 Android 포그라운드 서비스를 실행하므로 앱을 나가거나 휴대폰을 잠가도 다운로드가 계속됩니다. 그래도 다운로드가 일시정지되거나 멈추면 다음 점검을 차례로 해 보세요.

## 배터리 최적화

Android는 전력을 아끼려고 백그라운드 앱을 일시정지할 수 있습니다. Android의 **Settings → Apps → Maglev → Battery**를 열고 **Unrestricted**로 설정하세요. 첫 실행 화면이 표시되면 그곳에서 배터리 요청을 다시 열 수도 있습니다.

## 지속 알림

Android는 다운로드가 백그라운드에서 실행되는 동안 눈에 보이는 알림을 요구합니다. 알림이 차단되어 있으면 시스템이 Maglev를 더 빨리 종료합니다. Android의 **Settings → Apps → Maglev → Notifications**에서 알림이 허용되어 있는지 확인하세요.

## Stop Maglev와 앱 밀어서 닫기의 차이

최근 앱에서 Maglev를 밀어서 닫아도 진행 중인 다운로드는 **멈추지 않습니다**. 알림에서 **Stop Maglev**를 누르면 앱을 다시 열 때까지 백그라운드 작업이 종료됩니다.

## 제조사 앱 종료 기능

일부 Android 제조사는 표준 Android 설정 외에 추가 백그라운드 제한을 둡니다. 몇 분 뒤 다운로드가 계속 죽는다면 [dontkillmyapp.com](https://dontkillmyapp.com)에서 휴대폰 브랜드를 찾아 Maglev에 대한 안내를 따르세요.
