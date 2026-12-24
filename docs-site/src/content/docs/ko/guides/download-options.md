---
title: "동영상 다운로드 옵션"
description: "동영상 링크 하나의 Download options에 있는 모든 선택지: 무엇을 저장할지, 화질, 음성 형식, 자막, 파일 이름, 폴더를 설명합니다."
sidebar:
  order: 4
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Download options</strong>는 동영상 하나에 대한 모든 선택지입니다: 저장할 것, 화질, 음성 형식, 자막, 이름, 폴더.
</div>

**Download options**는 동영상 링크 하나에 대한 모든 선택지를 담으며, Quick 카드의 **More options**나 링크 자체에서 엽니다. Maglev는 페이지를 읽고 페이지가 제공하는 것만 보여 줍니다. Quick 카드는 [동영상과 오디오](/maglev/docs/guides/video-and-audio)를 참고하세요.

## 저장할 것

목록 위의 스위치는 무엇을 저장할지 고릅니다: **Video**는 영상과 소리를, **Audio**는 소리만, **Photo**는 게시물의 사진을, **All**은 게시물의 모든 사진과 동영상을 저장합니다. 페이지가 가진 종류만 표시됩니다. 음악 링크는 **Audio**로, 사진 게시물은 **Photo**로, 사진과 동영상이 있는 게시물은 **All**로 열립니다.

## 동영상 화질

**Video** 아래의 각 행은 사이트가 제공하는 화질 하나입니다(예: **1080p · 252 MB**). 숫자만 있으면 사이트가 알려 준 값이고, **~**는 비트레이트와 길이로 추정한 값입니다. HDR 버전은 별도 행(**1080p HDR**)입니다. Maglev는 설정한 Video quality에 맞춰 표준 행을 자동으로 고릅니다.

## 소리와 형식

**Audio**의 **Sound quality**는 페이지가 제공하는 소리 전용 파일을 비트레이트별로 묶어 나열합니다: **160 kbps · Best · 4.1 MB**, **Lossless (FLAC) · 31 MB**, 비트레이트를 모르면 **Audio · 3 MB**. 행이 여러 개면 맨 위에 **Best**, 맨 아래에 **Smallest**가 표시됩니다.

**Format**은 저장될 형식을 고릅니다: **Best quality**, **Original**, **Opus**, **M4A**, **MP3**. **Best quality**는 최고 음질을 그대로 저장합니다. Opus는 Opus로, AAC는 M4A로, MP3·FLAC·WAV는 그대로 유지됩니다. **Original**은 사이트의 원본 파일을 유지합니다. **Opus**와 **M4A**는 페이지에 해당 소리가 있을 때만 나타나며, 설정한 형식이 없으면 Maglev가 재생 가능한 가장 가까운 형식을 골라 그 사실을 알려 줍니다.

**MP3 bitrate**는 **MP3**일 때만 나타납니다: **Variable**, **320 kbps**, **256 kbps**, **192 kbps**, **128 kbps**, **96 kbps**. **Variable**은 소리에 맞춰 비트레이트를 조절합니다. 원본보다 높은 고정 비트레이트는 더 좋은 것이 아니라 용량만 커진다고 표시됩니다. Opus에는 일부 차량 스테레오와 오래된 플레이어에서 재생되지 않을 수 있다는 경고가 붙습니다.

소리 전용 파일이 없으면 **Audio**에 **Audio only** 행 하나가 표시되고 소리를 동영상에서 뽑아냅니다. 이 경우 **Format**은 **M4A**와 **MP3**만 제공합니다.

## 음성 언어

**Video**의 **Sound** 섹션은 소리가 제공하는 것을 담습니다. **Sound language**는 음성 트랙이 여러 개일 때 나타나며, 누르면 시트에서 고를 수 있습니다. **Sound quality**는 소리에 여러 버전이 있고 파일이 소리를 유지하는 경우 **Normal**, **Small** 같은 칩과 함께 나타납니다. **Normal**은 소리를 더 많이 유지하고, **Small**은 공간을 아낍니다. **Audio**에는 대신 자체 **Sound quality** 행이 있습니다.

## 자막

**Subtitles**는 사이트가 자막을 제공할 때 **Video**에 나타납니다. **Save subtitles**는 켜기 전까지 꺼져 있으며, 고른 각 언어는 동영상 옆에 별도 파일로 저장됩니다. [Settings → Video sites](/maglev/docs/settings#video-sites)에서 **Put subtitles, cover and chapters in the video**를 켜면 합쳐진 동영상 파일 안에도 자막이 들어갑니다. **Languages**는 **Subtitle languages** 시트를 엽니다: 사이트 자체 트랙, 그다음으로 실수가 있을 수 있는 **Made automatically** 트랙이 나옵니다. 원하는 만큼 체크하고 **Done**을 누르세요. 하나 이상 고를 때까지 Download는 기다립니다.

## 파일 이름과 폴더

**File name**은 저장될 파일의 이름이며 입력란 끝에 확장자가 붙습니다. Maglev는 동영상 제목과 고른 행을 바탕으로 이름을 제안하며, 직접 입력한 이름은 화질을 바꿔도 유지됩니다. 슬래시는 넣지 말고 비어 있으면 채워 주세요. **Photo**와 **All**에서는 각 항목이 게시물에서의 순번을 이름으로 받습니다. **Save to**는 파일이 갈 위치를 보여 줍니다: 기본 폴더, Videos나 Music 같은 유형 폴더, 또는 직접 고른 폴더이며, 고른 폴더는 다음을 위해 저장된 폴더에 남습니다.

## 재생 목록 폴더와 번호

재생 목록 링크는 이 화면이 아니라 **Choose videos**를 엽니다. 그곳에서 [Settings → Video sites](/maglev/docs/settings#video-sites)가 두 가지를 정합니다: **Playlists get their own folder**는 재생 목록이나 앨범을 이름이 같은 폴더에 저장하고, **Number files in playlist order**는 각 파일을 `01 - Title`처럼 순번으로 시작합니다. 둘 다 기본적으로 켜져 있습니다.

## Download와 Add to queue

**Download**는 위의 선택지로 파일을 시작합니다. **Add to queue**는 일시정지된 상태로 추가합니다. Transfers의 **Not started** 아래에서 기다리며 **Start all**이나 해당 항목의 **Start**를 누를 때까지 대기합니다. **Photo**와 **All**에는 **Download**만 표시됩니다. 여러 항목은 재생 목록 대기열을 통해 차례로 저장됩니다. 버튼 위의 **You'll get**은 화질, 소리, 자막, 크기를 다시 보여 줍니다.

## 기본값의 출처

이 화면은 Settings → Video sites의 **Save as**, **Video quality**, **Sound language**, **Audio quality**, **Audio format**, **MP3 bitrate**, 그리고 임베드 스위치에서 시작합니다. 자막 언어는 Settings → Subtitles에서 시작합니다. 여기서 바꾼 값은 이 다운로드에만 적용되며, 설정의 값은 다음 링크를 위해 그대로 남습니다.
