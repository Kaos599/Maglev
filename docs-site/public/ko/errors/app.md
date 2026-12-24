# 앱 시작 오류 메시지

_Maglev에 The downloader didn't start가 표시될 때의 오류 메시지를 해결합니다. 네이티브 라이브러리 누락, 저장 공간 부족, Android 시작 실패를 다룹니다._

Maglev가 다운로더를 시작할 수 없을 때 표시되는 메시지입니다.

관련: [다운로더가 시작되지 않을 때](/maglev/docs/troubleshooting/app-wont-start)

## 메시지

### The downloader didn't start

앱의 네이티브 다운로더 부분을 불러오지 못했습니다.

**해야 할 일:** **Start the downloader**를 누르세요. 계속 그러면 휴대폰에 맞는 APK를 다시 설치하세요.

관련: [앱이 시작되지 않을 때](/maglev/docs/troubleshooting/app-wont-start)

Code: ENGINE_UNAVAILABLE

### The downloader isn't running

다운로더가 시작을 마치기 전에 Maglev가 다운로드를 추가하려고 했습니다.

**해야 할 일:** **Start the downloader**를 누른 뒤 다시 시도하세요.

관련: [앱이 시작되지 않을 때](/maglev/docs/troubleshooting/app-wont-start)

Code: NOT_INITIALIZED
