# 동영상과 오디오 다운로드하기

_Android용 Maglev에서 동영상 화질과 음성 언어를 고르고, Audio only 형식(Best quality, Original, Opus, M4A, MP3)으로 태그와 커버 아트를 저장하는 법을 알아보세요._

**빠른 답변:** 동영상 링크를 공유하거나 붙여넣고, 화질 또는 **Audio only**를 고른 뒤 **Download**를 누르세요. 음악 링크는 Audio 화면으로 열립니다.

  ![동영상 사이트 설정: When you share a link, Save as Video 또는 Audio, 1080p가 선택된 Video quality 칩, Sound language.](/maglev/docs/screens/video-and-audio-01-video-sites.webp)

Maglev는 동영상 지원(yt-dlp)을 사용해 공개된 동영상 및 음악 페이지를 읽습니다. 링크를 공유하거나 붙여넣으면 현재 앱 위에 간단한 카드가 열려, 하던 일을 멈추지 않고 화질을 고르고 다운로드를 시작할 수 있습니다. 형식, 음성 언어, 파일 이름, 폴더를 직접 제어하려면 **More options**를 누르세요.

## 동영상 화질과 음성 언어

Maglev는 해당 동영상에 대해 사이트가 실제로 제공하는 화질을 나열합니다. 모바일 데이터를 아끼기 위한 낮은 해상도부터 사용 가능한 가장 높은 공개 트랙까지 선택할 수 있습니다. 동영상에 여러 음성 언어가 포함되어 있으면 **More options** 화면에서 원하는 트랙을 골라 시작할 수 있습니다.

사이트가 Maglev의 이름 목록에 없으면, Maglev는 짧게(약 20초) 살펴보며 동영상 지원이 그래도 해당 사이트를 읽을 수 있는지 확인합니다. 직접 동영상을 찾지 못하면 내장 **Browser** 탭에서 페이지를 열어 동영상을 재생하고 **Find videos**에서 저장할 수 있도록 제안합니다.

## Audio only와 음악 링크

음악 링크(예: YouTube Music, SoundCloud, JioSaavn)는 기본적으로 **Audio** 화면으로 열립니다. 동영상 링크라도 **Audio only**로 전환하면 소리만 저장할 수 있습니다.

속도를 위해, 그리고 품질 손실 없이 **Original** 오디오 트랙을 유지하거나, **Settings → Video sites**에서 선택한 비트레이트로 **Opus**, **M4A**, **MP3**로 변환할 수 있습니다. MP3로 변환하면 다운로드가 끝날 때 휴대폰이 파일을 인코딩하느라 조금 더 걸립니다. 사이트가 제공하는 경우 Maglev는 곡 태그와 커버 아트를 저장된 파일에 기록합니다.

## SoundCloud 링크는 어떻게 Maglev에 추가하나요?

SoundCloud는 Maglev가 지원하는 음악 사이트 목록에 포함되어 있어 곡 링크가 Video가 아닌 Audio로 열리며, YouTube Music과 JioSaavn 링크도 같은 방식으로 동작합니다. Maglev는 페이지를 읽고 제공되는 음원을 나열한 뒤, 선택한 품질과 형식으로 저장합니다.

1. SoundCloud 링크를 공유하거나 붙여넣습니다. 곡, 앨범, 세트 링크는 음악으로 읽히고, 프로필이나 피드 링크는 다른 링크와 똑같이 처리됩니다.
2. 카드가 **Audio**로 열리고 받게 될 내용을 보여 줍니다. **More options**를 눌러 음질과 형식을 고르세요.
3. MP3로 저장하려면 **MP3**와 비트레이트를 선택합니다.
4. **Download**를 누릅니다.

앨범이나 세트 링크는 먼저 **Choose videos** 화면을 엽니다. 원하는 곡을 체크한 뒤 품질을 고르세요. Bandcamp와 Audiomack도 음악 사이트입니다. 형식 선택지는 페이지가 제공하는 범위에서 **Best quality**, **Original**, **Opus**, **M4A**, **MP3**입니다.

## 자동 업데이트

동영상 사이트는 페이지를 자주 바꿉니다. Maglev는 Wi-Fi에서 동영상 지원을 자동으로 업데이트하므로 앱 전체 업데이트를 기다리지 않아도 링크가 계속 작동합니다. 사이트가 갑자기 작동하지 않으면 **Settings → Video sites**를 열고 **Check now** 또는 **Update now**를 누르세요.

## 무엇을 저장하나요

Maglev는 주문형 스트림을 포함해 공개 동영상과 오디오를 저장합니다. 일부 사이트는 페이지가 바뀌어 동영상 지원이 업데이트될 때까지 작동하지 않습니다. 라이브 스트림과 DRM으로 보호된 동영상은 사이트 자체 플레이어에서 재생되며, Maglev는 그 보호를 존중합니다.
