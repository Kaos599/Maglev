---
title: "다운로드 통계와 기록"
description: "Maglev에서 다운로드한 항목, 절약한 총 데이터, 소스별 분포, 기록을 보고, Maglev가 로컬 다운로드 기록을 보관할 기간을 고르는 방법입니다."
sidebar:
  order: 28
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> Stats는 이 휴대폰에서 다운로드한 것을 합산합니다: 바이트, 시간, 소스, 속도, 차단한 광고, 기록. 아무것도 휴대폰을 떠나지 않습니다.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/stats-01-overview.webp" alt="Week와 Overview의 Stats: 0 B downloaded, 오늘에 열차가 있는 픽셀 도시 차트, Finished·Time spent·Top place·Blocked 타일." width="540" height="1200" loading="lazy" />
</figure>

Stats는 이 휴대폰에서의 다운로드 기록입니다: 얼마가 얼마나 빠르게 어디서 들어왔고, 브라우저가 무엇을 차단했는지 보여 줍니다. 로컬 표에서 읽으며 아무것도 어디로도 전송되지 않습니다.

## Stats가 세는 것

Maglev는 완료된 다운로드마다 한 행을 보관합니다: 크기, 걸린 시간, Wi-Fi와 모바일 바이트, 재시도, 종류, 파일 이름, 소스, 사이트 이름(호스트만), 형식, 길이. 행은 1년 동안 보관됩니다.

또한 일별 합계(바이트, 완료, 실패, 사용 시간, 광고와 추적기 차단 수의 전체 합계)와 월별 합계를 보관하며, 1년이 지난 행은 월별 합계로 합쳐집니다.

파일 이름은 휴대폰에 남습니다. 페이지 주소, 페이지 제목, 검색어는 절대 보관하지 않습니다.

## 기간 고르기

위쪽에서 **Week**, **Month**, **Year**, **All**을 고르세요. 한 주는 월요일에 시작합니다. 화살표는 한 기간씩 앞뒤로 이동하며, 처음 기록된 날과 오늘에서 멈춥니다. 주·월·연도에서는 큰 숫자가 해당 기간에 다운로드한 양이며 직전 기간과 비교합니다.

## 여섯 섹션

기간 아래에 여섯 개의 칩이 있습니다: **Overview**, **Cargo**, **Saved**, **Speed**, **Blocker**, **Records**.

- **Overview**는 픽셀 도시입니다. 각 건물은 하루(Week와 Month), 일주일(Year), 한 달(All)이며, 높을수록 많이 다운로드했다는 뜻입니다. 기차를 레일을 따라 끌거나 화살표로 움직여 하나를 읽어 보세요. 아래 네 타일은 해당 섹션을 엽니다: **Finished**(실패 포함), 다운로드에 쓴 **Time spent**, **Top place**(완료 바이트 중 비중), **Blocked**(광고와 추적기).
- **Cargo**는 완료된 다운로드가 어디서 왔는지 보여 줍니다: **Torrents**, **Video sites**, **File links**, **Browser**, **Debrid**, **Shared to Maglev**, 오래된 항목은 **Unknown**. **Size**와 **Count**를 전환할 수 있습니다. **Top stations**는 사이트를 같은 방식으로 순위 매기며, 토렌트에는 사이트가 없어 제외됩니다.
- **Saved**는 다운로드한 것의 종류를 보여 줍니다: 동영상 사이트의 **Video** 시간, **Songs**와 앨범, **Photos**, **Other files**. 또한 이름 없이 **Biggest**나 **Longest wait** 같은 기록 보유 항목과 가장 많이 고른 **Quality and format**을 나열합니다.
- **Speed**는 최고 속도, 소스별 평균 속도, 사용한 적이 있다면 Boost 모드를 보여 주며 **Wi-Fi**와 **Mobile** 바이트로 나눕니다. **Busiest day and hour**는 누르거나 끌 수 있는 히트맵이고, 히스토그램은 다운로드를 MB/s 속도별로 묶습니다.
- **Blocker**는 브라우저 광고 차단기가 막은 것을 셉니다: **Ads**, **Trackers**, 쿠키 안내를 전체 기준으로 세며 사이트별로는 세지 않습니다. **Data not loaded**와 **Time not waited**는 차단된 요청당 약 24 KB와 0.3초를 기준으로 한 추정치이며, **How the estimates work**가 계산 방식을 설명합니다.
- **Records**에는 연속 기록, 첫 100 GB나 1,000회 다운로드 같은 마일스톤 티켓(잠긴 것은 진행률 표시), **Year in review** 카드, 해당 기간의 원시 숫자를 보여 주는 **Departure board**가 있습니다.

## 통계 보관하기 또는 잊기

⋮ 메뉴는 **Stats options**를 엽니다:

- **Keep stats**는 집계를 켜거나 끕니다. 끄면 새로 기록되는 것은 없고, 보관된 것은 잊기 전까지 남습니다.
- **Share year card**는 연간 카드가 제공될 때 나타납니다.
- **What Stats keeps**는 무엇을 얼마나 오래 보관하는지 나열합니다.
- **Forget history**는 확인 후 기록된 모든 다운로드, 일별·월별 합계를 제거합니다. 다운로드한 파일은 남으며 되돌릴 수 없습니다.

통계가 꺼져 있으면 화면에 **Stats are off**와 **Turn on stats** 버튼이 표시됩니다.

## 연간 돌아보기

12월 1일부터 1월 31일까지 Maglev는 한 해를 위한 카드를 제공합니다: **Records**의 **Share card** 또는 ⋮ 메뉴의 **Share year card**. **Show on the card**에서 표시할 내용을 고른 뒤 **Share image**를 누르세요. 이미지는 휴대폰에서 그려지며, Android 공유 시트에서 앱을 고를 때만 휴대폰을 떠납니다. 금액과 사이트 이름 최대 하나만 담고, 제목·파일 이름·페이지 주소·검색어는 절대 담지 않습니다.

## 백업 속 통계

**Settings → Backup and restore**에서 내보내기 전에 **Include stats**를 켜세요. 복원할 때도 미리보기에 **Stats** 스위치가 있습니다. 통계에는 다운로드한 것들의 이름과 출처 사이트가 들어가므로, 그 파일을 공유하고 싶지 않다면 빼세요.
