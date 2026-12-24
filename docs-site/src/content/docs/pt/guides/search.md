---
title: "Buscar em fontes de torrent"
description: "Pesquise nas fontes de torrent que você ativar no Maglev, ordene e filtre resultados por tamanho ou seeders e conecte seu próprio servidor Jackett ou Prowlarr."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Digite um título na aba <strong>Search</strong>. O Maglev consulta todas as fontes que você ativou e junta os resultados.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="A aba Search: o campo de nome, os chips All, Movies, TV, Anime e Music, e Search 6 sources at once com Add sources." width="540" height="1200" loading="lazy" />
</figure>

A aba **Search** pesquisa as fontes de torrent que você ativou em **Settings → Search sources**.

## Buscar e filtrar

Digite um título e pesquise. Acima dos resultados você vê quantos foram encontrados e uma linha sobre as fontes.

- **Best match** (o padrão) coloca primeiro os resultados que contêm todas as palavras digitadas, depois os mais compartilhados.
- **Most shared** ordena por seeders.
- O controle de tamanho oculta resultados pequenos ou grandes demais, e **Custom size** aceita um intervalo exato, como 1.5 GB a 4 GB.
- **Hide torrents no one is sharing** remove resultados com zero seeders.
- **Reset** restaura a ordem padrão.

Toque em um resultado para abrir **Add torrent** com a lista de arquivos, ou use o menu dele para copiar ou compartilhar o magnet sem adicionar.

## Fontes

- **Show adult sources** mantém fontes 18+ ocultas até você ativá-lo. Os resultados delas então aparecem no chip **Adult**; **Include adult results in All** os mistura aos resultados normais.
- **Warn about risky sources** marca resultados de fontes conhecidas por uploads ruins.
- Uma fonte que falha repetidamente descansa por alguns minutos e para de atrasar a busca.
- **Clear robot-check passes** esquece as verificações "I'm not a robot" que um site lembrou.
- Livros gratuitos do Project Gutenberg e audiolivros do LibriVox também são fontes. Eles abrem como downloads de arquivo normais, não como torrents.

## Jackett e Prowlarr

Se você roda seu próprio indexador, adicione o endereço Torznab dele em **Settings → Search sources**. Os resultados dele aparecem ao lado dos públicos.

## As fontes se atualizam sozinhas

A lista de fontes é assinada e atualizada sem atualizar o app. Confira o horário em **Settings → Updates → Search sources and trackers**, ou toque para verificar agora.

## Por que não há resultados?

A maioria das buscas vazias é por causa das fontes, dos filtros ou das palavras: uma fonte desligada ou que não respondeu não pode retornar nada, e os filtros de tamanho, seeders e fonte podem esconder o que chegou. Leia a linha de fontes abaixo da contagem e depois afrouxe os filtros ou ative mais fontes.

- Tente menos palavras e mais curtas.
- Ative mais fontes.
- Confira a linha de fontes: um site que não respondeu aparece ali com o motivo. Toque nela para ver quais fontes falharam e por quê (sem conexão, sem resposta a tempo, uma verificação de robô ou uma verificação rápida necessária).
- Aumente **Wait for slow sources** em **Settings → Search sources** se um site lento continua expirando o tempo.
- Resultados adultos precisam de **Show adult sources** ativado e depois do chip **Adult** ou de **Include adult results in All**.
- Limpe o intervalo de tamanho e o filtro de fonte, e desative **Hide torrents no one is sharing**, em **Sort and filter**.
- **Trusted uploaders only** oculta uploads comuns no The Pirate Bay; desative-o em **Settings → Search sources** para vê-los.
- Escolha **All** se o chip de categoria (Movies, TV, Anime, Music) não tiver uma fonte que o cubra.
