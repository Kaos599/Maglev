---
title: "Atualizar o Maglev e o suporte a vídeos"
description: "Atualize o app Maglev, o suporte a vídeos do yt-dlp e as listas de filtros ou fontes, verifique versões assinadas e controle as verificações automáticas."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> <strong>Settings → Updates</strong> reúne as atualizações do app, do suporte a vídeos e das listas. Verifique agora, ou deixe o Maglev verificar uma vez por dia.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="Tela de atualizações: versão do app 1.7, Check for updates (tudo atualizado), os três modos de atualização com Download on Wi-Fi selecionado e as opções de verificação automática." width="540" height="1200" loading="lazy" />
</figure>

O Maglev se atualiza de três formas separadas. Cada uma tem sua própria linha em **Settings → Updates**.

## O app

- **App version** mostra o que você está executando.
- **Check for updates** procura uma versão mais nova agora.
- **When an update is found** escolhe o que acontece depois: **Tell me**, **Download on Wi-Fi, then ask** ou **Install automatically**.
- **Check automatically** deixa o Maglev verificar uma vez por dia, mesmo fechado.
- **Check for updates another way** usa o GitHub diretamente quando as informações assinadas de atualização não podem ser verificadas. O Maglev ainda confere o arquivo antes de instalar, e você confirma a instalação.
- **Show new features after updates** ativa ou desativa a janela curta de novidades.

As atualizações são assinadas e verificadas. Se o Android pedir permissão para instalar apps do Maglev, permita para esta origem: o Maglev só instala o que baixou e conferiu.

Instale o Maglev apenas de [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) ou [harshdayal.dev/maglev](https://harshdayal.dev/maglev). Uma cópia compilada por outra pessoa não consegue se atualizar, e a página de atualizações diz isso com um link para o GitHub.

## Suporte a vídeos

Os sites de vídeo mudam suas páginas o tempo todo, então o Maglev atualiza o suporte a vídeos (yt-dlp) separadamente:

1. Abra **Settings → Video sites**.
2. **Check now** procura um suporte a vídeos mais novo e **Update now** o instala.

As atualizações automáticas usam apenas Wi-Fi. **Update on mobile data** permite que elas usem seu plano de dados também, e um Update now manual pode usar dados móveis porque você pediu.

## Listas

Listas de bloqueio de anúncios, fontes de busca e trackers são arquivos baixados, então se atualizam sem atualização do app:

- **Update lists automatically** ativa ou desativa a verificação diária.
- **Filter lists** mostra quando elas se atualizaram pela última vez. **Update now** as renova.
- **Search sources and trackers** faz o mesmo para a busca de torrents.

Uma lista que não pode ser baixada é tentada de novo mais tarde, e uma lista quebrada nunca é aplicada: o Maglev mantém a última boa.
