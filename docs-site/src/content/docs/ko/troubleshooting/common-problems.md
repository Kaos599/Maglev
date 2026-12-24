---
title: "Maglev에서 흔한 문제와 해결법"
description: "Android의 Maglev에서 가장 흔한 문제(멈춘 토렌트, 사라진 파일, 느린 속도, 실패한 동영상 링크, 일시정지된 다운로드)에 대한 빠른 답변입니다."
sidebar:
  order: 2
---

## 다운로드가 Waiting에서 멈춤

아마 규칙이 다운로드를 붙잡고 있을 것입니다. 모바일 데이터에서 **Wi-Fi only**가 켜져 있는지, **Only download over a VPN**이 켜져 있는데 VPN이 연결되지 않았는지, 배터리 한도 아래인지, 일정 시간이 아닌지 확인하세요. **Settings → Network**, **Power**, **Scheduling**을 확인하세요.

## 화면이 꺼지면 멈춤

Android나 휴대폰 제조사가 Maglev를 백그라운드에서 잠재울 수 있습니다. [백그라운드에서 다운로드가 멈출 때](/maglev/docs/troubleshooting/background)를 참고하세요.

## 토렌트가 시작되지 않거나 피어가 없음

마그넷 링크는 파일 목록을 가져오려면 연결된 피어가 최소 한 명 필요합니다. 몇 분 기다린 뒤 VPN과 네트워크 설정을 확인하고, 다른 토렌트는 작동하는지 확인하세요. [토렌트 오류 메시지](/maglev/docs/errors/torrents#metadata-timeout)를 참고하세요.

## 동영상이 로그인을 요구함

일부 사이트는 공개 또는 비공개 게시물을 계정 확인 뒤에 숨깁니다. **Settings → Video sites → Sites that use your account**를 열고 Maglev 브라우저를 통해 로그인하세요. 시크릿 탭은 계정 쿠키를 사용하지 않습니다. [동영상 사이트 오류 메시지](/maglev/docs/errors/video-sites#site-needs-login)를 참고하세요.

## 엉뚱한 폴더에 저장되거나 파일을 찾을 수 없음

Maglev는 기본적으로 `Download/Maglev`에 저장합니다. **Settings → Storage**에서 다운로드 폴더와 **Sort by type** 설정을 확인하세요. [파일 저장 위치](/maglev/docs/guides/storage-and-folders)를 참고하세요.

## 구형 휴대폰에서 앱이 실행 중 닫힘

구형 Android 7 관련 수정이 최근 릴리스에 포함되었습니다. 휴대폰 아키텍처에 맞는 최신 릴리스 APK를 설치하세요(구형 32비트 휴대폰은 `armeabi-v7a`, 대부분의 최신 휴대폰은 `arm64-v8a`). [Maglev 설치](/maglev/docs/start/install)를 참고하세요.

## Maglev로 공유해도 아무 반응이 없음

대신 링크를 복사한 뒤 **Transfers**를 열어 보세요. Maglev가 복사한 링크를 상단 표시줄에 보여 줍니다. 특정 앱이 잘못된 형태의 링크를 공유한다면 **Settings → About → Report a bug**로 신고하세요.
