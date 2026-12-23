---
title: "Usando o navegador integrado do Maglev"
description: "Use o navegador integrado do Maglev para abrir páginas, detectar vídeos, áudio e arquivos para baixar, e gerenciar abas, favoritos e histórico."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Abra a página na aba <strong>Browser</strong>, reproduza o vídeo e escolha-o em <strong>Find videos</strong>. Anúncios são bloqueados por padrão.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="A aba Browser em uma instalação nova: a barra de endereço, uma aba e a página inicial com No bookmarks yet." width="540" height="1200" loading="lazy" />
</figure>

A aba **Browser** do Maglev é um navegador feito para baixar: bloqueia anúncios e rastreadores por padrão e observa as páginas em busca de vídeos, streams e arquivos que você possa salvar.

## Abrir e navegar

Digite um endereço ou palavras de busca na barra, ou toque nela para escolher uma página favorita ou recente. Ele tenta HTTPS primeiro e só recorre a HTTP quando o site não responde.

- Deslize a barra de endereço para a esquerda ou direita para trocar de aba, ou para baixo para ver todas.
- Puxe a página para baixo para recarregá-la.
- As abas podem ser agrupadas, e um grupo se recolhe em uma linha.
- **Find in page**, **Desktop site** e o tamanho do texto ficam no menu da página e nas configurações do navegador.
- **Dark pages** escurece sites que só têm aparência clara.
- Defina seu próprio buscador, como SearXNG ou Kagi, em **Settings → Browser → General**.

## Salvar vídeos e arquivos de uma página

Reproduza um vídeo na página, abra **Find videos** e toque no vídeo para escolher uma qualidade ou baixá-lo. Um site que envia o vídeo em pequenos pedaços de stream tem tudo combinado em um único arquivo reproduzível no final. Streams protegidos por DRM não podem ser salvos.

Toque e segure um vídeo ou um link para um menu direto também. Arquivos oferecidos pela página caem na bandeja de arquivos encontrados, onde você pode adicioná-los um a um ou em lote. Os downloads mantêm os cookies e o referrer da página, então sites que verificam de onde o arquivo veio continuam funcionando.

## Abas, favoritos e histórico

- **Bookmarks**: adicione pelo menu da página, depois busque, renomeie ou remova. A importação e exportação funcionam com arquivos HTML de outros navegadores.
- **History**: busque, limpe ou desative o salvamento. **Clear history when Maglev closes** fica em **Settings → Browser → Privacy and site data**.
- **Navegação privada**: não guarda histórico e não reabre suas abas. Quando você a desativa, o Maglev desconecta você de todos os sites do navegador, então mantenha-a ativa enquanto estiver conectado a algum site importante. Cookies e páginas em cache de sites visitados no modo privado são apagados; o armazenamento de sites e cookies de terceiros podem permanecer.
- **Start page**: favoritos, os sites que você mais visita e páginas recentes.

## Privacidade

O navegador do Maglev envia o sinal Global Privacy Control, que pede aos sites que não vendam nem compartilhem seus dados. Ele também remove rastreadores dos links, esconde banners de "abrir no app" e bloqueia scripts conhecidos de mineração de criptomoedas.

Para anúncios, pop-ups e escolhas por site, veja [Bloqueio de anúncios e privacidade do navegador](/maglev/docs/guides/ad-blocking-and-privacy).

## Celulares sem WebView

Se o Android System WebView estiver desativado ou ausente, o Maglev esconde o navegador e avisa. Downloads, torrents e links de vídeo continuam funcionando.
