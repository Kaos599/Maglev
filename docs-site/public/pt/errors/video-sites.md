# Mensagens de erro de sites de vídeo

_Resolva erros quando o Maglev lê ou baixa de sites de vídeo, incluindo links não suportados, pedidos de login, limites de requisições e vídeos bloqueados._

Encontre a mensagem que o Maglev mostrou ao verificar ou baixar um link de vídeo.

Relacionado: [Vídeos e áudio](/maglev/docs/guides/video-and-audio) · [Entrar para vídeos só de conta](/maglev/docs/guides/sign-in)

## Mensagens

### No video Maglev can read here. Open it in Maglev's browser to find the video.

O leitor de vídeo do Maglev não reconheceu um vídeo suportado neste link.

**O que fazer:** Abra o link na aba **Browser** do Maglev, reproduza o vídeo e confira **Find videos**.

Code: SITE_NOT_SUPPORTED

### This site only shows this video to people who are signed in.

O site esconde este vídeo atrás de uma verificação de conta.

**O que fazer:** Entre em **Settings → Video sites → Sites that use your account**, depois tente de novo. Abas privadas não enviam cookies da conta.

Code: SITE_NEEDS_LOGIN

### Couldn't read this video. Try again.

O Maglev não conseguiu terminar de ler os detalhes do vídeo neste site.

**O que fazer:** Toque em **Try again**. Se ainda falhar, execute **Settings → Video sites → Update now**.

Code: SITE_FAILED

### There's no video in this post. Open it in Maglev's browser to see it.

Este link aponta para uma publicação sem vídeo para baixar (por exemplo, apenas texto ou imagens).

**O que fazer:** Abra a página na aba **Browser** do Maglev para ver o que há nela.

Code: SITE_NO_VIDEO

### The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.

O site só ofereceu formatos de vídeo que o Maglev não consegue salvar agora.

**O que fazer:** Atualize o suporte a vídeos em **Settings → Video sites**, ou abra a página na aba **Browser** do Maglev.

Code: SITE_NO_FORMAT

### Video sites aren't available in this build.

O suporte a sites de vídeo está ausente ou desativado nesta versão do Maglev.

**O que fazer:** Instale um APK oficial de uma versão em [Instalar o Maglev](/maglev/docs/start/install).

Code: VIDEO_SITES_UNAVAILABLE

### Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.

O leitor de vídeo incluído é mais antigo do que o site exige agora.

**O que fazer:** Conecte-se ao Wi-Fi e deixe o Maglev atualizar sozinho, ou toque em **Update now** em **Settings → Video sites**.

Code: VIDEO_SITES_OUTDATED

### This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.

Este site entrega o vídeo em pequenos pedaços de stream em vez de um arquivo direto.

**O que fazer:** Abra a página na aba **Browser** do Maglev, aperte play e toque no vídeo dentro de **Find videos**.

Code: SITE_STREAM_ONLY

### The site locks this video, so Maglev can't save it.

O vídeo usa proteção DRM e não pode ser salvo.

**O que fazer:** O Maglev não contorna a proteção DRM.

Code: SITE_PROTECTED

### It may be private, removed or blocked where you are.

O vídeo pode ser privado, ter sido excluído ou estar bloqueado na sua região.

**O que fazer:** Abra o link em um navegador para confirmar que ele ainda é público e está disponível.

Code: SITE_UNAVAILABLE

### Try again once it's out.

Este vídeo ou estreia ainda não começou.

**O que fazer:** Espere até que seja publicado e tente de novo.

Code: SITE_UPCOMING

### Maglev can save it once the stream has ended.

Esta é uma transmissão ao vivo ativa.

**O que fazer:** Espere a transmissão terminar e tente de novo.

Code: STREAM_LIVE

### It's empty, or every video in it is private or removed.

A playlist não tem vídeos públicos que o Maglev consiga ler.

**O que fazer:** Confira em um navegador se a playlist é pública e contém vídeos.

Code: PLAYLIST_EMPTY

### The site didn't answer in time. Try again.

O site demorou demais para responder.

**O que fazer:** Verifique sua conexão com a internet e toque em **Try again**.

Code: READ_TIMEOUT

### Maglev doesn't read video from addresses on your own network.

O Maglev não busca páginas de vídeo em endereços da sua rede doméstica.

**O que fazer:** Use um link público da internet, ou abra endereços locais diretamente se precisar.

Code: LAN_ADDRESS

### Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.

O Snapchat mudou o site e o leitor não consegue lê-lo agora.

**O que fazer:** Espere a atualização automática do suporte a vídeos do Maglev e tente de novo mais tarde.

Code: SITE_SNAPCHAT_DOWN

### Snapchat stories and profiles can't be saved.

Stories e perfis do Snapchat não são suportados.

**O que fazer:** Tente um link direto de vídeo do Spotlight.

Code: SITE_SNAPCHAT_STORY

### Your account can't watch this video. It may be for members only or private.

Sua conta conectada não tem permissão para ver este vídeo.

**O que fazer:** Confirme em um navegador que sua conta consegue assisti-lo.

Code: SITE_SIGN_IN_REFUSED

### YouTube blocked this video even with your account. Signing in again won't help. Try again later.

O site bloqueou o pedido mesmo com sua conta conectada.

**O que fazer:** Tente outra rede ou desligue sua VPN e tente de novo.

Code: SITE_BLOCKED_WITH_SIGN_IN

### YouTube is limiting your account or connection for up to an hour. Try again later.

O site desacelerou temporariamente os pedidos da sua conta ou rede.

**O que fazer:** Espere um pouco antes de tentar de novo, ou desligue sua VPN.

Code: SITE_RATE_LIMITED

### Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser.

Abas de navegação privada nunca enviam nem salvam cookies da conta.

**O que fazer:** Use uma aba normal ou **Settings → Video sites → Sites that use your account**.

Code: SIGN_IN_PRIVATE

### Maglev's browser can't share its sign-in on this phone.

O Maglev não conseguiu concluir o login neste site em seu navegador integrado.

**O que fazer:** Importe um arquivo de cookies em **Settings → Video sites → Sites that use your account** apenas se confiar na origem.

Code: SIGN_IN_BROWSER_UNSUPPORTED

### This site only shows this video to people who are signed in.

Nenhuma sessão de login salva foi encontrada para este site.

**O que fazer:** Entre em **Settings → Video sites → Sites that use your account**.

Code: SIGN_IN_MISSING

### Maglev can't open the cookies file you imported any more.

O arquivo de cookies selecionado não pôde ser lido.

**O que fazer:** Escolha um arquivo `.txt` de cookies válido e tente de novo.

Code: SIGN_IN_FILE_UNREADABLE

### Maglev couldn't use your account just now. Try again.

O suporte a login de conta não está disponível agora.

**O que fazer:** Reinicie o Maglev ou verifique se há uma atualização do app.

Code: SIGN_IN_UNAVAILABLE

### Connect to the internet, then try again.

O Maglev não conseguiu alcançar o site com sua conexão atual.

**O que fazer:** Verifique seu Wi-Fi, dados móveis ou VPN e toque em **Try again**.

Code: NETWORK

### YouTube needs a part of Maglev that doesn't run on this phone. Reinstalling Maglev may fix it.

O auxiliar necessário para ler a página deste site parou inesperadamente.

**O que fazer:** Tente de novo e atualize o suporte a vídeos em **Settings → Video sites**.

Code: SITE_JS_ENGINE_FAILED

### This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead.

Code: SITE_BLOCKS_READER
