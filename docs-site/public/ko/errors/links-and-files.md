# 링크 및 파일 오류 메시지

_직접 파일 링크, 클라우드 공유 링크, HLS 및 DASH 스트림, 만료된 다운로드, 차단된 서버 응답에 대한 Maglev의 오류 메시지를 해결하세요._

직접 파일 링크, 클라우드 공유 링크, 스트림을 다운로드할 때 표시될 수 있는 메시지입니다.

관련: [파일, 링크와 일괄 다운로드](/maglev/docs/guides/files-and-links)

## 메시지

### The server returned an error

웹사이트가 파일 대신 오류 코드로 응답했습니다.

**해야 할 일:** 나중에 다시 시도하거나, Maglev 브라우저에서 링크를 열어 주소가 바뀌었는지 확인하세요.

Code: HTTP_STATUS

### This link needs a sign-in

서버가 Maglev에 이 파일을 내려주기 전에 계정이나 로그인을 요구합니다.

**해야 할 일:** 브라우저에서 페이지를 열고 로그인한 뒤, 사이트가 제공하면 새 다운로드 링크를 복사하세요.

Code: AUTH_REQUIRED

### The site refused this link

서버가 다운로드 요청을 차단했습니다.

**해야 할 일:** Maglev 브라우저에서 페이지를 열고 거기서 다운로드를 시작하세요.

Code: LINK_REFUSED

### This download link expired

임시 다운로드 링크는 짧은 시간이 지나면 작동하지 않습니다.

**해야 할 일:** **Update link**를 눌러 새 링크를 붙여넣거나, **Start over**를 눌러 처음부터 다운로드하세요.

Code: LINK_EXPIRED

### The file changed on the server

이 링크의 파일이 Maglev가 다운로드를 시작했던 파일과 다릅니다.

**해야 할 일:** **Start over**를 눌러 새 복사본을 깔끔하게 다운로드하세요.

Code: FILE_CHANGED

### Not a file

링크가 다운로드 가능한 파일 대신 웹 페이지를 열었습니다.

**해야 할 일:** Maglev 브라우저에서 열어 페이지에서 파일이나 동영상을 찾으세요.

Code: NOT_A_FILE

### File check failed

다운로드한 파일이 예상 체크섬과 일치하지 않았습니다.

**해야 할 일:** 파일을 다시 다운로드해 보세요.

Code: CHECKSUM_MISMATCH

### Download stopped responding

오랫동안 데이터가 오지 않아 Maglev가 다운로드를 일시정지했습니다.

**해야 할 일:** 연결을 확인하고 **Resume**을 누르세요.

Code: STALLED

### Link tried to reach your local network

Maglev가 홈 네트워크의 기기를 가리키는 리디렉션을 차단했습니다.

**해야 할 일:** 다시 시도하기 전에 링크 출처를 확인하세요.

Code: LOCAL_REDIRECT

### Link blocked

Maglev가 이 주소를 열거나 다운로드하지 않았습니다.

**해야 할 일:** 링크가 `http://` 또는 `https://`로 시작하는지 확인하세요.

Code: BLOCKED

### This share link isn't supported

Maglev는 이런 종류의 클라우드 공유 링크를 자동으로 읽을 수 없습니다.

**해야 할 일:** Maglev 브라우저에서 열고 파일을 직접 다운로드하세요.

Code: SHARE_UNSUPPORTED

### This share link is private

파일이나 폴더가 로그인한 사용자에게만 공개되어 있습니다.

**해야 할 일:** 볼 권한이 있는지 확인하거나 브라우저에서 여세요.

Code: SHARE_PRIVATE

### Too many requests to this cloud site

클라우드 호스트가 이 링크의 다운로드 속도를 일시적으로 제한했습니다.

**해야 할 일:** 잠시 기다린 뒤 **Resume**을 누르세요.

Code: SHARE_RATE_LIMITED

### Protected stream

이 동영상 또는 오디오 스트림은 DRM 보호를 사용하므로 저장할 수 없습니다.

**해야 할 일:** Maglev는 DRM 보호를 우회하지 않습니다.

Code: STREAM_PROTECTED

### Stream format isn't supported

Maglev는 이 스트림 형식을 저장할 수 없습니다.

**해야 할 일:** 다른 화질을 시도하거나 Maglev 브라우저에서 페이지를 여세요.

Code: STREAM_UNSUPPORTED

### Couldn't combine video and sound

두 부분 모두 다운로드되었지만 하나의 파일로 합치는 데 실패했습니다.

**해야 할 일:** 다른 화질을 시도하거나 저장 공간을 확보하세요.

Code: MUX_FAILED

### No app can open this file

이 파일 형식을 처리하도록 등록된 앱이 휴대폰에 없습니다.

**해야 할 일:** 파일 관리자에서 파일을 찾거나, 이 파일을 열 수 있는 앱을 설치하세요.

Code: NO_APP
