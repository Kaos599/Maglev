---
title: "Arquivos que já estão no celular"
description: "O que o Maglev verifica quando arquivos de um torrent, link ou vídeo já estão na pasta de downloads, e o que cada escolha faz."
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Quando arquivos com os mesmos nomes já estão na pasta, o Maglev os mostra primeiro e pergunta antes de mudar qualquer coisa.
</div>

Quando você adiciona um torrent, link ou vídeo e a pasta já tem arquivos com os mesmos nomes, o Maglev olha antes de gravar. As primeiras contagens vêm dos nomes e tamanhos; o conteúdo só é lido quando um arquivo é verificado.

## A janela "files already here"

Para um torrent, a janela diz **5 files already here** com uma linha como **4.2 GB of 21.4 GB**. Ela oferece três escolhas:

- **Continue** verifica os arquivos que estão lá e mantém cada parte que corresponde.
- **New folder** adiciona o torrent em outro lugar e deixa os arquivos antigos em paz.
- **Not now** fecha a janela. O torrent espera, marcado como **Needs your choice**, e **Choose folder** abre a janela de novo. Um link ou vídeo espera com **Already here · choose** no cartão.

O Maglev acessa os arquivos de outro app pelo seletor de pastas do Android: arquivos de uma instalação anterior pertencem a outro app, e o Android 11 ou superior exige que você permita a pasta. **Continue** abre esse seletor (se uma pasta que você já permitiu cobre o local, o seletor não abre). O Maglev lê cada arquivo por essa permissão, copia, verifica a cópia e a coloca no lugar. Arquivos feitos por uma instalação anterior ficam como estão, então o Maglev pede outra pasta.

## Verificar arquivos

A página mostra **Checking files** com uma barra como **2.6 GB of 4.2 GB checked**. Cada arquivo que estava lá ganha uma linha: **Ready**, **Different**, **Checking** ou **Waiting**. Uma linha contabiliza os arquivos que estão como **Not here**. **Cancel** descarta a cópia em andamento, deixa o original como estava e mantém os arquivos já assumidos.

Se uma cópia não couber, o Maglev mostra **Can't use these files** com o motivo, como **Not enough space · 3.1 GB more**, e oferece **New folder** ou **Not now**.

## Os arquivos são diferentes

Quando havia arquivos lá mas nenhum corresponde, a janela os lista e diz **2 files are different**. Você escolhe:

- **Skip them** mantém os arquivos exatamente como estão e os marca como **Skip**. Todo o resto baixa.
- **Replace** apaga esses arquivos do celular e os baixa de novo.
- **New folder** adiciona o torrent em outra pasta.

Arquivos diferentes nunca são sobrescritos nem apagados sem a sua resposta. Se outro app criar um arquivo de novo com um nome que o Maglev acabou de assumir, o Maglev salva sua cópia ao lado e a janela diz **Maglev's copy is saved as ...**.

Um link ou vídeo funciona do mesmo jeito: **Already downloaded** ou **Same name already here**, com **Keep file** ou **Download again**; **Part already here**, com **Continue** ou **Start over**. **Download again** salva uma cópia com um novo nome.

## Prioridade de arquivos: First, Normal, Skip

Na aba Files de um torrent, selecione arquivos, ou toque em um que não terminou, e escolha **First**, **Normal** ou **Skip**.

- **First** é buscado antes dos outros arquivos: uma vez mais cedo, não mais velocidade.
- **Normal** baixa na ordem do torrent junto com o resto.
- **Skip** deixa o arquivo no celular e para de baixá-lo. **Remove** o apaga.

As mudanças valem na hora. Um arquivo concluído não pode ser pulado: o Maglev avisa e indica **Remove**. Pelo menos um arquivo precisa continuar incluído.

## Remover arquivos

**Remove** na barra de seleção, ou **Remove file** na janela de um arquivo, pergunta primeiro: **Remove 2 files?** com **Deletes 1.4 GB from your phone and stops downloading them. Other files keep going.** Isso apaga dados e não pode ser desfeito. O torrent continua em Transfers com esses arquivos pulados.

Remover o download inteiro é separado: um download concluído oferece **Remove (keep file)** ou **Remove and delete file**, depois pergunta de novo com **Delete the file?**; um torrent oferece **Remove from list** ou **Delete with files**.

## Recheck

Quando os arquivos de um torrent concluído mudam no disco, o Maglev o retém e mostra **Files were changed after downloading. Recheck before sharing them?** com **Recheck** e **Stop sharing**. **Recheck** verifica cada parte de novo: partes que não correspondem mais baixam outra vez, e a retenção termina. Também é a saída quando arquivos foram apagados fora do Maglev: os arquivos ausentes baixam de novo. Você também o encontra em **More options** → **Fix problems…** → **Recheck files**. Ele fica indisponível enquanto uma verificação roda, enquanto arquivos se movem e quando o cartão SD sumiu.
