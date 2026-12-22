# Mensagens de erro de torrent

_Resolva mensagens de erro ao adicionar ou baixar um torrent ou link magnet no Maglev, incluindo links inválidos, falhas de tracker e peers travados._

Mensagens que você pode ver ao adicionar um link magnet ou arquivo `.torrent`, ou enquanto um torrent roda.

Relacionado: [Torrents e links magnet](/maglev/docs/guides/torrents) · [Velocidade, fila e compartilhamento](/maglev/docs/guides/speed-and-seeding)

## Mensagens

### That link is not a valid torrent

O link magnet ou o arquivo `.torrent` está incompleto ou ilegível.

**O que fazer:** Copie o link magnet completo ou baixe o arquivo `.torrent` de novo.

Code: INVALID_SOURCE

### Couldn't read that file

Não foi possível abrir ou interpretar o arquivo `.torrent`.

**O que fazer:** Baixe o arquivo `.torrent` de novo e compartilhe-o ou abra-o com o Maglev.

Code: FILE_UNREADABLE

### Already in your list

Este torrent já está em Transfers.

**O que fazer:** Abra-o em Transfers em vez de adicioná-lo de novo.

Code: DUPLICATE

### No peers answered with the file list

O Maglev esperou que alguém compartilhando este torrent enviasse a lista de arquivos, e ninguém respondeu.

**O que fazer:** Deixe-o rodando por alguns minutos, verifique sua rede ou VPN, ou tente um torrent com mais peers.

Code: METADATA_TIMEOUT

### Tracker problem

Um tracker não respondeu ou retornou um erro.

**O que fazer:** Torrents ainda podem encontrar peers por outros trackers ou pelo DHT. Veja a aba **Trackers** para detalhes.

Code: TRACKER

### Files are missing

Os arquivos baixados foram movidos, renomeados ou apagados fora do Maglev.

**O que fazer:** Toque em **Recheck** se você os moveu de volta, ou remova o torrent.

Code: FILES_MISSING
