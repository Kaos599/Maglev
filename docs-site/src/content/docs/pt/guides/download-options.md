---
title: "Opções de download para vídeos"
description: "Cada escolha em Download options para um link de vídeo: o que salvar, qualidade, formato de som, legendas, nome do arquivo e pasta."
sidebar:
  order: 4
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> <strong>Download options</strong> reúne todas as escolhas para um vídeo: o que salvar, qualidade, formato de som, legendas, nome e pasta.
</div>

**Download options** guarda todas as escolhas para um link de vídeo, aberto pelo **More options** do cartão rápido ou pelo próprio link. O Maglev lê a página e mostra só o que ela oferece. Para o cartão rápido, veja [Vídeos e áudio](/maglev/docs/guides/video-and-audio).

## O que salvar

O seletor acima da lista escolhe o que salvar: **Video** mantém a imagem e o som, **Audio** mantém só o som, **Photo** salva as fotos de uma publicação, e **All** salva todas as fotos e vídeos de uma publicação. Só aparecem os tipos que a página tem. Um link de música abre em **Audio**, uma publicação de fotos abre em **Photo**, e uma publicação com fotos e vídeos abre em **All**.

## Qualidade de vídeo

Em **Video**, cada linha é uma qualidade de imagem que o site oferece, como **1080p · 252 MB**. Um tamanho simples é o número do site; **~** marca uma estimativa a partir do bitrate e da duração. Versões HDR ganham linhas próprias (**1080p HDR**). O Maglev seleciona uma linha padrão para você conforme sua configuração de Video quality.

## Som e formato

Em **Audio**, **Sound quality** lista os arquivos só de som que a página oferece, agrupados por bitrate: **160 kbps · Best · 4.1 MB**, **Lossless (FLAC) · 31 MB**, ou **Audio · 3 MB** quando o bitrate é desconhecido. Com mais de uma linha, a de cima é marcada como **Best** e a de baixo como **Smallest**.

**Format** escolhe o que é salvo: **Best quality**, **Original**, **Opus**, **M4A** ou **MP3**. **Best quality** salva o melhor som como está: Opus continua Opus, AAC vira M4A, e MP3, FLAC e WAV são mantidos. **Original** mantém o próprio arquivo do site. **Opus** e **M4A** só aparecem quando a página tem esse som; quando sua configuração não é oferecida, o Maglev escolhe o formato tocável mais próximo e avisa.

**MP3 bitrate** só aparece com **MP3**: **Variable**, **320 kbps**, **256 kbps**, **192 kbps**, **128 kbps** ou **96 kbps**. **Variable** se adapta ao som; uma taxa fixa acima da fonte é indicada como maior, não melhor. Para Opus, uma linha avisa que alguns som automotivos e players mais antigos não conseguem reproduzi-lo.

Sem arquivo só de som, **Audio** mostra uma linha **Audio only** e o som é extraído do vídeo; **Format** então oferece **M4A** e **MP3**.

## Idioma do som

Em **Video**, a seção **Sound** reúne o que o som oferece. **Sound language** aparece quando há mais de uma faixa de som: toque para escolher uma na janela. **Sound quality** aparece quando o som tem mais de uma versão e o arquivo a mantém, com chips como **Normal** e **Small**: **Normal** mantém mais do som, **Small** economiza espaço. **Audio** tem suas próprias linhas de **Sound quality**.

## Legendas

**Subtitles** aparece em **Video** quando o site as oferece. **Save subtitles** fica desativado até você ativá-lo; cada idioma escolhido é salvo como um arquivo separado ao lado do vídeo, e com **Put subtitles, cover and chapters in the video** ativado em [Settings → Video sites](/maglev/docs/settings#video-sites), um vídeo unido também as leva dentro do arquivo. **Languages** abre a janela **Subtitle languages**: primeiro as faixas do próprio site, depois as **Made automatically**, que podem ter erros. Marque quantas quiser e toque em **Done**; Download espera até pelo menos uma estar marcada.

## Nome do arquivo e pasta

**File name** é o nome do arquivo salvo, com a extensão no fim do campo. O Maglev sugere um a partir do título do vídeo e da linha escolhida; seu próprio nome permanece entre mudanças de qualidade. Mantenha-o sem barras e preencha se estiver vazio. Em **Photo** e **All**, cada item recebe sua posição na publicação como número. **Save to** mostra para onde o arquivo vai: a pasta padrão, uma pasta de tipo como Videos ou Music, ou uma que você escolher, guardada nas suas pastas salvas para a próxima vez.

## Pasta e numeração de playlists

Um link de playlist abre **Choose videos**, não esta tela. Ali, [Settings → Video sites](/maglev/docs/settings#video-sites) decide duas coisas: **Playlists get their own folder** salva uma playlist ou álbum em uma pasta com o nome dele, e **Number files in playlist order** começa cada arquivo com sua posição, como `01 - Title`. Ambas vêm ativadas por padrão.

## Download e Add to queue

**Download** inicia o arquivo com as escolhas acima. **Add to queue** adiciona-o pausado: ele espera em **Not started** em Transfers até você tocar em **Start all** ou no **Start** dele. **Photo** e **All** mostram só **Download**: um lote é salvo um após o outro pela fila de playlists. Acima dos botões, **You'll get** repete qualidade, som, legendas e tamanho.

## De onde vêm os padrões

A tela começa a partir de Settings → Video sites: **Save as**, **Video quality**, **Sound language**, **Audio quality**, **Audio format**, **MP3 bitrate** e o interruptor de incorporar. Os idiomas de legenda começam em Settings → Subtitles. Tudo o que você muda aqui vale só para este download; as configurações mantêm seus valores para o próximo link.
