---
title: "Gerenciar transferências e filas"
description: "Entenda o que cada cartão de Transfers do Maglev mostra e como filtrar, ordenar, pausar, retomar, repetir, reordenar, enfileirar e remover downloads no Android."
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> A aba <strong>Transfers</strong> lista cada download e torrent. Filtre, ordene, deslize, selecione, pause tudo ou enfileire o que deve começar depois.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="A aba Transfers depois da configuração: uma lista vazia com Add a link, Open a .torrent file e os atalhos Search e Browser." width="540" height="1200" loading="lazy" />
</figure>

A aba **Transfers** lista tudo o que você adicionou: torrents, downloads de link e tarefas de debrid, em uma única lista. Toque em um cartão para abrir a página dele.

## O que um cartão mostra

Cada cartão mostra o nome, uma barra de progresso e uma linha de status.

A esquerda da linha de status diz o que está acontecendo, com a porcentagem quando importa. A direita mostra um valor: a velocidade enquanto dados estão chegando, senão quanto já chegou (**320 MB of 2.1 GB**), senão o tamanho, senão um traço.

O botão do cartão é a única ação que cabe agora: **Pause**, **Resume**, **Open**, **Retry**, **Keep trying**, **Choose folder** ou **Change in Settings**. Um botão **Play** aparece quando o arquivo pode ser reproduzido enquanto baixa.

## O que as palavras de status significam

- **Downloading**: dados estão chegando. Quando o Maglev sabe quanto falta, a linha diz **12 min left**.
- **Connecting to peers**: nada chegou ainda. Quando peers se conectam, ela diz **Connected to N peers, waiting for data**.
- **Waiting for peers**: alguns dados chegaram, mas nada está chegando agora.
- **Done · Seeding**: todos os arquivos estão aqui e ele os compartilha com outras pessoas. O lado direito mostra a velocidade de upload. Ele compartilha até você pausar ou um limite de compartilhamento parar.
- **Paused**: você o pausou, ou uma regra o retém. A linha diz o motivo: **Waiting for Wi-Fi**, **Storage full**, **Queued · 3 at a time**, **Paused by your schedule**, **Sharing waits for Wi-Fi**. O botão do cartão abre a configuração que muda isso quando existe uma.
- **Done**, ou **Done in 2 min 41 s**: o download terminou.
- Uma linha de erro, como **Can't reach anyone right now.**, significa que algo deu errado. O botão oferece o próximo passo, muitas vezes **Retry**.

Um cartão também pode dizer **Checking** enquanto arquivos armazenados são verificados, **Getting info** enquanto um link magnet é lido, e **Moving files** enquanto arquivos concluídos se movem para a sua pasta.

## Filtrar, ordenar e pesquisar

Os chips são **All**, **Downloading**, **Seeding**, **Paused**, **Done** e **Errors**, cada um com uma contagem. Um torrent concluído cujos arquivos foram removidos fora do Maglev espera em **Paused**, nunca em **Done**, até você corrigir.

O botão de ordem abre **Sort by**: **Name**, **Progress**, **Download speed**, **Upload speed**, **ETA**, **Size**, **Date added**, **Recent activity** ou **Ratio**, em ordem **Ascending** ou **Descending**. O padrão é **Recent activity**, mais recentes primeiro. O botão de pesquisa filtra a lista por nome.

## Pausar, retomar e remover

- Deslize um cartão para a direita para pausar ou retomar. O painel oferece só o que o botão oferece.
- Deslize um torrent ou download de link para a esquerda para removê-lo da lista. Os arquivos ficam no celular, e o aviso oferece **Undo** por 5 segundos (mais se o tempo limite de acessibilidade do Android pedir mais). Uma tarefa de debrid abre uma janela de remoção em vez disso.
- Pressione e segure um cartão para selecioná-lo, depois toque em mais cartões. O cabeçalho mostra a contagem, selecionar todos e um botão de fechar. A barra inferior tem **Pause**, **Resume** e **Delete**.

**Delete** pergunta o que fazer com os arquivos. **Keep files** remove as transferências da lista e oferece Undo. **Delete files** pergunta de novo, mostra o tamanho e depois apaga os arquivos do aparelho para sempre. Quando nada foi baixado, ele só oferece **Remove**. Uma tarefa de debrid também sai do serviço, então não tem Undo.

Desative os deslizes em **Settings → Appearance → Swipe to pause or remove**. Leitores de tela continuam recebendo as ações do cartão, incluindo Remove.

## Clear finished e o menu

No filtro **Done**, um botão **Clear finished** aparece ao lado da contagem de transferências concluídas. O menu **More** também tem **Clear finished…**. As transferências concluídas saem da lista, o que ainda estava semeando para, e os arquivos ficam no seu aparelho.

O mesmo menu contém:

- **Open download folder**: mostra seus downloads no app de arquivos.
- **Pause all** e **Resume all**: os mesmos controles da notificação. **Resume all** deixa as linhas **Not started** em paz; o grupo delas tem **Start all**.
- **Show hidden messages (N)**: deslize uma mensagem na barra acima da lista para ocultá-la, e isso traz as ocultas de volta.

## A fila

**Add to queue** adiciona um download sem iniciá-lo. Ele espera pausado e marcado como não iniciado, e um aviso com **View** leva você a Transfers.

As linhas não iniciadas ficam no topo, em **Not started · N**. **Start all** as inicia uma por vez na ordem mostrada e informa o que aconteceu: **Started 3.**, **2 wait for free space.**, **Couldn't start 1.**

A fila é separada de **Active downloads** em **Settings → Speed and sharing**, o número de transferências que rodam ao mesmo tempo. Os extras mostram **Queued · 3 at a time** e começam sozinhos quando uma vaga se libera. Uma linha em **Not started** espera por você, não por uma vaga.
