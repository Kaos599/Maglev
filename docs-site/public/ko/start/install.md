# Android에 Maglev 설치하기

_Android 7.0 이상에서 1분 안에 Maglev를 설치하세요. 휴대폰 아키텍처에 맞는 APK를 고르고, 서명 키를 확인하고, 계속 업데이트하는 방법을 알아봅니다._

**빠른 답변:** Maglev-v1.7-universal.apk를 다운로드하고(Android 7.0 이상 휴대폰이면 모두 작동), 파일을 열어 **Install**을 누르세요. 무료이며 오픈소스이고 계정이 필요 없습니다.

## 4단계로 설치하기

1. [Maglev 다운로드 페이지](https://harshdayal.dev/maglev#install) 또는 [GitHub의 최신 릴리스](https://github.com/Kaos599/Maglev/releases/latest)를 엽니다.
2. 휴대폰에 권장되는 APK를 다운로드합니다(대부분의 휴대폰은 `arm64-v8a`를 사용하며, 잘 모르겠으면 `universal`을 선택하세요).
3. 다운로드한 파일을 열고 **Install**을 누릅니다. Android가 요청하면 브라우저나 파일 관리자에서 해당 출처의 앱 설치를 허용하세요.
4. **Maglev**를 열고 첫 실행 화면을 따라 알림을 허용하고 다운로드 폴더를 선택합니다.

## 공식 출처만 신뢰하세요

Maglev는 [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) 또는 [harshdayal.dev/maglev](https://harshdayal.dev/maglev)에서만 설치하세요.

Maglev는 휴대폰, 태블릿, Chromebook, 에뮬레이터에서 실행되는 Android 앱이며 Android 7.0 이상이 필요합니다. Android 앱이 유일한 공식 Maglev입니다.

## 업데이트

Maglev 안에서 **Settings → Updates → Check for updates**를 열면 새 릴리스를 설치할 수 있습니다. 동영상 지원(yt-dlp)은 **Settings → Video sites**에서 Wi-Fi로 따로 업데이트됩니다.

## 고급 옵션

  ### 어떤 APK 파일을 골라야 하나요? (더 작은 다운로드)

GitHub의 각 릴리스에는 네 개의 파일이 포함됩니다. 현재 버전: **1.7**.

        파일
        선택 기준

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainium으로 자동 업데이트

Obtainium을 사용한다면 이 저장소 URL을 추가해 릴리스를 자동으로 추적하세요:

  ```
https://github.com/Kaos599/Maglev
```

  ### 파일이 정품인지 확인하기 (SHA-256 지문)

모든 공식 Maglev APK는 동일한 인증서로 서명됩니다. SHA-256 지문은 다음과 같습니다:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

GitHub 릴리스 페이지의 SHA256SUMS와 파일 해시를 비교하거나 apksigner verify --print-certs &lt;file.apk&gt;를 실행해도 됩니다.
