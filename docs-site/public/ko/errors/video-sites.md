# 동영상 사이트 오류 메시지

_지원하지 않는 링크, 로그인 요청, 속도 제한, 차단된 동영상 등 Maglev가 동영상 사이트를 읽거나 다운로드할 때 발생하는 오류를 해결하세요._

동영상 링크를 확인하거나 다운로드하는 동안 Maglev가 표시한 메시지를 찾아보세요.

관련: [동영상과 오디오](/maglev/docs/guides/video-and-audio) · [계정 전용 동영상 로그인](/maglev/docs/guides/sign-in)

## 메시지

### No video Maglev can read here. Open it in Maglev's browser to find the video.

Maglev의 동영상 리더가 이 링크에서 지원되는 동영상을 찾지 못했습니다.

**해야 할 일:** Maglev의 **Browser** 탭에서 링크를 열고 동영상을 재생한 뒤 **Find videos**를 확인하세요.

Code: SITE_NOT_SUPPORTED

### This site only shows this video to people who are signed in.

사이트가 계정 확인을 거쳐야만 이 동영상을 보여 줍니다.

**해야 할 일:** **Settings → Video sites → Sites that use your account**에서 로그인한 뒤 다시 시도하세요. 시크릿 탭은 계정 쿠키를 전송하지 않습니다.

Code: SITE_NEEDS_LOGIN

### Couldn't read this video. Try again.

Maglev가 이 사이트에서 동영상 정보를 끝까지 읽지 못했습니다.

**해야 할 일:** **Try again**을 누르세요. 그래도 실패하면 **Settings → Video sites → Update now**를 실행하세요.

Code: SITE_FAILED

### There's no video in this post. Open it in Maglev's browser to see it.

이 링크는 다운로드할 수 있는 동영상이 없는 게시물을 가리킵니다(예: 텍스트나 이미지만 있는 경우).

**해야 할 일:** Maglev의 **Browser** 탭에서 페이지를 열어 무엇이 있는지 확인하세요.

Code: SITE_NO_VIDEO

### The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.

사이트가 현재 Maglev가 저장할 수 없는 동영상 형식만 제공했습니다.

**해야 할 일:** **Settings → Video sites**에서 동영상 지원을 업데이트하거나, Maglev의 **Browser** 탭에서 페이지를 여세요.

Code: SITE_NO_FORMAT

### Video sites aren't available in this build.

이 Maglev 빌드에서는 동영상 사이트 지원이 없거나 비활성화되어 있습니다.

**해야 할 일:** [Maglev 설치](/maglev/docs/start/install)에서 공식 릴리스 APK를 설치하세요.

Code: VIDEO_SITES_UNAVAILABLE

### Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.

앱에 포함된 동영상 리더가 사이트가 현재 요구하는 버전보다 오래되었습니다.

**해야 할 일:** Wi-Fi에 연결해 Maglev가 자동으로 업데이트하도록 하거나, **Settings → Video sites**에서 **Update now**를 누르세요.

Code: VIDEO_SITES_OUTDATED

### This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.

이 사이트는 동영상을 하나의 직접 파일이 아니라 작은 스트림 조각으로 보냅니다.

**해야 할 일:** Maglev의 **Browser** 탭에서 페이지를 열고 재생을 누른 뒤, **Find videos**에서 동영상을 누르세요.

Code: SITE_STREAM_ONLY

### The site locks this video, so Maglev can't save it.

동영상에 DRM 보호가 적용되어 저장할 수 없습니다.

**해야 할 일:** Maglev는 DRM 보호를 우회하지 않습니다.

Code: SITE_PROTECTED

### It may be private, removed or blocked where you are.

동영상이 비공개이거나 삭제되었거나, 거주 지역에서 차단되었을 수 있습니다.

**해야 할 일:** 브라우저에서 링크를 열어 여전히 공개되어 있고 볼 수 있는지 확인하세요.

Code: SITE_UNAVAILABLE

### Try again once it's out.

이 동영상이나 프리미어는 아직 시작되지 않았습니다.

**해야 할 일:** 공개될 때까지 기다린 뒤 다시 시도하세요.

Code: SITE_UPCOMING

### Maglev can save it once the stream has ended.

현재 진행 중인 라이브 스트림입니다.

**해야 할 일:** 스트림이 끝날 때까지 기다린 뒤 다시 시도하세요.

Code: STREAM_LIVE

### It's empty, or every video in it is private or removed.

재생목록에 Maglev가 읽을 수 있는 공개 동영상이 없습니다.

**해야 할 일:** 브라우저에서 재생목록이 공개되어 있고 동영상이 들어 있는지 확인하세요.

Code: PLAYLIST_EMPTY

### The site didn't answer in time. Try again.

웹사이트가 응답하는 데 너무 오래 걸렸습니다.

**해야 할 일:** 인터넷 연결을 확인하고 **Try again**을 누르세요.

Code: READ_TIMEOUT

### Maglev doesn't read video from addresses on your own network.

Maglev는 홈 네트워크의 주소에서 동영상 페이지를 가져오지 않습니다.

**해야 할 일:** 공용 인터넷 링크를 사용하거나, 필요하면 로컬 주소를 직접 여세요.

Code: LAN_ADDRESS

### Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.

Snapchat이 사이트를 바꿔서 리더가 지금은 읽을 수 없습니다.

**해야 할 일:** Maglev의 자동 동영상 지원 업데이트를 기다린 뒤 나중에 다시 시도하세요.

Code: SITE_SNAPCHAT_DOWN

### Snapchat stories and profiles can't be saved.

Snapchat 스토리와 프로필은 지원하지 않습니다.

**해야 할 일:** 대신 Spotlight 동영상의 직접 링크를 시도하세요.

Code: SITE_SNAPCHAT_STORY

### Your account can't watch this video. It may be for members only or private.

로그인한 계정에 이 동영상을 볼 권한이 없습니다.

**해야 할 일:** 브라우저에서 해당 계정으로 볼 수 있는지 확인하세요.

Code: SITE_SIGN_IN_REFUSED

### YouTube blocked this video even with your account. Signing in again won't help. Try again later.

계정에 로그인한 상태에서도 사이트가 요청을 차단했습니다.

**해야 할 일:** 다른 네트워크를 사용하거나 VPN을 끈 뒤 다시 시도하세요.

Code: SITE_BLOCKED_WITH_SIGN_IN

### YouTube is limiting your account or connection for up to an hour. Try again later.

사이트가 계정이나 네트워크의 요청을 일시적으로 제한했습니다.

**해야 할 일:** 잠시 기다린 뒤 다시 시도하거나 VPN을 끄세요.

Code: SITE_RATE_LIMITED

### Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser.

시크릿 탭은 계정 쿠키를 전송하거나 저장하지 않습니다.

**해야 할 일:** 일반 탭이나 **Settings → Video sites → Sites that use your account**를 사용하세요.

Code: SIGN_IN_PRIVATE

### Maglev's browser can't share its sign-in on this phone.

Maglev가 내장 브라우저에서 이 사이트의 로그인을 완료하지 못했습니다.

**해야 할 일:** 출처를 신뢰할 때만 **Settings → Video sites → Sites that use your account**에서 쿠키 파일을 가져오세요.

Code: SIGN_IN_BROWSER_UNSUPPORTED

### This site only shows this video to people who are signed in.

이 사이트에 저장된 로그인 세션이 없습니다.

**해야 할 일:** **Settings → Video sites → Sites that use your account**에서 로그인하세요.

Code: SIGN_IN_MISSING

### Maglev can't open the cookies file you imported any more.

선택한 쿠키 파일을 읽을 수 없습니다.

**해야 할 일:** 올바른 쿠키 `.txt` 파일을 선택하고 다시 시도하세요.

Code: SIGN_IN_FILE_UNREADABLE

### Maglev couldn't use your account just now. Try again.

지금은 계정 로그인 기능을 사용할 수 없습니다.

**해야 할 일:** Maglev를 다시 시작하거나 앱 업데이트를 확인하세요.

Code: SIGN_IN_UNAVAILABLE

### Connect to the internet, then try again.

Maglev가 현재 연결로 사이트에 접속하지 못했습니다.

**해야 할 일:** Wi-Fi, 모바일 데이터, VPN을 확인하고 **Try again**을 누르세요.

Code: NETWORK

### YouTube needs a part of Maglev that doesn't run on this phone. Reinstalling Maglev may fix it.

이 사이트의 페이지를 읽는 데 필요한 도우미가 예기치 않게 중단되었습니다.

**해야 할 일:** 다시 시도하고, **Settings → Video sites**에서 동영상 지원을 업데이트하세요.

Code: SITE_JS_ENGINE_FAILED

### This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead.

Code: SITE_BLOCKS_READER
