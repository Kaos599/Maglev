---
title: "Maglev 내장 브라우저 사용하기"
description: "Maglev의 내장 Android 브라우저로 페이지를 열고, 동영상·오디오·다운로드 가능한 파일을 감지하고, 탭·북마크·방문 기록을 관리하는 방법입니다."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Browser</strong> 탭에서 페이지를 열고 동영상을 재생한 뒤 <strong>Find videos</strong>에서 선택하세요. 광고는 기본적으로 차단됩니다.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="새로 설치한 상태의 Browser 탭: 주소 표시줄, 탭 하나, No bookmarks yet이 표시된 시작 페이지." width="540" height="1200" loading="lazy" />
</figure>

Maglev의 **Browser** 탭은 다운로드를 중심으로 만든 브라우저입니다. 광고와 추적기를 기본적으로 차단하고, 저장할 수 있는 동영상, 스트림, 파일이 있는지 페이지를 살펴봅니다.

## 열고 둘러보기

주소나 검색어를 표시줄에 입력하거나, 표시줄을 눌러 북마크나 최근 페이지를 선택하세요. 먼저 HTTPS를 시도하고, 사이트가 응답하지 않을 때만 HTTP로 대체합니다.

- 주소 표시줄을 좌우로 밀어 탭을 전환하거나, 아래로 밀어 모든 탭을 확인하세요.
- 페이지를 아래로 당겨 새로 고치세요.
- 탭은 그룹으로 묶을 수 있으며, 그룹은 한 줄로 접힙니다.
- **Find in page**, **Desktop site**, 글자 크기는 페이지 메뉴와 브라우저 설정에 있습니다.
- **Dark pages**는 밝은 화면만 있는 사이트를 어둡게 바꿉니다.
- **Settings → Browser → General**에서 SearXNG나 Kagi 같은 검색 엔진을 직접 설정하세요.

## 페이지에서 동영상과 파일 저장하기

페이지에서 동영상을 재생한 뒤 **Find videos**를 열고 동영상을 눌러 화질을 고르거나 다운로드하세요. 동영상을 작은 스트림 조각으로 보내는 사이트도 다운로드가 끝나면 재생 가능한 파일 하나로 합쳐집니다. DRM으로 보호된 스트림은 저장할 수 없습니다.

동영상이나 링크를 길게 눌러도 바로 메뉴가 열립니다. 페이지가 제공하는 파일은 찾은 파일 트레이에 모이며, 하나씩 또는 일괄로 추가할 수 있습니다. 다운로드는 페이지의 쿠키와 리퍼러를 유지하므로 파일이 어디서 왔는지 확인하는 사이트에서도 작동합니다.

## 탭, 북마크, 방문 기록

- **Bookmarks**: 페이지 메뉴에서 추가한 뒤 검색, 이름 변경, 제거할 수 있습니다. 가져오기와 내보내기는 다른 브라우저의 HTML 파일과 호환됩니다.
- **History**: 검색하거나 지우거나 저장을 끌 수 있습니다. **Clear history when Maglev closes**는 **Settings → Browser → Privacy and site data**에 있습니다.
- **시크릿 탭**: 방문 기록을 남기지 않고 탭도 다시 열지 않습니다. 시크릿 탭을 끄면 Maglev가 브라우저의 모든 사이트에서 로그아웃되므로, 중요한 곳에 로그인한 상태라면 켜 두세요. 시크릿 모드에서 방문한 사이트의 쿠키와 캐시된 페이지는 지워지지만, 사이트 저장소와 서드파티 쿠키는 남을 수 있습니다.
- **Start page**: 북마크, 가장 자주 방문하는 사이트, 최근 페이지.

## 개인정보 보호

Maglev 브라우저는 사이트에 데이터를 판매하거나 공유하지 말 것을 요청하는 Global Privacy Control 신호를 보냅니다. 또한 링크에서 추적 요소를 제거하고, 'open in app' 배너를 숨기며, 알려진 암호화폐 채굴 스크립트를 차단합니다.

광고, 팝업, 사이트별 설정에 대해서는 [광고 차단과 브라우저 개인정보 보호](/maglev/docs/guides/ad-blocking-and-privacy)를 참고하세요.

## WebView가 없는 휴대폰

Android System WebView가 꺼져 있거나 없다면 Maglev는 브라우저를 숨기고 그 사실을 알려 줍니다. 다운로드, 토렌트, 동영상 링크는 계속 작동합니다.
