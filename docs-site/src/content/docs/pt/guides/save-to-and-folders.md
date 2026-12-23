---
title: "Save to e pastas salvas"
description: "Escolha uma pasta de destino para um download no Maglev, fixe e reutilize pastas salvas, e mude o local padrão de downloads no seu celular Android."
sidebar:
  order: 8
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> <strong>Save to</strong> em qualquer tela de adicionar escolhe para onde vai este download. As pastas salvas guardam as que você mais usa.
</div>

Toda tela de adicionar, e o cartão de download do navegador, mostram um cartão **Save to**. Esta página cobre as opções dele, as pastas que o Maglev lembra e como elas se relacionam com **Sort by type**.

## O cartão Save to

A linha abaixo do título é o destino exato deste download, por exemplo `Download/Maglev/Videos`.

Abaixo dela há chips: **Default**, a pasta de tipo que o Maglev leu do arquivo (como **Videos**), suas três pastas salvas mais recentes e **More**. **Default** envia o arquivo direto para a sua pasta de downloads, um chip de tipo o envia para a pasta daquele tipo, e um chip de pasta salva o envia para aquela pasta.

Toque em **More** para ver todas as opções em uma única folha: **Default folder**, todas as **Type folders** e suas próprias pastas em **Your folders**. No fim da folha há duas formas de adicionar uma:

- **New folder** cria uma pasta dentro da sua pasta de downloads. Digite um nome e toque em **Use folder**. Se já existir uma pasta com esse nome, o Maglev usa ela.
- **Choose from phone** abre o seletor de pastas do Android.

Uma escolha vale só para este download. O cartão passa a mostrar **Only for this download**, e sua pasta padrão continua igual.

## Pastas salvas

Quando você escolhe ou nomeia uma pasta e o Maglev consegue gravar nela, a pasta entra na sua lista de salvas. O Maglev mantém as 20 mais recentes, das mais novas para as mais antigas, então uma nova empurra a mais antiga para fora. A pasta de downloads e as pastas de tipo nunca entram na lista, porque já têm seu próprio chip. Uma pasta usada vai para o início depois que um download é adicionado.

Para revisar ou limpar a lista, abra **Settings → Storage → Saved folders**. Cada linha mostra o nome curto da pasta e o caminho dela. Toque no ícone de lixeira para remover uma. Um aviso com **Undo** aparece por alguns segundos, e **Undo** devolve a pasta ao lugar antigo, a menos que você tenha adicionado outra no meio-tempo. **Clear all** esvazia a lista após uma confirmação.

Remover uma pasta só a tira da lista. Seus arquivos ficam onde estão.

## Sort by type e uma pasta escolhida

Com **Sort by type** ativado e nada escolhido, o Maglev organiza o download na pasta do tipo. Quando você escolhe uma pasta sua, o Maglev a usa como está: o arquivo vai direto para ela.

Se você escolher sua pasta de downloads, o cartão seleciona **Default**. Se escolher uma das pastas de tipo, o cartão seleciona aquele tipo em vez de salvar uma duplicata.

## Pastas de tipo

As pastas de tipo são **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** e **Other**. A organização vem ativada em uma instalação nova; uma instalação que trouxe configurações de uma versão antiga continua com ela desativada até você ativar. Você pode renomear qualquer pasta de tipo em **Settings → Storage → Type folders**. Cada nome precisa ser único, ignorando maiúsculas e minúsculas.

## Pastas do seletor do Android

Quando você escolhe uma pasta pelo seletor do Android, o Android concede acesso pelo Storage Access Framework (SAF). O Maglev grava diretamente nas pastas que alcança com um caminho comum. Para as outras, ele baixa no próprio armazenamento primeiro e copia o arquivo para a sua pasta quando o download termina. A legenda abaixo de **Download folder** em **Settings → Storage** diz qual é o caso: **Files are saved straight to this folder** ou **Files are copied there when they finish**.

Se uma pasta salva foi movida ou apagada, ou seu acesso foi removido, o cartão diz **Maglev can't save to** e oferece **Pick again**. Start e Add to queue esperam até você escolher uma pasta que funcione.

## Mudar a pasta padrão

Abra **Settings → Storage**, toque em **Change folder** e escolha uma no seletor do Android. Toque em **Use default folder** para voltar a `Download/Maglev`.
