---
title: "파일, 링크와 일괄 다운로드"
description: "직접 HTTP 파일을 받고, 만료된 링크를 새로 고치고, 클라우드 공유 링크를 저장하고, Maglev에서 일시정지·이어받기·재시도로 여러 다운로드를 대기열에 넣는 법입니다."
sidebar:
  order: 5
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> 직접 파일 링크나 공개 Google Drive, OneDrive, SharePoint, MediaFire 공유 링크를 붙여넣으면 Maglev가 일시정지, 이어받기, 재시도를 지원하며 여러 부분으로 나누어 다운로드합니다.
</div>

Maglev는 동영상 페이지, 토렌트와 함께 일반 파일 링크도 처리합니다. 직접 다운로드 링크를 붙여넣거나 누르면, 서버가 이어받기를 지원할 때 여러 부분으로 나누어 다운로드하고, 연결이 끊어지면 자동으로 일시정지하거나 다시 시도합니다.

## 부분

**Parts**는 Maglev가 링크 하나를 동시에 몇 조각으로 다운로드하는지를 나타냅니다. 파일 링크의 추가 화면에 표시되며, **Settings → Adding and finishing → Parts per download**의 기본값으로 시작합니다. **Change**를 눌러 이 다운로드에만 다른 숫자를 고를 수 있으며, 기본값은 그대로 유지됩니다.

일부 다운로드는 한 부분만 표시되며 그 이유가 행에 나타납니다: **size unknown**, **small file**, **this server can't be split safely**. 나누면 파일이 깨질 수 있으므로 Maglev가 일부러 한 부분을 선택한 것입니다.

## 만료되었거나 깨진 링크

임시 다운로드 링크(파일 호스트와 클라우드 드라이브에서 흔함)는 짧은 시간이 지나면 만료됩니다. 링크 만료 메시지와 함께 다운로드가 일시정지되면 다운로드 상세 화면을 엽니다:

- **Update link**를 누르면 새 링크를 붙여넣고 이미 받은 진행률을 유지합니다.
- 서버의 파일이 바뀌어 처음부터 받아야 한다면 **Start over**를 누르세요.

## 클라우드 공유 링크

Maglev는 **Google Drive**, **OneDrive**, **SharePoint**, **MediaFire**의 공개 공유 링크를 인식합니다. 이런 링크는 바로 다운로드됩니다. 비공개 파일, 로그인이 필요한 링크, 요청이 제한된 공유는 브라우저에서 링크를 열고 거기서 다운로드하세요.

## 여러 링크 한 번에 추가하기

Transfers → +는 붙여넣은 목록이나 `.txt` 파일을 읽고, Review 화면에서 원하는 항목을 체크하게 한 뒤 한 번에 추가합니다. 자세한 방법은 [여러 링크 한 번에 추가하기](/maglev/docs/guides/multiple-links)에 있습니다.

직접 링크 오류에 대해서는 [링크 및 파일 오류 메시지](/maglev/docs/errors/links-and-files)를 참고하세요.
