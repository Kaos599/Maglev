---
title: "Perguntas frequentes sobre downloads de vídeos e áudio"
description: "Respostas sobre sites de vídeo e música compatíveis, links quebrados, transmissões ao vivo, DRM, login para links privados e formatos de áudio no Maglev."
sidebar:
  order: 2
---

## Quais sites de vídeo o Maglev suporta?

O Maglev lê vídeos com o suporte a vídeos (yt-dlp), que suporta mais de mil sites públicos de vídeo e áudio. Veja [Sites compatíveis](/maglev/docs/reference/supported-sites) para a lista de sites com suporte e o link para a lista completa do yt-dlp.

## Por que um site de vídeo parou de funcionar?

Sites de vídeo mudam suas páginas com frequência. O Maglev atualiza o suporte a vídeos automaticamente no Wi-Fi, e você também pode executar **Settings → Video sites → Check now / Update now**.

## Que vídeos o Maglev consegue salvar?

O Maglev salva vídeo e áudio públicos, incluindo streams sob demanda. Transmissões ao vivo e vídeos protegidos por DRM são reproduzidos no player do site, e o Maglev respeita essa proteção.

## Por que o Instagram ou outro site pede para eu entrar?

Alguns sites exigem uma conta para ver certas publicações ou stories. Você pode entrar em **Settings → Video sites → Sites that use your account**. Abas privadas nunca enviam cookies da conta.

## Quais formatos de áudio o Maglev salva?

Mude para **Audio only** ao adicionar um link de vídeo ou música. O Maglev pode salvar a faixa de áudio original ou convertê-la para Opus, M4A ou MP3.

## Como baixo uma música do SoundCloud ou do YouTube Music?

SoundCloud, YouTube Music e JioSaavn são sites de música reconhecidos pelo Maglev, então seus links abrem em Audio: escolha a qualidade do som e o formato, e toque em Download. Bandcamp e Audiomack funcionam do mesmo jeito, e um álbum, set ou playlist abre Choose videos, onde você marca as músicas que quiser.

Os formatos são Best quality, Original, Opus, M4A e MP3, conforme o que a página oferece. MP3 leva um pouco mais de tempo porque o celular o codifica no final.

## Para onde vão os downloads de vídeo e áudio?

Eles vão para `Download/Maglev` como qualquer download, e com **Sort by type** ativado (o padrão) um vídeo fica em **Videos** enquanto uma música fica em **Music**. Uma pasta escolhida para um download é usada como está, e a página do item concluído mostra a pasta com **Open folder**.

**Settings → Storage** altera a pasta padrão e os nomes das pastas de tipo. Se o Maglev perdeu o acesso à sua pasta, ele avisa na página Storage e salva no armazenamento do app até você escolher outra pasta.

## Por que um download de vídeo falhou?

A maioria das falhas vem do site: ele mudou a página, quer uma conta, envia só pedaços do stream ou bloqueia o vídeo. A mensagem do Maglev indica o motivo e oferece o passo que pode ajudar, como Try again, Update now ou Open in browser.

- **O site mudou:** abra **Settings → Video sites** e toque em **Check now** ou **Update now**. Ele também se atualiza sozinho no Wi-Fi.
- **O vídeo é ao vivo ou protegido:** o Maglev não consegue salvá-lo. Vídeo protegido é reproduzido no player do próprio site.
- **O Maglev não consegue salvar o stream:** abra a página no navegador do Maglev, reproduza o vídeo e salve-o a partir de **Find videos**.
- **O site exige uma conta:** veja a pergunta sobre login abaixo.
- **Sem espaço ou sem acesso à pasta:** libere espaço ou escolha a pasta de downloads novamente em **Settings → Storage**.
- **O link é privado, foi removido ou está bloqueado onde você está:** tente outra cópia do vídeo.

[Mensagens de erro de sites de vídeo](/maglev/docs/errors/video-sites) explica cada mensagem.

## Por que um vídeo pede para eu entrar?

Alguns sites só mostram um vídeo, story ou publicação para quem está conectado. Adicione o site em **Settings → Video sites → Sites that use your account** e entre pelo navegador do Maglev; abas privadas nunca enviam cookies da conta, e um vídeo privado ou só para membros ainda pode recusar sua conta.
