# Mensagens de erro de links e arquivos

_Resolva mensagens de erro de links diretos de arquivos, links de nuvem, streams HLS e DASH, downloads expirados e respostas de servidor bloqueadas no Maglev._

Mensagens que você pode ver ao baixar um link direto de arquivo, um link de compartilhamento na nuvem ou um stream.

Relacionado: [Arquivos, links e lotes](/maglev/docs/guides/files-and-links)

## Mensagens

### The server returned an error

O site respondeu com um código de erro em vez do arquivo.

**O que fazer:** Tente de novo mais tarde ou abra o link no navegador do Maglev para ver se ele mudou.

Code: HTTP_STATUS

### This link needs a sign-in

O servidor exige uma conta ou login antes de deixar o Maglev baixar este arquivo.

**O que fazer:** Abra a página no seu navegador, entre na conta e copie um link de download novo, se o site oferecer.

Code: AUTH_REQUIRED

### The site refused this link

O servidor bloqueou o pedido de download.

**O que fazer:** Abra a página no navegador do Maglev e inicie o download por lá.

Code: LINK_REFUSED

### This download link expired

Links temporários de download param de funcionar depois de um tempo.

**O que fazer:** Toque em **Update link** para colar um link novo, ou em **Start over** para baixar do início.

Code: LINK_EXPIRED

### The file changed on the server

O arquivo neste link é diferente do que o Maglev começou a baixar.

**O que fazer:** Toque em **Start over** para baixar a nova cópia do zero.

Code: FILE_CHANGED

### Not a file

O link abriu uma página web em vez de um arquivo para baixar.

**O que fazer:** Abra-o no navegador do Maglev para encontrar o arquivo ou vídeo na página.

Code: NOT_A_FILE

### File check failed

O arquivo baixado não correspondeu ao checksum esperado.

**O que fazer:** Tente baixar o arquivo de novo.

Code: CHECKSUM_MISMATCH

### Download stopped responding

Nenhum dado chegou por muito tempo e o Maglev pausou a transferência.

**O que fazer:** Verifique sua conexão e toque em **Resume**.

Code: STALLED

### Link tried to reach your local network

O Maglev bloqueou um redirecionamento para um dispositivo da sua rede doméstica.

**O que fazer:** Verifique a origem do link antes de tentar de novo.

Code: LOCAL_REDIRECT

### Link blocked

O Maglev se recusou a abrir ou baixar este endereço.

**O que fazer:** Confira se o link começa com `http://` ou `https://`.

Code: BLOCKED

### This share link isn't supported

O Maglev não consegue ler este tipo de link de nuvem automaticamente.

**O que fazer:** Abra-o no navegador do Maglev e baixe o arquivo diretamente.

Code: SHARE_UNSUPPORTED

### This share link is private

O arquivo ou a pasta é restrito a usuários conectados.

**O que fazer:** Confirme que você tem permissão para vê-lo, ou abra-o em um navegador.

Code: SHARE_PRIVATE

### Too many requests to this cloud site

A nuvem desacelerou temporariamente os downloads deste link.

**O que fazer:** Espere um pouco e toque em **Resume**.

Code: SHARE_RATE_LIMITED

### Protected stream

Este stream de vídeo ou áudio usa proteção DRM e não pode ser salvo.

**O que fazer:** O Maglev não contorna a proteção DRM.

Code: STREAM_PROTECTED

### Stream format isn't supported

O Maglev não consegue salvar este formato de stream.

**O que fazer:** Tente outra qualidade ou abra a página no navegador do Maglev.

Code: STREAM_UNSUPPORTED

### Couldn't combine video and sound

As duas partes baixaram, mas juntá-las em um arquivo falhou.

**O que fazer:** Tente outra qualidade ou libere espaço de armazenamento.

Code: MUX_FAILED

### No app can open this file

Nenhum app instalado no seu celular está registrado para abrir este tipo de arquivo.

**O que fazer:** Encontre o arquivo no gerenciador de arquivos ou instale um app que o abra.

Code: NO_APP
