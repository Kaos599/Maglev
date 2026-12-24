# Torrents e links magnet

_Saiba o que são links magnet e arquivos .torrent, como escolher arquivos individuais antes de baixar no Maglev e como controlar o compartilhamento (seeding)._

**Resposta rápida:** Toque em qualquer link magnet ou arquivo .torrent (ou compartilhe-o com o Maglev), marque apenas os arquivos que quiser e toque em **Download**.

## O que é um torrent ou link magnet?

Um **torrent** baixa um arquivo de outras pessoas que já o têm (**peers**) em vez de um site central. Um **link magnet** é um link curto que diz ao Maglev qual torrent encontrar. O Maglev não hospeda arquivos; se um download é legal depende do conteúdo e do seu país.

## Adicionar um torrent

1. Toque em um link magnet ou arquivo `.torrent` em qualquer lugar, ou compartilhe-o com o **Maglev**.
2. Espere um pouco a lista de arquivos carregar, se for um link magnet.
3. Marque apenas os arquivos que você quer salvar.
4. Confira a pasta de destino e toque em **Download**.

Você também pode abrir **Transfers → +** para colar um link magnet ou escolher um arquivo `.torrent` salvo no celular.

## Gerenciar um torrent

Toque em um torrent concluído em **Transfers** para abrir seus arquivos na hora. Para um torrent ativo ou pausado, abra-o para ver:

- **Files:** progresso por arquivo e o que está selecionado.
- **Peers** e **Trackers:** a quem você está conectado e o status dos trackers.
- **Pieces:** quais partes do arquivo já chegaram.
- **Recheck:** verifica os arquivos no armazenamento se algo foi movido ou parece errado.
- **Copy magnet:** copia o link magnet para a área de transferência.

## Controlar dados móveis e compartilhamento

- Ative **Stop when done** ou limite a velocidade de upload em [Velocidade e compartilhamento](/maglev/docs/settings#speed).
- Ative **Only download over a VPN** ou **Wi-Fi only** em [Rede](/maglev/docs/settings#network).
- Configure portas, DHT e criptografia em [Rede avançada](/maglev/docs/settings#advanced-network).

Não conhece alguma dessas palavras? Consulte o [Glossário](/maglev/docs/reference/glossary).

## Por que meu torrent travou?

Um torrent fica travado quando não há ninguém de quem baixar, quando uma regra o segura ou quando ele espera a vez. O Maglev indica qual é o caso na linha ou na página do torrent: No one sharing, Waiting for Wi-Fi, Queued, Storage full ou Needs your choice.

- **Connecting to peers or Waiting for peers:** ainda não chegam dados. Um torrent precisa de pelo menos uma pessoa compartilhando, então deixe-o rodando ou tente outra cópia.
- **No one sharing:** nenhum peer tem os arquivos, ou um magnet não encontrou ninguém para enviar a lista de arquivos. Deixe-o rodando e defina quanto tempo o Maglev espera em **Settings → Speed and sharing → Stop a stuck torrent after**. Alguns torrents listados não são mais compartilhados; a página do site ou o arquivo `.torrent` ainda pode funcionar.
- **Queued:** só rodam tantos torrents de uma vez quanto **Active downloads** permitir (3 por padrão). Espere ou aumente esse número em **Settings → Speed and sharing**.
- **Waiting for Wi-Fi, VPN, charger, battery or your schedule:** a linha indica a regra. Altere em **Settings → Network**, **Power** ou **Scheduling**, ou toque em **Resume anyway** quando a opção aparecer.
- **Storage full:** libere espaço e retome.
- **Needs your choice or Files changed:** abra o torrent e toque em **Recheck**, ou escolha a pasta de novo.
- **Checking files or Moving files:** o Maglev está trabalhando; a barra mostra o progresso.

Um tracker fora do ar não para um torrent sozinho: o DHT e outros trackers ainda podem encontrar peers, e a aba **Trackers** mostra o status de cada um.

## Onde ficam salvos meus arquivos de torrent?

Os torrents são salvos na mesma pasta de downloads que todo o resto: `Download/Maglev` por padrão, e depois uma pasta de tipo quando **Sort by type** está ativado. Um torrent com vários arquivos ganha uma pasta própria com o nome dele, e o maior arquivo que você marcou define a pasta de tipo.

A linha Save to em **Add torrent** mostra o destino exato antes de você tocar em **Download**. Depois, abra o torrent em **Transfers** e a página dele mostra a pasta com **Open folder**. **Settings → Storage** altera a pasta padrão, e uma pasta escolhida para um torrent é usada como está.

## Como destravar

Torrents precisam de pelo menos uma pessoa compartilhando os arquivos. Se um torrent nunca começa ou perde os arquivos, consulte [Mensagens de erro de torrent](/maglev/docs/errors/torrents) ou [Problemas comuns](/maglev/docs/troubleshooting/common-problems).
