---
title: "광고 차단과 브라우저 개인정보 보호"
description: "Maglev 내장 Android 브라우저에서 광고 차단 필터 목록, 팝업·리디렉션 규칙, 쿠키, 사이트 데이터를 관리해 더 깔끔하게 둘러보는 방법입니다."
sidebar:
  order: 22
---

Maglev의 브라우저는 Brave의 차단 엔진(adblock-rust)과 uBlock Origin과 호환되는 전체 목록으로 광고, 추적기, 팝업을 차단합니다.

## 필터 목록

광고 차단은 기본으로 켜져 있습니다. **Settings → Browser → Filter lists**를 열어 무엇이 켜져 있는지 확인하세요:

- EasyList, EasyPrivacy, uBlock Origin 필터, badware protection, unbreak fixes, Maglev fixes, HaGeZi의 추적기 및 텔레메트리 목록 같은 **Built in** 목록.
- **Malware**, **Multipurpose**, **Annoyances**, **Regions** 그룹. 켠 목록은 그때 휴대폰으로 다운로드됩니다.
- 직접 찾은 목록을 추가하는 **Add list address**와 모든 목록을 새로 고치는 **Update now**.

목록은 **Settings → Updates**에서 매일 업데이트되며, 망가진 목록은 절대 적용되지 않습니다.

## 한 사이트에서 차단 끄기

**Settings → Browser → Ads and pop-ups → Allowed sites**에서 광고를 보여 줄 사이트를 추가하세요. 다른 모든 사이트는 계속 차단됩니다. 브라우저 메뉴에도 차단 없이 새로 고치는 기능이 있습니다.

## 팝업과 리디렉션

- **Ask me**: 사이트가 팝업을 열기 전에 카드가 물어봅니다.
- **Always block**: 누르지 않으면 아무것도 열리지 않습니다.
- **Always allow**: 모든 팝업이 열립니다.
- **Sites with their own setting**에는 사이트별 예외가 담기며, 허용할 리디렉션을 위한 **Block automatic redirects**와 **Add destination**이 포함됩니다.
- **Blocked pop-ups**는 차단된 팝업을 나열합니다.

## 개인정보와 사이트 데이터

**Settings → Browser → Privacy and site data**에서:

- **Private browsing**은 시크릿 모드를 켭니다.
- **Save history**, **Suggest from history**, **Clear history when Maglev closes**가 무엇을 보관할지 정합니다.
- **Keep pop-up and ad choices from private tabs**는 시크릿 탭에서 고른 선택이 탭을 닫은 뒤에도 남을지 정합니다.
- **Clear browsing data**는 쿠키, 캐시, 방문 기록을 한 번에 지웁니다.

시크릿 모드는 로그인된 계정의 쿠키를 절대 보내지 않으므로, 계정이 필요한 동영상 다운로드는 시크릿 탭에서 거부됩니다. 일반 탭이나 **Sites that use your account**를 사용하세요.

## 차단 때문에 페이지가 깨질 때

차단을 켠 상태에서 페이지가 이상하게 동작하면 해당 사이트 하나를 허용하거나, 차단 없이 새로 고치거나, Filter lists에서 원인인 목록을 끄세요. 기본 목록 때문에 깨진 페이지는 신고해 주시면 Maglev fixes가 추가될 수 있습니다.
